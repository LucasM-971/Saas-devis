import { StrictMode } from 'react';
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

createRoot(document.getElementById('root')!, {
  // Remplace le log console par défaut de React (prod uniquement).
  ...(import.meta.env.PROD && {
    onCaughtError: () => {},
    onUncaughtError: () => {},
    onRecoverableError: () => {},
  }),
}).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
