import { useLanguage } from '@/lib/i18n';

export const Footer = () => {
  const { t } = useLanguage();

  return (
    <footer className="w-full py-4 mt-8 text-center">
      <p className="text-xs text-gray-500">
        © 2026 Amalfi. {t('allRightsReserved')}
      </p>
    </footer>
  );
};