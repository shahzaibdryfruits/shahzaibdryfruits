import { initializeApp, getApps } from "firebase/app";
import { getAuth } from "firebase/auth";
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from "firebase/firestore";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDUaL8yIqEiJZWCWzQGX5TVpJsRiNbxTcc",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "shahzaib-dry-fruits-pos.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "shahzaib-dry-fruits-pos",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "shahzaib-dry-fruits-pos.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "469952698259",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:469952698259:web:b457dff6b829cc85a9ba66",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-K8H3TV41Y4"
};

const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.authDomain && firebaseConfig.projectId && firebaseConfig.appId
);

const firebaseApp = isFirebaseConfigured
  ? getApps().length
    ? getApps()[0]
    : initializeApp(firebaseConfig)
  : null;

const auth = firebaseApp ? getAuth(firebaseApp) : null;

// Persistent IndexedDB cache with multi-tab support. Reads are served from the
// local cache first; the server is only queried for documents that actually
// changed, and the cache survives reloads — a major reduction in Firestore read
// usage for a POS that reopens/refreshes often. Falls back to the default
// (in-memory) cache if persistence can't be enabled (private mode, already
// initialised via HMR, unsupported browser).
let db = null;
if (firebaseApp) {
  try {
    db = initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
    });
  } catch {
    db = getFirestore(firebaseApp);
  }
}

export { auth, db, firebaseApp, firebaseConfig, isFirebaseConfigured };
