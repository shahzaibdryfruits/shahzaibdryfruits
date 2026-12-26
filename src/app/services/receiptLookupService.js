import { collection, doc, getDoc, getDocs, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../firebase.js";
import { receiptFromDoc } from "../utils/receiptRecord.js";

function database() {
  if (!db) throw new Error("Receipt database is unavailable.");
  return db;
}
function receipt(snapshot) {
  const data = snapshot.data();
  // Preserve a missing legacy owner until a customer-history lookup verifies
  // the link. New receipts always have customerId, including WALK-IN.
  return { ...receiptFromDoc(snapshot.id, data), id: snapshot.id, customerId: data.customerId || "" };
}
function numberQuery(value) { return query(collection(database(), "receipts"), where("billNumber", "==", value)); }
function receiptRef(id) {
  if (!id || id.includes("/")) throw new Error("Invalid receipt ID.");
  return doc(database(), "receipts", id);
}

export const receiptLookupStore = {
  watchNumber(value, next, error) {
    return onSnapshot(numberQuery(value), snapshot => next(snapshot.docs.map(receipt)), error);
  },
  watchId(id, next, error) {
    return onSnapshot(receiptRef(id), snapshot => next(snapshot.exists() ? [receipt(snapshot)] : []), error);
  },
  async getById(id) {
    const snapshot = await getDoc(receiptRef(id));
    return snapshot.exists() ? receipt(snapshot) : null;
  },
  async findNumber(value) {
    const snapshot = await getDocs(numberQuery(value));
    return snapshot.docs.map(receipt);
  }
};
