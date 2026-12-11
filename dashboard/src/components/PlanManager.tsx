import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, CreditCard } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/hooks/useAuth';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import { toast } from '@/lib/toast';
import type { Plan, PlanInfo } from '@/types';

// Offres dans l'ordre croissant : prix HT mensuel, équivalent mensuel en annuel et contenu.
const PLANS: {
  id: Plan;
  name: string;
  price: number;
  yearly: number;
  includes: string[];
}[] = [
  {
    id: 'gratuit',
    name: 'Gratuit',
    price: 0,
    yearly: 0,
    includes: [
      '30 devis par mois',
      'Assistant IA qui qualifie vos demandes',
      'Page de demande de devis en ligne',
      'Factures et relances automatiques',
      "1 zone d'intervention",
      '1 utilisateur',
    ],
  },
  {
    id: 'essentiel',
    name: 'Essentiel',
    price: 29,
    yearly: 24,
    includes: [
      '500 devis par mois',
      'Assistant IA qui qualifie vos demandes',
      'Page de demande de devis en ligne',
      'Factures et relances automatiques',
      "Jusqu'à 3 zones d'intervention",
      '1 utilisateur',
    ],
  },
  {
    id: 'pro',
    name: 'Pro',
    price: 59,
    yearly: 49,
    includes: [
      'Devis illimités',
      'Assistant IA qui qualifie vos demandes',
      'Page de demande de devis en ligne',
      'Factures et relances automatiques',
      "Zones d'intervention illimitées",
      "Jusqu'à 3 utilisateurs",
      'Devis à vos couleurs, avec votre logo',
      'Widget sans la mention Quottra',
      'Support prioritaire',
    ],
  },
  {
    id: 'entreprise',
    name: 'Entreprise',
    price: 119,
    yearly: 99,
    includes: [
      'Tout le contenu de Pro',
      "Jusqu'à 10 utilisateurs",
      'Plusieurs espaces entreprise',
      'Un seul compte pour toutes vos sociétés',
      'Support prioritaire',
    ],
  },
];

const RECOMMENDED: Plan = 'pro';

type Interval = 'monthly' | 'yearly';

const CHECKOUT_MESSAGES: Record<string, string> = {
  cancel: "Paiement annulé : votre offre n'a pas changé.",
};

