import { useSearchParams } from 'react-router-dom';
import { CheckoutResult } from '@/components/CheckoutResult';
import { PageHeader } from '@/components/PageHeader';
import { PlanManager } from '@/components/PlanManager';

export default function Subscription() {
  const [params, setParams] = useSearchParams();
  // Retour de Stripe après paiement : écran de confirmation à la place des offres.
  if (params.get('checkout') === 'success') {
    return (
      <div className="mx-auto max-w-5xl">
        <PageHeader title="Abonnement" subtitle="Confirmation de votre paiement." />
        <CheckoutResult
          sessionId={params.get('session_id')}
          onDone={() => setParams({}, { replace: true })}
        />
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Abonnement"
        subtitle="Choisissez l’offre adaptée à votre activité."
      />
      <div data-tour="plans">
        <PlanManager />
      </div>
    </div>
  );
}
