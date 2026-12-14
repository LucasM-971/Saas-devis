import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Clock, Loader2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/button-variants';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import type { PlanInfo } from '@/types';

const PLAN_NAMES: Record<string, string> = {
  essentiel: 'Essentiel',
  pro: 'Pro',
  entreprise: 'Entreprise',
};

type Confirmation = { status: 'complete' | 'pending'; plan: PlanInfo };
type State =
  | { kind: 'checking' }
  | { kind: 'complete'; plan: PlanInfo }
  | { kind: 'pending' }
  | { kind: 'error'; message: string };

// Délais entre deux vérifications (ms) : ~25 s au total avant d'afficher « en cours ».
const RETRY_DELAYS = [1500, 2500, 4000, 7000, 10000];

type Props = { sessionId: string | null; onDone: () => void };

// Écran affiché au retour de Stripe Checkout : vérifie le paiement et confirme l'offre.
export function CheckoutResult({ sessionId, onDone }: Props) {
  const { refreshSession } = useAuth();
  const [state, setState] = useState<State>({ kind: 'checking' });
  const timer = useRef<number | undefined>(undefined);
  // Ref : une nouvelle identité de refreshSession ne doit pas relancer la vérification.
  const refresh = useRef(refreshSession);
  refresh.current = refreshSession;

  const check = useCallback(
    async (attempt: number) => {
      try {
        const res = await api.post<Confirmation>('/api/v1/billing/checkout/confirm', { sessionId });
        if (res.status === 'complete') {
          setState({ kind: 'complete', plan: res.plan });
          void refresh.current();
          return;
        }
        if (attempt < RETRY_DELAYS.length) {
          timer.current = window.setTimeout(() => void check(attempt + 1), RETRY_DELAYS[attempt]);
        } else {
          setState({ kind: 'pending' });
        }
      } catch (e) {
        setState({ kind: 'error', message: userMessage(e) });
      }
    },
    [sessionId],
  );

  useEffect(() => {
    void check(0);
    return () => window.clearTimeout(timer.current);
  }, [check]);

  const retry = () => {
    setState({ kind: 'checking' });
    void check(0);
  };

  return (
    <Card className="mx-auto max-w-lg px-8 py-10 text-center" role="status" aria-live="polite">
      {state.kind === 'checking' && (
        <>
          <Loader2 className="text-brand-600 mx-auto size-10 animate-spin" />
          <h2 className="mt-5 text-lg font-semibold text-slate-900">
            Vérification de votre paiement…
          </h2>
          <p className="mt-2 text-sm text-slate-500">Cela ne prend que quelques secondes.</p>
        </>
      )}

      {state.kind === 'complete' && (
        <>
          <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
          <h2 className="mt-5 text-xl font-semibold text-slate-900">
            {state.plan.trialEndsAt ? 'Essai gratuit activé' : 'Paiement confirmé'}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Merci ! Votre offre <strong>{PLAN_NAMES[state.plan.plan] ?? state.plan.plan}</strong>{' '}
            est active dès maintenant
            {state.plan.trialEndsAt
              ? `, gratuitement jusqu'au ${new Date(state.plan.trialEndsAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}.`
              : '.'}
          </p>
          <p className="mt-1 text-sm text-slate-500">
            {state.plan.quoteQuota.limit === null
              ? 'Vous pouvez créer des devis en illimité.'
              : `Vous pouvez créer jusqu'à ${state.plan.quoteQuota.limit} devis par mois.`}{' '}
            Vos factures sont disponibles dans « Factures et moyen de paiement ».
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Link to="/dashboard" className={buttonClasses('primary')}>
              Aller au tableau de bord
            </Link>
            <Button variant="secondary" onClick={onDone}>
              Voir mon abonnement
            </Button>
          </div>
        </>
      )}

      {state.kind === 'pending' && (
        <>
          <Clock className="mx-auto size-12 text-amber-500" />
          <h2 className="mt-5 text-xl font-semibold text-slate-900">
            Paiement en cours de traitement
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Stripe n'a pas encore confirmé votre paiement. Certains moyens de paiement prennent
            quelques minutes : votre offre s'activera automatiquement, vous pouvez quitter cette
            page.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button onClick={retry}>Vérifier à nouveau</Button>
            <Button variant="secondary" onClick={onDone}>
              Voir mon abonnement
            </Button>
          </div>
        </>
      )}

      {state.kind === 'error' && (
        <>
          <XCircle className="text-danger mx-auto size-12" />
          <h2 className="mt-5 text-xl font-semibold text-slate-900">Vérification impossible</h2>
          <p className="mt-2 text-sm text-slate-600">
            {state.message} Si vous avez été débité, votre offre sera activée automatiquement dans
            quelques minutes.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <Button onClick={retry}>Réessayer</Button>
            <Button variant="secondary" onClick={onDone}>
              Voir mon abonnement
            </Button>
          </div>
        </>
      )}
    </Card>
  );
}