// Abonnement de l'entreprise active ; modifiable par l'owner.
export function PlanManager() {
  const { activeMembership, refreshSession } = useAuth();
  const { data: plan, loading, error, refetch } = useApi<PlanInfo>('/api/v1/billing/plan');
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState('');
  const [interval, setBillingInterval] = useState<Interval>('yearly');
  const [params, setParams] = useSearchParams();
  const checkoutStatus = params.get('checkout');
  const isOwner = activeMembership?.role === 'owner';

  const redirectTo = async (path: string, body?: unknown) => {
    const { url } = await api.post<{ url: string | null }>(path, body);
    if (url) {
      window.location.assign(url);
      return true;
    }
    return false;
  };

  const changePlan = async (target: Plan) => {
    setChanging(true);
    setChangeError('');
    try {
      if (plan?.onlinePayment) {
        // Sans abonnement : redirection vers Stripe Checkout. Sinon : changement au prorata.
        if (await redirectTo('/api/v1/billing/checkout', { plan: target, interval })) return;
        window.setTimeout(refetch, 2000);
      } else {
        await api.post('/api/v1/billing/plan', { plan: target });
        toast.success(`Offre ${PLANS.find((p) => p.id === target)?.name ?? target} activée`);
      }
      await refreshSession();
      refetch();
    } catch (e) {
      setChangeError(userMessage(e));
    } finally {
      setChanging(false);
    }
  };

  const openPortal = async () => {
    setChanging(true);
    setChangeError('');
    try {
      await redirectTo('/api/v1/billing/portal');
    } catch (e) {
      setChangeError(userMessage(e));
    } finally {
      setChanging(false);
    }
  };

  if (loading) return <p className="py-10 text-center text-sm text-slate-400">Chargement…</p>;
  if (error || !plan)
    return (
      <p className="text-danger py-10 text-center text-sm">Impossible de charger l'abonnement.</p>
    );

  const current = PLANS.find((p) => p.id === plan.plan) ?? PLANS[0];
  const { used, limit } = plan.quoteQuota;

  const online = plan.onlinePayment;
  const canChangePlan = online || plan.simulationAvailable;
  // Premier abonnement payant : l'offre actuelle n'est pas encore payée.
  const firstSubscription = online && !plan.hasSubscription;

  // Essai en cours sans abonnement : souscrire maintenant ne facture rien avant sa fin.
  const trialOffered = firstSubscription && plan.trialEndsAt !== null;
  const trialEnd = plan.trialEndsAt
    ? new Date(plan.trialEndsAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })
    : null;

  const currentIndex = PLANS.indexOf(current);
  const yearly = online && interval === 'yearly';

  return (
    <div className="flex flex-col gap-6">
      {checkoutStatus && CHECKOUT_MESSAGES[checkoutStatus] && (
        <div
          role="status"
          className={cn(
            'flex items-start justify-between gap-3 rounded-lg px-4 py-3 text-sm',
            'bg-slate-100 text-slate-700',
          )}
        >
          {CHECKOUT_MESSAGES[checkoutStatus]}
          <button
            type="button"
            className="focus-visible:outline-brand-600 text-xs underline focus-visible:outline-2"
            onClick={() => setParams({}, { replace: true })}
          >
            Fermer
          </button>
        </div>
      )}

      {/* Situation actuelle : offre et consommation du mois */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-4">
          <div>
            <p className="text-sm text-slate-500">Votre offre</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-900">
              {current.name}
              {firstSubscription && (
                <span className="ml-2 text-sm font-normal text-slate-500">non souscrite</span>
              )}
            </p>
            {trialEnd && (
              <p className="mt-1 text-sm text-slate-600">
                Essai gratuit jusqu'au {trialEnd}.{' '}
                {plan.hasSubscription
                  ? 'Ajoutez un moyen de paiement avant cette date pour garder votre offre.'
                  : "Choisissez une offre avant cette date pour continuer après l'essai."}
              </p>
            )}
          </div>
          <div className="min-w-56 flex-1 sm:max-w-sm">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-500">Devis créés ce mois-ci</span>
              <span className="font-medium text-slate-900 tabular-nums">
                {used}
                {limit !== null ? ` sur ${limit}` : ' (illimité)'}
              </span>
            </div>
            {limit !== null && (
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                <div
                  className={cn(
                    'h-full origin-left rounded-full',
                    used >= limit ? 'bg-rose-500' : 'bg-brand-600',
                  )}
                  style={{ transform: `scaleX(${Math.min(1, used / limit)})` }}
                />
              </div>
            )}
          </div>
          {online && plan.hasSubscription && (
            <Button variant="secondary" onClick={openPortal} loading={changing} disabled={!isOwner}>
              <CreditCard className="size-4" /> Factures et moyen de paiement
            </Button>
          )}
        </div>
      </Card>

      {/* Comparatif des offres */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-base font-semibold text-slate-900">
          {firstSubscription ? 'Choisissez votre offre' : "Changer d'offre"}
        </h2>
        {online && (
          <div
            role="radiogroup"
            aria-label="Facturation"
            className="inline-flex rounded-lg bg-slate-100 p-1 text-sm"
          >
            {(['yearly', 'monthly'] as const).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={interval === i}
                onClick={() => setBillingInterval(i)}
                className={cn(
                  'focus-visible:outline-brand-600 rounded-md px-3 py-1.5 focus-visible:outline-2',
                  interval === i
                    ? 'bg-white font-medium text-slate-900 shadow-sm'
                    : 'text-slate-500 hover:text-slate-700',
                )}
              >
                {i === 'monthly' ? 'Mensuel' : 'Annuel (−15 %)'}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Mobile : offres empilées ; ≥ md : 3 colonnes de largeur égale. */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4 xl:grid-cols-4 [&>*]:min-w-0">
        {PLANS.map((p, index) => {
          const isCurrent = p.id === current.id && (!firstSubscription || p.id === 'gratuit');
          const upgrade = index > currentIndex;
          const price = yearly ? p.yearly : p.price;
          const label = trialOffered
            ? `Essayer ${p.name}`
            : firstSubscription
              ? `Choisir ${p.name}`
              : upgrade
                ? `Passer à ${p.name}`
                : `Revenir à ${p.name}`;
          return (
            <section
              key={p.id}
              aria-label={`Offre ${p.name}`}
              className={cn(
                'flex flex-col rounded-xl border bg-white p-4 lg:p-5',
                isCurrent ? 'border-brand-600 ring-brand-600 ring-1' : 'border-slate-200',
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-semibold text-slate-900">{p.name}</h3>
                {isCurrent ? (
                  <Badge tone="brand">Offre actuelle</Badge>
                ) : (
                  p.id === RECOMMENDED && <Badge tone="brand">Recommandé</Badge>
                )}
              </div>
              <p className="mt-3 flex flex-wrap items-baseline gap-x-1.5 whitespace-nowrap">
                {yearly && (
                  <s className="text-base text-slate-400 tabular-nums">
                    <span className="sr-only">au lieu de </span>
                    {p.price} €
                  </s>
                )}
                <span className="text-2xl font-semibold text-slate-900 tabular-nums xl:text-3xl">
                  {price} €
                </span>
                <span className="text-sm text-slate-500">HT / mois</span>
              </p>
              <ul className={'mt-4 flex-1 space-y-1 text-sm text-slate-700'}>
                {p.includes.map((item) => (
                  <li key={item} className="flex items-start gap-2">
                    <Check className="text-brand-600 mt-0.5 size-4 shrink-0" />
                    {item}
                  </li>
                ))}
              </ul>
              <div className="mt-4">
                {isCurrent ? (
                  <p className="py-2 text-center text-sm text-slate-500">Votre offre en cours</p>
                ) : (
                  <Button
                    className="w-full justify-center"
                    variant={upgrade || firstSubscription ? undefined : 'secondary'}
                    // Retour au gratuit avec Stripe : résiliation via le portail client.
                    onClick={() => (online && p.id === 'gratuit' ? openPortal() : changePlan(p.id))}
                    loading={changing}
                    disabled={!isOwner || !canChangePlan}
                  >
                    {label}
                  </Button>
                )}
              </div>
            </section>
          );
        })}
      </div>

      <div className="flex flex-col gap-1 text-xs text-slate-400">
        {!isOwner && <p>Seul le propriétaire de l'entreprise peut changer d'abonnement.</p>}
        {!canChangePlan && <p>Le changement d’offre est indisponible pour le moment.</p>}
        {changeError && (
          <p role="alert" className="text-danger text-sm">
            {changeError}
          </p>
        )}
        <p>
          {trialOffered &&
            `Choisir une offre maintenant ne vous coûte rien avant le ${trialEnd} et ne demande pas de carte bancaire. Sans abonnement payé à la fin de l'essai, votre espace passe en lecture seule. `}
          {online &&
            !plan.access &&
            "Votre essai gratuit est terminé : votre espace est en lecture seule jusqu'à la souscription. "}
          {online
            ? 'Paiement sécurisé par Stripe. Sans engagement : résiliable à tout moment depuis « Factures et moyen de paiement ».'
            : "Paiement en ligne non configuré : le changement d'offre est immédiat et sans facturation."}
        </p>
      </div>
    </div>
  );
}
