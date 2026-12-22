import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
} from "firebase/auth";
import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import { auth, db, firebaseConfig } from "../firebase.js";

function getSecondaryAuth() {
  const existing = getApps().find((app) => app.name === "Secondary");
  const secondaryApp = existing || initializeApp(firebaseConfig, "Secondary");
  return getAuth(secondaryApp);
}

export function mapAuthError(error) {
  const code = error?.code || "";
  switch (code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/user-not-found":
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Invalid email or password. Please try again.";
    case "auth/too-many-requests":
      return "Too many failed attempts. Please try again later.";
    case "auth/email-already-in-use":
      return "This email is already registered.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    default:
      return error?.message || "Authentication failed. Please try again.";
  }
}

export async function resolveUserRole(uid) {
  if (!db) return null;

  const adminSnap = await getDoc(doc(db, "admins", uid));
  if (adminSnap.exists()) {
    const data = adminSnap.data();
    return {
      uid,
      name: String(data.name || ""),
      email: String(data.email || ""),
      role: "admin",
    };
  }

  const employeeSnap = await getDoc(doc(db, "employees", uid));
  if (employeeSnap.exists()) {
    const data = employeeSnap.data();
    if (data.status === "inactive") return null;
    // Deleting an employee is a soft delete, so their profile document still
    // exists — it has to be rejected explicitly here or a deleted employee
    // would keep their login until the 60-day purge finally removed the doc.
    if (data.deletedAt) return null;
    return {
      uid,
      name: String(data.name || ""),
      email: String(data.email || ""),
      role: "employee",
      jobTitle: String(data.jobTitle || data.role || ""),
    };
  }

  return null;
}

export async function signIn(email, password) {
  if (!auth) throw new Error("Firebase Authentication is not configured.");

  const emailLower = email.trim().toLowerCase();
  const credential = await signInWithEmailAndPassword(auth, emailLower, password);
  const profile = await resolveUserRole(credential.user.uid);

  if (!profile) {
    await signOut(auth);
    throw new Error("Unauthorized account");
  }

  return profile;
}

export async function signOutUser() {
  if (!auth) return;
  await signOut(auth);
}

export async function createEmployeeAuthAccount(email, password) {
  if (!auth || !db) throw new Error("Firebase is not configured.");

  const secondaryAuth = getSecondaryAuth();
  const emailLower = email.trim().toLowerCase();

  try {
    const credential = await createUserWithEmailAndPassword(secondaryAuth, emailLower, password);
    const uid = credential.user.uid;
    await signOut(secondaryAuth);
    return uid;
  } catch (error) {
    await signOut(secondaryAuth).catch(() => {});
    throw error;
  }
}

export async function saveEmployeeProfile(uid, data) {
  if (!db) throw new Error("Firestore is not configured.");

  await setDoc(doc(db, "employees", uid), {
    uid,
    name: data.name.trim(),
    email: data.email.trim().toLowerCase(),
    password: data.password,
    role: "employee",
    jobTitle: data.jobTitle.trim(),
    phone: data.phone.trim(),
    status: data.status === "inactive" ? "inactive" : "active",
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}

/**
 * Updates employee password in both Firebase Auth and Firestore.
 * - If password is stored in Firestore, uses it automatically.
 * - If not stored (old employee), requires currentPasswordOverride from UI.
 * - Throws "NO_STORED_PASSWORD" or "WRONG_CURRENT_PASSWORD" as sentinel errors.
 */
export async function updateEmployeeAuthPassword(uid, newPassword, currentPasswordOverride = null) {
  if (!db) throw new Error("Firestore is not configured.");

  const snap = await getDoc(doc(db, "employees", uid));
  if (!snap.exists()) throw new Error("Employee not found.");

  const { email, password: storedPassword } = snap.data();
  if (!email) throw new Error("Employee email not found.");

  const currentPassword = currentPasswordOverride || storedPassword;

  if (!currentPassword) {
    throw new Error("NO_STORED_PASSWORD");
  }

  const secondaryAuth = getSecondaryAuth();
  try {
    const credential = await signInWithEmailAndPassword(secondaryAuth, email, currentPassword);
    await updatePassword(credential.user, newPassword);
    await signOut(secondaryAuth);
  } catch (err) {
    await signOut(secondaryAuth).catch(() => {});
    if (err.code === "auth/invalid-credential" || err.code === "auth/wrong-password") {
      throw new Error("WRONG_CURRENT_PASSWORD");
    }
    throw new Error(mapAuthError(err));
  }

  await setDoc(
    doc(db, "employees", uid),
    { password: newPassword, updatedAt: serverTimestamp() },
    { merge: true }
  );
}