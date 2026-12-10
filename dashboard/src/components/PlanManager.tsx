import { useState } from 'react';
import { Check, Crown, Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useAuth } from '@/hooks/useAuth';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Plan, PlanInfo } from '@/types';

// Libellés des fonctionnalités affichés sur la page Abonnement.
const FEATURE_LABELS: Record<string, string> = {
  quote_customization: 'Personnalisation du modèle de devis (offre Pro)',
  unlimited_quotes: 'Devis illimités (offre Entreprise)',
  multi_company: 'Plusieurs espaces entreprise (offre Entreprise)',
};

// Offres dans l'ordre croissant, avec prix HT mensuel.
const PLANS: { id: Plan; name: string; price: number }[] = [
  { id: 'essentiel', name: 'Essentiel', price: 29 },
  { id: 'pro', name: 'Pro', price: 59 },
  { id: 'entreprise', name: 'Entreprise', price: 129 },
];

// Abonnement de l'entreprise active ; modifiable par l'owner.
export function PlanManager() {
  const { activeMembership, refreshSession } = useAuth();
  const { data: plan, loading, error, refetch } = useApi<PlanInfo>('/api/v1/billing/plan');
  const [changing, setChanging] = useState(false);
  const [changeError, setChangeError] = useState('');
  const isOwner = activeMembership?.role === 'owner';

  const changePlan = async (target: Plan) => {
    setChanging(true);
    setChangeError('');
    try {
      await api.post('/api/v1/billing/plan', { plan: target });
      await refreshSession();
      refetch();
    } catch (e) {
      setChangeError(userMessage(e));
    } finally {
      setChanging(false);
    }
  };

  if (loading) return <p className="py-10 text-center text-sm text-slate-400">Chargement…</p>;
  if (error || !plan)
    return <p className="py-10 text-center text-sm text-danger">Impossible de charger l'abonnement.</p>;

  const current = PLANS.find((p) => p.id === plan.plan) ?? PLANS[0];
  const isTop = current.id === 'entreprise';
  const { used, limit } = plan.quoteQuota;

  return (
    <div className="flex max-w-xl flex-col gap-6">
      <Card>
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Offre {current.name}
              </h2>
              <Badge tone={current.id === 'essentiel' ? 'slate' : 'brand'}>
                {current.id !== 'essentiel' && <Crown className="size-3" />} {current.price} € HT / mois
              </Badge>
            </div>
            <p className="mt-1 text-sm text-slate-500">
              {isTop
                ? 'Toutes les fonctionnalités sont débloquées pour cette entreprise.'
                : 'Passez à une offre supérieure pour débloquer plus de fonctionnalités.'}
            </p>
          </div>
        </div>

        {/* Quota de devis du mois */}
        <div className="mt-5 rounded-lg bg-slate-50 p-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-slate-700">Devis créés ce mois-ci</span>
            <span className="tabular-nums text-slate-500">
              {used}
              {limit !== null ? ` / ${limit}` : ' · illimité'}
            </span>
          </div>
          {limit !== null && (
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
              <div
                className={cn('h-full rounded-full', used >= limit ? 'bg-rose-500' : 'bg-brand-600')}
                style={{ width: `${Math.min(100, (used / limit) * 100)}%` }}
              />
            </div>
          )}
        </div>

        {/* Fonctionnalités */}
        <ul className="mt-5 space-y-2.5">
          {Object.entries(FEATURE_LABELS).map(([key, label]) => {
            const enabled = plan.features[key];
            return (
              <li key={key} className="flex items-center gap-2.5 text-sm">
                <span
                  className={cn(
                    'grid size-5 shrink-0 place-items-center rounded-full',
                    enabled ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-400',
                  )}
                >
                  {enabled ? <Check className="size-3" /> : <Crown className="size-3" />}
                </span>
                <span className={enabled ? 'text-slate-700' : 'text-slate-400'}>{label}</span>
              </li>
            );
          })}
        </ul>

        <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
          {PLANS.filter((p) => p.id !== current.id).map((p) => {
            const upgrade = PLANS.indexOf(p) > PLANS.indexOf(current);
            return (
              <Button
                key={p.id}
                variant={upgrade ? undefined : 'secondary'}
                onClick={() => changePlan(p.id)}
                loading={changing}
                disabled={!isOwner}
              >
                {upgrade && <Sparkles className="size-4" />}
                {upgrade ? 'Passer' : 'Revenir'} à l'offre {p.name} ({p.price} €)
              </Button>
            );
          })}
          {!isOwner && (
            <span className="text-xs text-slate-400">
              Seul le propriétaire peut changer d'abonnement.
            </span>
          )}
          {changeError && <span role="alert" className="text-sm text-danger">{changeError}</span>}
        </div>
        <p className="mt-3 text-xs text-slate-400">
          Le paiement en ligne (Stripe) arrive bientôt : le changement de plan est immédiat et sans
          facturation pendant la bêta.
        </p>
      </Card>
    </div>
  );
}
