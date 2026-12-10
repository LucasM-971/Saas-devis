import './instrument';
import { StrictMode } from 'react';
import * as Sentry from '@sentry/react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/inter/index.css';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

// En production : aucune erreur non gérée n'est écrite dans la console.
if (import.meta.env.PROD) {
  window.addEventListener('unhandledrejection', (e) => e.preventDefault());
  window.addEventListener('error', (e) => e.preventDefault());
}

// Les erreurs React partent vers Sentry (no-op sans DSN). En dev, on garde le log console ;
// en prod, rien n'est écrit dans la console.
const logInDev = (error: unknown, info: { componentStack?: string | null }) => {
  if (import.meta.env.DEV) console.error(error, info.componentStack);
};

createRoot(document.getElementById('root')!, {
  onCaughtError: Sentry.reactErrorHandler(logInDev),
  onUncaughtError: Sentry.reactErrorHandler(logInDev),
  onRecoverableError: Sentry.reactErrorHandler(logInDev),
}).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
