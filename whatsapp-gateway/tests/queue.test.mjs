import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { ReceiptQueue } from "../queue.js";

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
function project(id) {
  const p = { projectId: id, unsubscribed: 0 };
  p.db = { collection(name) { assert.equal(name, "whatsappQueue"); return { where(field, operator, states) { assert.equal(field, "state"); assert.equal(operator, "in"); assert.ok(states.includes("pending")); return { onSnapshot(next, error) { p.next = next; p.error = error; return () => p.unsubscribed++; } }; } }; } };
  return p;
}
const doc = (id, created = Date.now(), availableAt = 0) => ({ id: `${id}_req1`, data: () => ({ receiptId: id, requestId: "req1", state: "pending", createdAt: { toMillis: () => created }, availableAt: { toMillis: () => availableAt } }) });

test("a queue serializes its assigned work and pauses until its WhatsApp connection is ready", async () => {
  const projects = [project("shop-one"), project("shop-two")];
  const connection = new EventEmitter(); connection.state = "disconnected";
  const queue = new ReceiptQueue({ projects, connection, interval: 0 });
  const ran = [];
  queue.run = async (key, task) => { queue.tasks.delete(key); ran.push(task.project.projectId); await wait(5); };
  queue.start();
  projects[0].next({ docs: [doc("bill1", 1000)] });
  projects[1].next({ docs: [doc("bill2", 2000)] });
  await wait(10); assert.deepEqual(ran, []);
  connection.state = "ready"; connection.emit("state");
  await wait(40);
  assert.deepEqual(ran, ["shop-one", "shop-two"]);
  assert.equal(queue.health.get("shop-one"), true);
  await queue.stop();
  assert.ok(projects.every(p => p.unsubscribed === 1));
});

test("separate shop queues process only their own bills and pause independently", async () => {
  const first = project("shop-one"); const second = project("shop-two");
  const firstConnection = new EventEmitter(); firstConnection.state = "disconnected";
  const secondConnection = new EventEmitter(); secondConnection.state = "disconnected";
  const ran = [];
  const queues = [first, second].map((p, i) => {
    const q = new ReceiptQueue({ projects: [p], connection: [firstConnection, secondConnection][i], interval: 0 });
    q.run = async (key, task) => { q.tasks.delete(key); ran.push(task.project.projectId); };
    q.start(); p.next({ docs: [doc(`bill${i}`)] }); return q;
  });
  firstConnection.state = "ready"; firstConnection.emit("state");
  await wait(15); assert.deepEqual(ran, ["shop-one"]);
  assert.equal(queues[1].tasks.size, 1);
  firstConnection.state = "disconnected"; firstConnection.emit("state");
  secondConnection.state = "ready"; secondConnection.emit("state");
  await wait(15); assert.deepEqual(ran, ["shop-one", "shop-two"]);
  await Promise.all(queues.map(q => q.stop()));
});

test("queue listener failures clear stale tasks, report unhealthy storage and schedule recovery", async () => {
  const p = project("shop-one");
  const connection = new EventEmitter(); connection.state = "disconnected";
  const queue = new ReceiptQueue({ projects: [p], connection, interval: 0, onError() {} });
  queue.start(); p.next({ docs: [doc("bill1")] });
  assert.equal(queue.tasks.size, 1);
  p.error(new Error("Unavailable"));
  assert.equal(queue.tasks.size, 0);
  assert.equal(queue.health.get("shop-one"), false);
  assert.ok(queue.retryTimers.has("shop-one"));
  await queue.stop();
});
