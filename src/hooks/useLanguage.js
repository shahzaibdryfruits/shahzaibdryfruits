import { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { saveLanguagePreference, getLanguagePreference } from '../services/languageService';

export const useLanguage = (userId = null) => {
  const { i18n } = useTranslation();
  const [currentLang, setCurrentLang] = useState(i18n.language || 'en');
  const [isLanguageLoaded, setIsLanguageLoaded] = useState(false);

  useEffect(() => {
    const initializeLanguage = async () => {
      try {
        const preferredLang = await getLanguagePreference(userId);
        
        if (i18n.language !== preferredLang) {
          await i18n.changeLanguage(preferredLang);
        }
        
        setCurrentLang(preferredLang);
        applyDocumentDirection(preferredLang);
      } catch (error) {
        console.error("Error initializing language:", error);
      } finally {
        setIsLanguageLoaded(true);
      }
    };

    initializeLanguage();
  }, [userId, i18n]);

  const applyDocumentDirection = (langCode) => {
    const htmlEl = document.documentElement;
    if (langCode === 'ur') {
      htmlEl.setAttribute('dir', 'rtl');
      htmlEl.setAttribute('lang', 'ur');
    } else {
      htmlEl.setAttribute('dir', 'ltr');
      htmlEl.setAttribute('lang', 'en');
    }
  };

  const changeLanguage = async (newLang) => {
    try {
      await i18n.changeLanguage(newLang);
      setCurrentLang(newLang);
      applyDocumentDirection(newLang);
      await saveLanguagePreference(userId, newLang);
    } catch (error) {
      console.error("Error changing language:", error);
    }
  };

  return {
    currentLang,
    changeLanguage,
    isLanguageLoaded,
    isRTL: currentLang === 'ur'
  };
};
