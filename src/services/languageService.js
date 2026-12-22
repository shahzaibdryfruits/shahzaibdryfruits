import { db } from '../firebase';
import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';

const STORAGE_KEY = 'app_language';

export const saveLanguagePreference = async (userId, langCode) => {
  localStorage.setItem(STORAGE_KEY, langCode);

  if (userId && db) {
    try {
      const userLangRef = doc(db, 'users', userId, 'preferences', 'language');
      await setDoc(userLangRef, {
        language: langCode,
        updatedAt: serverTimestamp()
      }, { merge: true });
    } catch (error) {
      console.error("Failed to save language to Firebase:", error);
    }
  }
};

export const getLanguagePreference = async (userId) => {
  const localLang = localStorage.getItem(STORAGE_KEY);

  if (userId && db) {
    try {
      const userLangRef = doc(db, 'users', userId, 'preferences', 'language');
      const docSnap = await getDoc(userLangRef);
      
      if (docSnap.exists() && docSnap.data().language) {
        const firestoreLang = docSnap.data().language;
        if (firestoreLang !== localLang) {
          localStorage.setItem(STORAGE_KEY, firestoreLang);
        }
        return firestoreLang;
      }
    } catch (error) {
      console.error("Failed to fetch language from Firebase:", error);
    }
  }

  return localLang || 'en';
};
