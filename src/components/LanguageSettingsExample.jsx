import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLanguage } from '../hooks/useLanguage';
import { Globe } from 'lucide-react';

export function LanguageSettingsExample({ currentUserId }) {
  const { t } = useTranslation(['settings', 'common']);
  const { currentLang, changeLanguage, isLanguageLoaded, isRTL } = useLanguage(currentUserId);

  if (!isLanguageLoaded) return <div>{t('common:loading')}</div>;

  return (
    <div className="bg-white p-6 rounded-2xl shadow-sm border border-gray-100 max-w-md mx-auto mt-10">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 bg-blue-50 rounded-xl flex items-center justify-center text-blue-600">
          <Globe size={20} />
        </div>
        <h2 className="text-xl font-bold text-gray-800">
          {t('settings:language')}
        </h2>
      </div>

      <div className="flex bg-gray-100 p-1 rounded-xl">
        <button
          onClick={() => changeLanguage('en')}
          className={`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all ${
            currentLang === 'en' ? 'bg-white text-blue-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          {t('settings:english')}
        </button>
        <button
          onClick={() => changeLanguage('ur')}
          className={`flex-1 py-2.5 rounded-lg text-sm font-bold transition-all ${
            currentLang === 'ur' ? 'bg-white text-green-600 shadow-sm' : 'text-gray-500 hover:text-gray-700'
          }`}
        >
          {t('settings:urdu')}
        </button>
      </div>

      {isRTL && (
        <div className="mt-4 p-3 bg-green-50 text-green-700 rounded-xl text-sm border border-green-100">
          {t('settings:rtlEnabled')}
        </div>
      )}
      
      <div className="mt-8 pt-4 border-t border-gray-100 flex justify-end">
        <button className="px-5 py-2.5 bg-gray-900 text-white rounded-xl text-sm font-bold hover:bg-gray-800 transition">
          {t('common:save')}
        </button>
      </div>
    </div>
  );
}
