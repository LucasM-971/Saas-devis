import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Toggle } from '@/components/ui/Toggle';
import { getConsent, onConsentChange, setConsent } from '@/lib/consent';

// Bannière de consentement : s'affiche tant que l'utilisateur n'a pas choisi (ou après 6 mois).
// « Refuser » est aussi visible qu'« Accepter », comme l'exige la CNIL.
export function CookieBanner() {
  const [open, setOpen] = useState(() => getConsent() === null);
  const [custom, setCustom] = useState(false);
  const [errors, setErrors] = useState(false);

  useEffect(() => onConsentChange((c) => setOpen(c === null)), []);

  if (open === false) return null;

  const choose = (value: boolean) => {
    setConsent(value);
    setCustom(false);
  };

  return (
    <div
      role="dialog"
      aria-live="polite"
      aria-label="Paramètres des cookies"
      className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-5 shadow-lg sm:inset-x-auto sm:right-4 sm:bottom-4"
    >
      <h2 className="text-sm font-semibold text-slate-900">Cookies</h2>
      <p className="mt-1 text-sm text-slate-600">
        Nous utilisons des cookies nécessaires au fonctionnement du site et, avec votre accord, un
        suivi anonyme des erreurs pour corriger les bugs. Aucune publicité.{' '}
        <Link to="/confidentialite" className="underline hover:text-slate-900">
          En savoir plus
        </Link>
      </p>

      {custom && (
        <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Nécessaires</p>
              <p className="text-xs text-slate-500">Connexion et sécurité. Toujours actifs.</p>
            </div>
            <span className="text-xs font-medium text-slate-500">Toujours actifs</span>
          </div>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-slate-900">Suivi des erreurs</p>
              <p className="text-xs text-slate-500">
                Rapports d'erreur anonymes (Sentry), sans données personnelles.
              </p>
            </div>
            <Toggle checked={errors} onChange={setErrors} label="Suivi des erreurs" />
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap justify-end gap-2">
        {custom ? (
          <Button size="sm" onClick={() => choose(errors)}>
            Enregistrer mes choix
          </Button>
        ) : (
          <>
            <Button size="sm" variant="ghost" onClick={() => setCustom(true)}>
              Personnaliser
            </Button>
            <Button size="sm" variant="secondary" onClick={() => choose(false)}>
              Tout refuser
            </Button>
            <Button size="sm" onClick={() => choose(true)}>
              Tout accepter
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
