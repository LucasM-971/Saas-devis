import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CreditCard } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

export type ConnectStatus = { available: boolean; linked: boolean; ready: boolean; feePercent: number };

// Paiement des factures par carte : le client paie en ligne, l'argent arrive sur le compte
// Stripe de l'artisan, l'encaissement s'enregistre tout seul sur la facture.
export function StripeConnectSettings() {
  const { activeMembership } = useAuth();
  const isOwner = activeMembership?.role === 'owner';
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<ConnectStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const back = params.get('stripe');

  useEffect(() => {
    let active = true;
    // Retour de l'inscription Stripe : on relit l'état du compte sans attendre le webhook.
    const load = back && isOwner
      ? api.post<ConnectStatus>('/api/v1/billing/connect/refresh')
      : api.get<ConnectStatus>('/api/v1/billing/connect');
    load
      .then((s) => {
        if (!active) return;
        setStatus(s);
        if (back === 'retour' && s.ready) toast.success('Paiement par carte activé');
        if (back) setParams((p) => { p.delete('stripe'); return p; }, { replace: true });
      })
      .catch(() => active && setStatus(null));
    return () => {
      active = false;
    };
  }, [back, isOwner, setParams]);

  const go = async (path: string) => {
    setBusy(true);
    try {
      const { url } = await api.post<{ url: string }>(path);
      window.location.assign(url);
    } catch (e) {
      toast.error(userMessage(e));
      setBusy(false);
    }
  };

  if (!status?.available) return null;
  return (
    <Card>
      <CardHeader
        title="Paiement par carte"
        subtitle="Vos clients règlent leurs factures en ligne ; l'argent est versé sur votre compte bancaire."
        action={
          status.ready ? (
            <Badge tone="green">Activé</Badge>
          ) : status.linked ? (
            <Badge tone="amber">Inscription à terminer</Badge>
          ) : undefined
        }
      />
      <div className="flex flex-col gap-3 text-sm text-slate-600">
        <p>
          Un bouton « Payer par carte » est ajouté aux factures (PDF et e-mail). Le paiement est
          enregistré automatiquement sur la facture. Frais Stripe à votre charge
          {status.feePercent > 0 ? `, plus ${status.feePercent} % de commission Quottra` : ''}.
        </p>
        {!isOwner ? (
          <p className="text-xs text-slate-400">Seul le propriétaire de l'entreprise peut relier un compte Stripe.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {!status.ready && (
              <Button disabled={busy} onClick={() => go('/api/v1/billing/connect/onboard')}>
                <CreditCard className="size-4" />
                {status.linked ? "Terminer l'inscription Stripe" : 'Activer le paiement par carte'}
              </Button>
            )}
            {status.linked && (
              <Button variant="secondary" disabled={busy} onClick={() => go('/api/v1/billing/connect/dashboard')}>
                Ouvrir mon espace Stripe
              </Button>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
