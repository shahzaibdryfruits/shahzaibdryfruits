import { deliverQueuedReceipt } from "./delivery.js";

const pendingStates = ["pending", "retrying", "processing", "submitting"];
const validId = id => typeof id === "string" && /^[A-Za-z0-9_-]{1,180}$/.test(id);

export class ReceiptQueue {
  constructor({ projects, connection, createStore, renderPdf, makeMedia, interval = 5000, maxQueueAge = 86400000, onError = () => {} }) {
    Object.assign(this, { projects, connection, createStore, renderPdf, makeMedia, interval, maxQueueAge, onError });
    this.tasks = new Map();
    this.health = new Map(projects.map(project => [project.projectId, false]));
    this.unsubscribers = new Map();
    this.retryTimers = new Map();
    this.lastSendAt = 0;
    this.stateListener = () => this.schedule();
  }
  start() {
    this.connection.on("state", this.stateListener);
    this.projects.forEach(project => this.subscribe(project));
  }
  subscribe(project) {
    if (this.stopped) return;
    const unsubscribe = project.db.collection("whatsappQueue").where("state", "in", pendingStates).onSnapshot(snapshot => {
      if (this.stopped) return;
      this.health.set(project.projectId, true);
      for (const [key, task] of this.tasks) if (task.project === project) this.tasks.delete(key);
      for (const doc of snapshot.docs) {
        const data = doc.data();
        if (!validId(data.receiptId) || !validId(data.requestId) || doc.id !== `${data.receiptId}_${data.requestId}`) continue;
        this.tasks.set(`${project.projectId}/${doc.id}`, { ...data, id: doc.id, project, createdAt: data.createdAt?.toMillis?.() || 0, due: data.availableAt?.toMillis?.() || 0 });
      }
      this.schedule();
    }, () => {
      if (this.stopped) return;
      this.health.set(project.projectId, false);
      this.unsubscribers.get(project.projectId)?.();
      for (const [key, task] of this.tasks) if (task.project === project) this.tasks.delete(key);
      this.onError("queue_listener");
      this.schedule();
      clearTimeout(this.retryTimers.get(project.projectId));
      this.retryTimers.set(project.projectId, setTimeout(() => this.subscribe(project), 30000));
    });
    this.unsubscribers.set(project.projectId, unsubscribe);
  }
  schedule() {
    clearTimeout(this.timer);
    if (this.stopped || this.busy || this.connection.state !== "ready" || !this.tasks.size) return;
    const [key, task] = [...this.tasks].sort((a, b) => a[1].due - b[1].due || a[1].createdAt - b[1].createdAt)[0];
    const delay = Math.max(0, task.due - Date.now(), this.lastSendAt + this.interval - Date.now());
    this.timer = setTimeout(() => {
      this.busy = this.run(key, task).catch(() => this.onError("queue_processing")).finally(() => { this.busy = null; this.schedule(); });
    }, Math.min(delay, 2147483647));
  }
  async run(key, task) {
    if (this.stopped || this.connection.state !== "ready") return;
    this.tasks.delete(key);
    try {
      await deliverQueuedReceipt({
        task, store: this.createStore(task.project, task), connection: this.connection,
        renderPdf: this.renderPdf, makeMedia: this.makeMedia, maxQueueAge: this.maxQueueAge
      });
    } catch {
      // Busy leases and database outages are safe to revisit. Keep a local
      // copy in case no new snapshot arrives; durable state remains in Firestore.
      if (!this.stopped) this.tasks.set(key, { ...task, due: Date.now() + 30000 });
      this.onError("queue_deferred");
    }
    this.lastSendAt = Date.now();
  }
  async stop() {
    this.stopped = true;
    clearTimeout(this.timer);
    this.connection.off("state", this.stateListener);
    this.unsubscribers.forEach(unsubscribe => unsubscribe());
    this.retryTimers.forEach(timer => clearTimeout(timer));
    if (this.busy) await this.busy;
  }
}
