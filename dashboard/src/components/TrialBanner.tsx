import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Clock, Lock, X } from 'lucide-react';
import { buttonClasses } from '@/components/ui/button-variants';
import { useApi } from '@/hooks/useApi';
import type { PlanInfo } from '@/types';

const DAY_MS = 86_400_000;

// Essai en cours (jours restants) ou terminé sans abonnement (lecture seule, côté serveur).
export function TrialBanner() {
  const { data: plan } = useApi<PlanInfo>('/api/v1/billing/plan');
  // Fermeture valable jusqu'au prochain rechargement de la page (pas de stockage).
  const [dismissed, setDismissed] = useState(false);
  const onSubscriptionPage = useLocation().pathname.startsWith('/dashboard/subscription');

  if (!plan || !plan.onlinePayment || dismissed) return null;

  const expired = !plan.access;
  if (!expired && (!plan.trialEndsAt || plan.hasSubscription)) return null;

  const daysLeft = plan.trialEndsAt
    ? Math.max(1, Math.ceil((new Date(plan.trialEndsAt).getTime() - Date.now()) / DAY_MS))
    : 0;

  return (
    <div
      role="status"
      className={
        expired
          ? 'flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-900 max-sm:grid max-sm:grid-cols-[auto_1fr_auto] sm:px-6 max-sm:[&>:last-child]:col-start-3 max-sm:[&>:last-child]:row-start-1 max-sm:[&>:nth-child(3)]:col-start-2 max-sm:[&>:nth-child(3)]:justify-self-start'
          : 'flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-sm text-slate-700 max-sm:grid max-sm:grid-cols-[auto_1fr_auto] sm:px-6 max-sm:[&>:last-child]:col-start-3 max-sm:[&>:last-child]:row-start-1 max-sm:[&>:nth-child(3)]:col-start-2 max-sm:[&>:nth-child(3)]:justify-self-start'
      }
    >
      {expired ? (
        <Lock className="size-4 shrink-0" aria-hidden="true" />
      ) : (
        <Clock className="size-4 shrink-0" aria-hidden="true" />
      )}
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere] max-sm:text-xs">
        {expired
          ? 'Votre essai gratuit est terminé : votre espace est en lecture seule et votre assistant en ligne est désactivé. Abonnez-vous pour reprendre là où vous en étiez.'
          : `Essai gratuit : ${daysLeft === 1 ? 'dernier jour' : `encore ${daysLeft} jours`}, sans carte bancaire.`}
      </p>
      {!onSubscriptionPage && (
        <Link
          to="/dashboard/subscription"
          className={buttonClasses(expired ? 'primary' : 'secondary', 'sm')}
        >
          Choisir une offre
        </Link>
      )}
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Fermer"
        className={`-mr-1 rounded-lg p-2 ${expired ? 'text-rose-900/70 hover:bg-rose-100 hover:text-rose-900' : 'text-slate-500 hover:bg-slate-200 hover:text-slate-700'}`}
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
