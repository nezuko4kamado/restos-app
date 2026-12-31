import { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Mail, LogIn, Languages, Eye, AlertCircle } from 'lucide-react';
import { toast } from 'sonner';
import { ForgotPasswordDialog } from '@/components/ForgotPasswordDialog';
import { RegisterForm } from '@/components/RegisterForm';
import { Footer } from '@/components/Footer';
import { GoogleAuthButton, AuthMethodDivider } from '@/components/GoogleAuthButton';
import { PasswordInput } from '@/components/PasswordInput';
import { useLanguage } from '@/lib/i18n';
import { Language, languageOptions } from '@/lib/i18n';
import { isOAuthCallbackUrl, getOAuthCallbackError, clearOAuthCallbackParams } from '@/lib/supabase';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [oauthCallbackPending, setOauthCallbackPending] = useState(() => isOAuthCallbackUrl() && !getOAuthCallbackError());
  const { signIn, enterDemoMode, user, isDemoMode, loading: authLoading } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [showRegister, setShowRegister] = useState(() => searchParams.get('mode') === 'register');
  
  const { language, setLanguage, t } = useLanguage();

  useEffect(() => {
    setShowRegister(searchParams.get('mode') === 'register');
  }, [searchParams]);

  useEffect(() => {
    const callbackError = getOAuthCallbackError();
    if (!callbackError) return;

    const message = callbackError === 'access_denied'
      ? t('googleSignInCancelled')
      : (callbackError || t('googleSignInError'));
    setOauthError(message);
    toast.error(message);
    setOauthCallbackPending(false);
    clearOAuthCallbackParams();
  }, [t]);

  // CRITICAL FIX: Let auth state change drive navigation instead of doing it manually after signIn
  // This prevents the race condition where navigate('/') happens before auth state propagates
  useEffect(() => {
    if (user || isDemoMode) {
      console.log('🔀 [LOGIN] User authenticated or demo mode, navigating to /app');
      if (isOAuthCallbackUrl()) {
        clearOAuthCallbackParams();
      }
      navigate('/app', { replace: true });
    }
  }, [user, isDemoMode, navigate]);

  useEffect(() => {
    if (!oauthCallbackPending) return;
    if (authLoading) return;

    if (!user && !isDemoMode) {
      setOauthCallbackPending(false);
      if (!oauthError) {
        const message = t('googleSignInError');
        setOauthError(message);
        toast.error(message);
      }
      if (isOAuthCallbackUrl()) {
        clearOAuthCallbackParams();
      }
    }
  }, [oauthCallbackPending, authLoading, user, isDemoMode, oauthError, t]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!email || !password) {
      toast.error(t('enterEmailPassword'));
      return;
    }

    setLoading(true);
    try {
      const { error } = await signIn(email, password);
      
      if (error) {
        console.error('Login error:', error);
        toast.error(error.message || t('authError'));
        return;
      }
      
      toast.success(t('success'));
      // CRITICAL FIX: Don't navigate here - let the useEffect above handle it
      // when the auth state change propagates and sets the user
    } catch (error) {
      console.error('Login error:', error);
      const errorMessage = error instanceof Error ? error.message : t('authError');
      toast.error(errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleDemoMode = () => {
    enterDemoMode();
    // CRITICAL FIX: Don't navigate here - let the useEffect above handle it
  };

  const handleRegisterSuccess = () => {
    // CRITICAL FIX: Don't navigate here - let the useEffect above handle it
    // The auth state change will trigger navigation automatically
  };

  const handleSwitchToLogin = () => {
    setShowRegister(false);
    if (searchParams.get('mode') === 'register') {
      setSearchParams({}, { replace: true });
    }
  };

  const handleSwitchToRegister = () => {
    setShowRegister(true);
    setSearchParams({ mode: 'register' }, { replace: true });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-purple-50 via-pink-50 to-purple-50 flex flex-col">
      <div className="flex-1 flex items-center justify-center p-3 sm:p-4">
        <div className="w-full max-w-md space-y-3 sm:space-y-6">
          {/* Language Selector */}
          <Card className="p-3 sm:p-6 bg-white border-none shadow-lg">
            <div className="flex items-center gap-2 sm:gap-3 sm:mb-4">
              <Languages className="h-5 w-5 text-purple-600 shrink-0" />
              <Label className="hidden sm:block text-base font-semibold text-gray-700">{t('selectLanguage')}</Label>
              <div className="flex-1 min-w-0 sm:hidden">
                <Select value={language} onValueChange={(value) => setLanguage(value as Language)}>
                  <SelectTrigger className="w-full h-9 border-gray-300" aria-label={t('selectLanguage')}>
                    <SelectValue placeholder={t('selectLanguage')} />
                  </SelectTrigger>
                  <SelectContent>
                    {languageOptions.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="hidden sm:block">
              <Select value={language} onValueChange={(value) => setLanguage(value as Language)}>
                <SelectTrigger className="w-full border-gray-300">
                  <SelectValue placeholder={t('selectLanguage')} />
                </SelectTrigger>
                <SelectContent>
                  {languageOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </Card>

          {/* Login/Register Card */}
          <Card className="p-5 sm:p-8 bg-white border-none shadow-xl">
            <div className="text-center mb-5 sm:mb-8">
              <h1 className="text-3xl font-bold bg-gradient-to-r from-purple-600 to-pink-600 bg-clip-text text-transparent mb-2">
                {showRegister ? t('registerTitle') : t('loginTitle')}
              </h1>
              <p className="text-gray-600">
                {showRegister ? t('registerDescription') : t('loginDescription')}
              </p>
              <div className="mt-3 inline-flex flex-wrap items-center justify-center gap-2 bg-green-50 border border-green-200 rounded-full px-4 py-1.5">
                <span className="text-green-600 text-sm font-semibold">✓ {t('startFreeBanner')}</span>
                <span className="text-gray-400 text-xs"> — </span>
                <span className="text-gray-500 text-xs">{t('noHiddenCosts')}</span>
              </div>
            </div>

            {oauthCallbackPending ? (
              <div className="flex flex-col items-center justify-center py-10 space-y-4">
                <div className="animate-spin rounded-full h-10 w-10 border-b-2 border-purple-600"></div>
                <p className="text-gray-600 text-sm">{t('completingGoogleSignIn')}</p>
              </div>
            ) : showRegister ? (
              <RegisterForm
                onSuccess={handleRegisterSuccess}
                onSwitchToLogin={handleSwitchToLogin}
              />
            ) : (
              <div className="space-y-6">
                {oauthError && (
                  <Alert variant="destructive" className="border-red-200 bg-red-50">
                    <AlertCircle className="h-5 w-5" />
                    <AlertDescription className="text-sm ml-2">{oauthError}</AlertDescription>
                  </Alert>
                )}

                <GoogleAuthButton disabled={loading} />
                <AuthMethodDivider />

                <form onSubmit={handleLogin} className="space-y-6">
                  {/* Email Field */}
                  <div className="space-y-2">
                    <Label htmlFor="email" className="text-gray-700 font-medium">
                      {t('email')}
                    </Label>
                    <div className="relative">
                      <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-gray-400" />
                      <Input
                        id="email"
                        type="email"
                        placeholder={t('emailPlaceholder')}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="pl-10 border-gray-300 focus:border-purple-500 focus:ring-purple-500"
                        disabled={loading}
                        autoComplete="email"
                      />
                    </div>
                  </div>

                  {/* Password Field */}
                  <div className="space-y-2">
                    <Label htmlFor="password" className="text-gray-700 font-medium">
                      {t('password')}
                    </Label>
                    <PasswordInput
                      id="password"
                      placeholder={t('passwordPlaceholder')}
                      value={password}
                      onChange={setPassword}
                      disabled={loading}
                      autoComplete="current-password"
                    />
                  </div>

                  {/* Login Button */}
                  <Button
                    type="submit"
                    className="w-full bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-700 hover:to-pink-700 text-white font-semibold py-6 text-base shadow-lg hover:shadow-xl transition-all"
                    disabled={loading}
                  >
                    {loading ? (
                      <div className="flex items-center gap-2">
                        <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                        <span>{t('loading')}</span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <LogIn className="h-5 w-5" />
                        <span>{t('loginButton')}</span>
                      </div>
                    )}
                  </Button>

                  {/* Forgot Password Link */}
                  <div className="text-center">
                    <button
                      type="button"
                      onClick={() => setShowForgotPassword(true)}
                      className="text-sm text-purple-600 hover:text-purple-700 hover:underline font-medium transition-colors"
                      disabled={loading}
                    >
                      {t('forgotPassword')}
                    </button>
                  </div>

                  {/* Register Link */}
                  <div className="text-center pt-2 border-t border-gray-200">
                    <button
                      type="button"
                      onClick={handleSwitchToRegister}
                      className="text-purple-600 hover:text-purple-700 hover:underline cursor-pointer font-medium"
                      disabled={loading}
                    >
                      {t('noAccount')}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Demo Mode Button — always visible below the form */}
            {!oauthCallbackPending && (
              <div className="mt-6 pt-4 border-t border-gray-200">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleDemoMode}
                  className="w-full border-2 border-amber-400 text-amber-700 hover:bg-amber-50 font-semibold py-5 text-base transition-all"
                  disabled={loading}
                >
                  <Eye className="h-5 w-5 mr-2" />
                  {t('tryDemoButton')}
                </Button>
                <p className="text-xs text-gray-500 text-center mt-2">
                  {t('tryDemoDescription')}
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Footer */}
      <Footer />

      {/* Forgot Password Dialog */}
      <ForgotPasswordDialog 
        open={showForgotPassword} 
        onOpenChange={setShowForgotPassword}
      />
    </div>
  );
}