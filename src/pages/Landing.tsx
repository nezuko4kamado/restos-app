import { useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Check, Scan, Bell, TrendingDown, MessageCircle, FileText, ArrowRight } from 'lucide-react';
import { Footer } from '@/components/Footer';
import { useAuth } from '@/contexts/AuthContext';
import { useLanguage, languageOptions, type Language } from '@/lib/i18n';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select';

export default function Landing() {
  const navigate = useNavigate();
  const { enterDemoMode } = useAuth();
  const { language, setLanguage, t } = useLanguage();

  const handleTryDemo = () => {
    enterDemoMode();
    navigate('/app');
  };

  const handleStartFree = () => {
    navigate('/login?mode=register');
  };

  const handleSignIn = () => {
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 via-pink-50 to-white">
      <header className="border-b bg-white/80 backdrop-blur sticky top-0 z-50">
        <div className="max-w-6xl mx-auto px-2 sm:px-4 py-2 sm:py-4 flex items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex items-center gap-2 font-bold text-lg sm:text-xl shrink-0">
            <span className="bg-gradient-to-r from-purple-600 to-pink-600 bg-clip-text text-transparent">RESTOS</span>
          </div>
          <div className="flex items-center gap-1 sm:gap-3 min-w-0">
            <Select value={language} onValueChange={(value) => setLanguage(value as Language)}>
              <SelectTrigger
                aria-label={t('selectLanguage')}
                className="h-8 sm:h-9 w-10 sm:w-[9.5rem] px-1.5 sm:px-2 border-gray-200 bg-white shrink-0 [&>svg]:hidden sm:[&>svg]:block"
              >
                <span className="truncate">
                  <span className="sm:hidden text-base leading-none" aria-hidden="true">
                    {languageOptions.find((option) => option.value === language)?.flag}
                  </span>
                  <span className="hidden sm:inline">
                    {languageOptions.find((option) => option.value === language)?.label}
                  </span>
                </span>
              </SelectTrigger>
              <SelectContent align="end">
                {languageOptions.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button variant="ghost" size="sm" className="h-8 sm:h-9 px-1.5 sm:px-4 text-xs sm:text-sm" onClick={handleSignIn}>
              {t('landing.signIn')}
            </Button>
            <Button
              size="sm"
              className="h-8 sm:h-9 bg-gradient-to-r from-purple-600 to-pink-600 px-1.5 sm:px-4 text-xs sm:text-sm"
              onClick={handleStartFree}
            >
              {t('landing.startFree')}
            </Button>
          </div>
        </div>
      </header>

      <section className="max-w-6xl mx-auto px-4 py-16 md:py-24 text-center">
        <h1 className="text-4xl md:text-6xl font-extrabold tracking-tight mb-6">
          {t('landing.heroTitle')}
        </h1>
        <p className="text-xl md:text-2xl text-gray-600 max-w-3xl mx-auto mb-8">
          {t('landing.heroSubtitle')}
        </p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center mb-6">
          <Button
            size="lg"
            className="bg-gradient-to-r from-purple-600 to-pink-600 text-lg px-8 py-6"
            onClick={handleTryDemo}
          >
            {t('landing.tryDemo')} <ArrowRight className="ml-2 h-5 w-5" />
          </Button>
          <Button size="lg" variant="outline" className="text-lg px-8 py-6" onClick={handleStartFree}>
            {t('landing.startNowFree')}
          </Button>
        </div>
        <p className="text-sm text-gray-500">{t('landing.noCreditCard')}</p>
      </section>

      <section className="bg-white py-16">
        <div className="max-w-4xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-6">{t('landing.problemTitle')}</h2>
          <div className="grid md:grid-cols-3 gap-6 text-left">
            <Card className="p-6">
              <p className="font-semibold mb-2">{t('landing.problem1Title')}</p>
              <p className="text-gray-600">{t('landing.problem1Desc')}</p>
            </Card>
            <Card className="p-6">
              <p className="font-semibold mb-2">{t('landing.problem2Title')}</p>
              <p className="text-gray-600">{t('landing.problem2Desc')}</p>
            </Card>
            <Card className="p-6">
              <p className="font-semibold mb-2">{t('landing.problem3Title')}</p>
              <p className="text-gray-600">{t('landing.problem3Desc')}</p>
            </Card>
          </div>
        </div>
      </section>

      <section className="py-16 max-w-6xl mx-auto px-4">
        <h2 className="text-3xl font-bold text-center mb-12">{t('landing.featuresTitle')}</h2>
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
          <div className="flex gap-4">
            <Scan className="h-10 w-10 text-purple-600 flex-shrink-0" />
            <div>
              <h3 className="font-bold text-lg mb-2">{t('landing.featureScanTitle')}</h3>
              <p className="text-gray-600">{t('landing.featureScanDesc')}</p>
            </div>
          </div>
          <div className="flex gap-4">
            <Bell className="h-10 w-10 text-purple-600 flex-shrink-0" />
            <div>
              <h3 className="font-bold text-lg mb-2">{t('landing.featureAlertsTitle')}</h3>
              <p className="text-gray-600">{t('landing.featureAlertsDesc')}</p>
            </div>
          </div>
          <div className="flex gap-4">
            <TrendingDown className="h-10 w-10 text-purple-600 flex-shrink-0" />
            <div>
              <h3 className="font-bold text-lg mb-2">{t('landing.featureCompareTitle')}</h3>
              <p className="text-gray-600">{t('landing.featureCompareDesc')}</p>
            </div>
          </div>
          <div className="flex gap-4">
            <FileText className="h-10 w-10 text-purple-600 flex-shrink-0" />
            <div>
              <h3 className="font-bold text-lg mb-2">{t('landing.featureHistoryTitle')}</h3>
              <p className="text-gray-600">{t('landing.featureHistoryDesc')}</p>
            </div>
          </div>
          <div className="flex gap-4">
            <MessageCircle className="h-10 w-10 text-purple-600 flex-shrink-0" />
            <div>
              <h3 className="font-bold text-lg mb-2">{t('landing.featureWhatsappTitle')}</h3>
              <p className="text-gray-600">{t('landing.featureWhatsappDesc')}</p>
            </div>
          </div>
          <div className="flex gap-4">
            <Check className="h-10 w-10 text-purple-600 flex-shrink-0" />
            <div>
              <h3 className="font-bold text-lg mb-2">{t('landing.featureFreeTitle')}</h3>
              <p className="text-gray-600">{t('landing.featureFreeDesc')}</p>
            </div>
          </div>
        </div>
      </section>

      <section className="bg-white py-16">
        <div className="max-w-6xl mx-auto px-4 text-center">
          <h2 className="text-3xl font-bold mb-4">{t('landing.pricingTitle')}</h2>
          <p className="text-gray-600 mb-10">{t('landing.pricingSubtitle')}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-6">
            <Card className="p-6 border-2">
              <h3 className="text-xl font-bold">{t('landing.planFree')}</h3>
              <p className="text-3xl font-bold my-4">{t('landing.priceFree')}</p>
              <ul className="text-left space-y-2 text-sm text-gray-600">
                <li>✓ {t('landing.freeScans')}</li>
                <li>✓ {t('landing.freeProducts')}</li>
                <li>✓ {t('landing.freeInvoices')}</li>
                <li>✓ {t('landing.freeSupport')}</li>
              </ul>
            </Card>
            <Card className="p-6 border-2">
              <h3 className="text-xl font-bold">{t('landing.planBasic')}</h3>
              <p className="text-3xl font-bold my-4">
                {t('landing.priceBasic')}
                <span className="text-base font-normal">{t('landing.perMonth')}</span>
              </p>
              <ul className="text-left space-y-2 text-sm text-gray-600">
                <li>✓ {t('landing.basicScans')}</li>
                <li>✓ {t('landing.basicProducts')}</li>
                <li>✓ {t('landing.basicInvoices')}</li>
                <li>✓ {t('landing.basicSupport')}</li>
              </ul>
            </Card>
            <Card className="p-6 border-2 border-purple-500 relative">
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-purple-600 text-white text-xs px-3 py-1 rounded-full whitespace-nowrap">
                {t('landing.mostPopular')}
              </div>
              <h3 className="text-xl font-bold">{t('landing.planPro')}</h3>
              <p className="text-3xl font-bold my-4">
                {t('landing.pricePro')}
                <span className="text-base font-normal">{t('landing.perMonth')}</span>
              </p>
              <ul className="text-left space-y-2 text-sm text-gray-600">
                <li>✓ {t('landing.proScans')}</li>
                <li>✓ {t('landing.proProducts')}</li>
                <li>✓ {t('landing.proInvoices')}</li>
                <li>✓ {t('landing.proSupport')}</li>
              </ul>
            </Card>
            <Card className="p-6 border-2">
              <h3 className="text-xl font-bold">{t('landing.planPremium')}</h3>
              <p className="text-3xl font-bold my-4">
                {t('landing.pricePremium')}
                <span className="text-base font-normal">{t('landing.perMonth')}</span>
              </p>
              <ul className="text-left space-y-2 text-sm text-gray-600">
                <li>✓ {t('landing.premiumScans')}</li>
                <li>✓ {t('landing.premiumProducts')}</li>
                <li>✓ {t('landing.premiumInvoices')}</li>
                <li>✓ {t('landing.premiumSupport')}</li>
              </ul>
            </Card>
          </div>
          <Button size="lg" className="mt-10 bg-gradient-to-r from-purple-600 to-pink-600" onClick={handleStartFree}>
            {t('landing.startFreeNow')}
          </Button>
        </div>
      </section>

      <section className="py-20 text-center px-4">
        <h2 className="text-3xl md:text-4xl font-bold mb-4">{t('landing.ctaTitle')}</h2>
        <p className="text-xl text-gray-600 mb-8">{t('landing.ctaSubtitle')}</p>
        <Button
          size="lg"
          className="bg-gradient-to-r from-purple-600 to-pink-600 text-lg px-10 py-6"
          onClick={handleTryDemo}
        >
          {t('landing.tryDemoFree')}
        </Button>
      </section>

      <Footer />
    </div>
  );
}
