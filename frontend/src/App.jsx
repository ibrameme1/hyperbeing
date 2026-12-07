import { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { SpeedInsights } from '@vercel/speed-insights/react';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import PresentationPage from './pages/PresentationPage';
import PromptGeneratorPage from './pages/PromptGeneratorPage';
import DesignGalleryPage from './pages/DesignGalleryPage';
import Onboarding from './pages/Onboarding';
import AuthCallback from './pages/AuthCallback';
import BillingSuccess from './pages/BillingSuccess';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';
import Homepage from './pages/Homepage';
import ServicePage from './pages/ServicePage';
import AnalyticsDashboard from './pages/AnalyticsDashboard';
import Profile from './pages/Profile';
import TeamPage from './pages/TeamPage';
import TeamJoin, { INVITE_KEY } from './pages/TeamJoin';
import CookieConsent from './components/CookieConsent';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? children : <Navigate to="/login" replace />;
}

function PublicRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  return user ? <Navigate to="/dashboard" replace /> : children;
}

// An invitee who opened their invite link signed out comes back to it once
// they've signed in or signed up (TeamJoin remembers the token).
function PendingInviteRedirect() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (!user || location.pathname === '/team/join' || location.pathname === '/auth/callback') return;
    let token = null;
    try { token = localStorage.getItem(INVITE_KEY); } catch { /* private mode */ }
    // Once per token per tab, so a declined or wrong-account invite never traps navigation.
    if (!token) return;
    try {
      if (sessionStorage.getItem('hb_invite_redirected') === token) return;
      sessionStorage.setItem('hb_invite_redirected', token);
    } catch { /* private mode */ }
    navigate(`/team/join?token=${encodeURIComponent(token)}`, { replace: true });
  }, [user, location.pathname, navigate]);
  return null;
}

function wrap(element) {
  return <ErrorBoundary>{element}</ErrorBoundary>;
}

export default function App() {
  return (
    <ThemeProvider>
    <AuthProvider>
      <PendingInviteRedirect />
      <Routes>
        <Route path="/" element={wrap(<Homepage />)} />
        <Route path="/login" element={<PublicRoute>{wrap(<Login />)}</PublicRoute>} />
        <Route path="/dashboard" element={<ProtectedRoute>{wrap(<Dashboard />)}</ProtectedRoute>} />
        <Route path="/presentations/:id" element={<ProtectedRoute>{wrap(<PresentationPage />)}</ProtectedRoute>} />
        <Route path="/onboarding" element={<ProtectedRoute>{wrap(<Onboarding />)}</ProtectedRoute>} />
        <Route path="/prompt-generator" element={<ProtectedRoute>{wrap(<PromptGeneratorPage />)}</ProtectedRoute>} />
        <Route path="/design" element={<ProtectedRoute>{wrap(<DesignGalleryPage />)}</ProtectedRoute>} />
        <Route path="/auth/callback" element={wrap(<AuthCallback />)} />
        {/* Pricing lives on the landing page now; keep old links, Stripe's
            cancel URL and emails working. */}
        <Route path="/pricing" element={<Navigate to={{ pathname: '/', hash: '#pricing' }} replace />} />
        <Route path="/services/:slug" element={wrap(<ServicePage />)} />
        <Route path="/billing/success" element={<ProtectedRoute>{wrap(<BillingSuccess />)}</ProtectedRoute>} />
        <Route path="/terms" element={wrap(<Terms />)} />
        <Route path="/privacy" element={wrap(<Privacy />)} />
        <Route path="/analytics" element={<ProtectedRoute>{wrap(<AnalyticsDashboard />)}</ProtectedRoute>} />
        <Route path="/profile" element={<ProtectedRoute>{wrap(<Profile />)}</ProtectedRoute>} />
        <Route path="/team" element={<ProtectedRoute>{wrap(<TeamPage />)}</ProtectedRoute>} />
        <Route path="/team/join" element={wrap(<TeamJoin />)} />
      </Routes>
      <CookieConsent />
      <Analytics />
      <SpeedInsights />
    </AuthProvider>
    </ThemeProvider>
  );
}
