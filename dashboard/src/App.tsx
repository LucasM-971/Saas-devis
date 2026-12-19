import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import * as Sentry from '@sentry/react';
import { AuthProvider } from '@/context/AuthContext';
import { PageTransition } from '@/components/PageTransition';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { Toaster } from '@/components/ui/Toaster';
import { CookieBanner } from '@/components/CookieBanner';
import AuthLayout from '@/layouts/AuthLayout';
import DashboardLayout from '@/layouts/DashboardLayout';
import Landing from '@/pages/Landing';
import DemoEntry from '@/pages/DemoEntry';
import HostedChat from '@/pages/HostedChat';
import QuoteResponse from '@/pages/QuoteResponse';
import InvoicePay from '@/pages/InvoicePay';
import Login from '@/pages/auth/Login';
import Register from '@/pages/auth/Register';
import ForgotPassword from '@/pages/auth/ForgotPassword';
import ResetPassword from '@/pages/auth/ResetPassword';
import VerifyEmail from '@/pages/auth/VerifyEmail';
import AcceptInvite from '@/pages/auth/AcceptInvite';
import Dashboard from '@/pages/Dashboard';
import Onboarding from '@/pages/Onboarding';
import BetaCodePage from '@/features/beta/BetaCodePage'; // programme bêta
import { BetaGate } from '@/features/beta/BetaGate'; // programme bêta
import CompanyNew from '@/pages/CompanyNew';
import Quotes from '@/pages/Quotes';
import Invoices from '@/pages/Invoices';
import QuoteTemplate from '@/pages/QuoteTemplate';
import Leads from '@/pages/Leads';
import Members from '@/pages/Members';
import Audit from '@/pages/Audit';
import Settings from '@/pages/Settings';
import Company from '@/pages/Company';
import Catalog from '@/pages/Catalog';
import Zone from '@/pages/Zone';
import Subscription from '@/pages/Subscription';
import Assistant from '@/pages/Assistant';
import ChatAI from '@/pages/ChatAI';
import Admin from '@/pages/Admin';
import Contact from '@/pages/Contact';

import Maintenance from '@/pages/Maintenance';
import { Cgu, Confidentialite, MentionsLegales } from '@/pages/legal/LegalPages';

// Mode maintenance : VITE_MAINTENANCE_MODE=true au build → toutes les routes affichent la page de maintenance.
// Nomme les transactions Sentry d'après la route (/dashboard/quotes) plutôt que l'URL brute.
const SentryRoutes = Sentry.withSentryReactRouterV7Routing(Routes);

const MAINTENANCE_MODE = import.meta.env.VITE_MAINTENANCE_MODE === 'true';

export default function App() {
  if (MAINTENANCE_MODE) {
    return (
      <BrowserRouter>
        <SentryRoutes>
          <Route path="/" element={<Maintenance />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </SentryRoutes>
      </BrowserRouter>
    );
  }

  return (
    <AuthProvider>
      <BrowserRouter>
        <SentryRoutes>
          {/* Authentification */}
          <Route element={<AuthLayout />}>
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route path="/forgot-password" element={<ForgotPassword />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify-email" element={<VerifyEmail />} />
            <Route path="/accept-invite" element={<AcceptInvite />} />
          </Route>

          {/* programme bêta : code Pro 7 jours, avant l'onboarding */}
          <Route path="/bienvenue" element={<BetaCodePage />} />

          {/* Anciennes URL /app/... → /dashboard/... (liens d'e-mails déjà envoyés, favoris) */}
          <Route path="/app/*" element={<LegacyAppRedirect />} />

          {/* Espace applicatif protégé */}
          <Route element={<ProtectedRoute />}>
            {/* Onboarding post-inscription : plein écran, hors chrome dashboard */}
            <Route path="/onboarding" element={<BetaGate><Onboarding /></BetaGate>} /> {/* programme bêta */}
            <Route path="/dashboard" element={<DashboardLayout />}>
              <Route index element={<Dashboard />} />
              <Route path="companies/new" element={<CompanyNew />} />
              <Route path="quotes" element={<Quotes />} />
              <Route path="invoices" element={<Invoices />} />
              <Route path="quote-template" element={<QuoteTemplate />} />
              <Route path="leads" element={<Leads />} />
              <Route path="members" element={<Members />} />
              <Route path="audit" element={<Audit />} />
              <Route path="assistant" element={<Assistant />} />
              <Route path="chat" element={<ChatAI />} />
              <Route path="subscription" element={<Subscription />} />
              <Route path="entreprise" element={<Company />} />
              <Route path="catalogue" element={<Catalog />} />
              <Route path="zone" element={<Zone />} />
              <Route path="settings" element={<Settings />} />
              <Route path="contact" element={<Contact />} />
              <Route path="admin" element={<Admin />} />
            </Route>
          </Route>

          {/* Chat hébergé — lien partageable donné aux clients (sans site web) */}
          <Route path="/c/:publicId" element={<HostedChat />} />
          <Route path="/d/:token?" element={<QuoteResponse />} />
          <Route path="/payer/:token" element={<InvoicePay />} />
          <Route path="/mentions-legales" element={<MentionsLegales />} />
          <Route path="/confidentialite" element={<Confidentialite />} />
          <Route path="/cgu" element={<Cgu />} />

          {/* Page d'accueil publique */}
          <Route
            path="/"
            element={
              <PageTransition>
                <Landing />
              </PageTransition>
            }
          />
          <Route
            path="/demo"
            element={
              <PageTransition>
                <DemoEntry />
              </PageTransition>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </SentryRoutes>
        <CookieBanner />
      </BrowserRouter>
      <Toaster />
    </AuthProvider>
  );
}

function LegacyAppRedirect() {
  const { pathname, search, hash } = useLocation();
  return <Navigate to={pathname.replace(/^\/app/, '/dashboard') + search + hash} replace />;
}
