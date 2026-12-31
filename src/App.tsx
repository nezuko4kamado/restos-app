import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom';
import { Toaster as SonnerToaster } from 'sonner';
import { Toaster } from '@/components/ui/toaster';
import { ThemeProvider } from '@/components/theme-provider';
import { LanguageProvider } from '@/lib/i18n';
import { AuthProvider } from '@/contexts/AuthContext';
import { LoadingProvider } from '@/contexts/LoadingContext';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import UnifiedLoadingDialog from '@/components/UnifiedLoadingDialog';
import { PublicLanding } from '@/components/PublicLanding';
import { IapReturnHandler } from '@/components/IapReturnHandler';
import '@/lib/twinrIap'; // captures ?iap_claim / ?iap=success before any route redirect

const Login = lazy(() => import('@/pages/Login'));
const Index = lazy(() => import('@/pages/Index'));
const ContactUs = lazy(() => import('@/pages/ContactUs'));
const Dashboard = lazy(() => import('@/pages/Dashboard'));
const ResetPassword = lazy(() => import('@/pages/ResetPassword'));
const NotFound = lazy(() => import('@/pages/NotFound'));

function RouteFallback() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-purple-600"></div>
    </div>
  );
}

function App() {
  return (
    <ThemeProvider defaultTheme="light" storageKey="vite-ui-theme">
      <LanguageProvider>
        <AuthProvider>
          <LoadingProvider>
            <Router>
              {/* Handles the return from a Twinr native in-app purchase (?iap_claim= / ?iap=success) */}
              <IapReturnHandler />
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  {/* Landing pubblica (gli utenti già autenticati vengono reindirizzati a /app) */}
                  <Route path="/" element={<PublicLanding />} />
                  <Route path="/login" element={<Login />} />
                  <Route path="/contact" element={<ContactUs />} />
                  <Route path="/reset-password" element={<ResetPassword />} />

                  {/* App protetta */}
                  <Route
                    path="/app"
                    element={
                      <ProtectedRoute>
                        <Index />
                      </ProtectedRoute>
                    }
                  />
                  <Route
                    path="/dashboard"
                    element={
                      <ProtectedRoute>
                        <Dashboard />
                      </ProtectedRoute>
                    }
                  />
                  <Route path="*" element={<NotFound />} />
                </Routes>
              </Suspense>
            </Router>
            <UnifiedLoadingDialog />
            <Toaster />
            <SonnerToaster richColors position="top-center" />
          </LoadingProvider>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  );
}

export default App;