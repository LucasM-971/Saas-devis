import * as Sentry from '@sentry/react';
import { getConsent, onConsentChange } from '@/lib/consent';

// Sentry : activé seulement si VITE_SENTRY_DSN est fourni au build (comme SENTRY_DSN côté API).
// À importer en premier dans main.tsx, avant tout autre code de l'app.
const dsn = import.meta.env.VITE_SENTRY_DSN as string | undefined;

// Démarre seulement si l'utilisateur a accepté le suivi des erreurs (bannière cookies).
let started = false;
function start() {
  if (started || !dsn || /^\/payer\//i.test(location.pathname)) return;
  started = true;
  Sentry.init({
    dsn,
    environment:
      (import.meta.env.VITE_SENTRY_ENVIRONMENT as string | undefined) ?? import.meta.env.MODE,
    release: import.meta.env.VITE_SENTRY_RELEASE as string | undefined,
    // RGPD : ni utilisateur, ni cookies, ni en-têtes, ni corps HTTP, ni paramètres d'URL
    // (ceux-ci portent les jetons de /reset-password, /verify-email, /accept-invite).
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
    },
    integrations: (defaults) => defaults.filter(({ name }) => name !== 'Breadcrumbs'),
    beforeSend(event) {
      if (/^\/(?:payer\/|d(?:\/|$)|reset-password\/?$|verify-email\/?$|accept-invite\/?$)/i.test(location.pathname)) {
        return null;
      }
      delete event.request;
      delete event.breadcrumbs;
      delete event.extra;
      delete event.transaction;
      delete event.message;
      event.exception?.values?.forEach((value) => { delete value.value; });
      return event;
    },
  });
}

if (getConsent()?.errors) start();
onConsentChange((c) => {
  if (c?.errors) start();
  else if (started) {
    started = false;
    void Sentry.close();
  }
});
