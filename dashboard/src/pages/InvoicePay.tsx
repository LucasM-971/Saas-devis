// Page publique envoyée au client : régler sa facture par carte (Stripe Checkout).
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CreditCard, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { api, ApiError, userMessage } from '@/lib/api';
import { formatCurrency } from '@/lib/format';

type PublicInvoice = {
  reference: string;
  companyName: string;
  amountDue: number;
};

const base = '/api/v1/public/invoices';

export default function InvoicePay() {
  const { token = '' } = useParams();
  const [params] = useSearchParams();
  const justPaid = params.get('statut') === 'paye';
  const [invoice, setInvoice] = useState<PublicInvoice | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (token === 'retour') return;
    let active = true;
    api
      .get<PublicInvoice>(`${base}/${encodeURIComponent(token)}`)
      .then((data) => active && setInvoice(data))
      .catch((e) => {
        if (!active) return;
        if (e instanceof ApiError && e.status === 404) setNotFound(true);
        else setError(userMessage(e));
      });
    return () => {
      active = false;
    };
  }, [token]);

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const { url } = await api.post<{ url: string }>(
        `${base}/${encodeURIComponent(token)}/checkout`,
      );
      window.location.assign(url);
    } catch (e) {
      setError(userMessage(e));
      setBusy(false);
    }
  };

  if (token === 'retour') {
    return <Shell>{justPaid ? 'Paiement en cours de validation.' : 'Paiement interrompu. Vous pouvez rouvrir votre lien.'}</Shell>;
  }
  if (notFound)
    return (
      <Shell>
        <h1 className="text-lg font-semibold text-slate-900">Lien de paiement invalide</h1>
        <p className="mt-2 text-sm text-slate-600">
          Ce lien ne correspond à aucune facture. Utilisez le lien du dernier e-mail reçu.
        </p>
      </Shell>
    );
  if (!invoice)
    return (
      <Shell>
        <p className="text-sm text-slate-500">{error ?? 'Chargement…'}</p>
      </Shell>
    );


  return (
    <Shell>
      <p className="text-sm font-semibold text-brand-600">{invoice.companyName}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Facture {invoice.reference}</h1>
      <dl className="mt-6 rounded-xl border border-brand-100 bg-brand-50/60 p-5 text-sm">
        <Row label="Reste à payer">{formatCurrency(invoice.amountDue)}</Row>
      </dl>
      <div className="mt-5">
            <Button className="h-auto min-h-12 w-full whitespace-normal py-3" size="lg" disabled={busy} onClick={pay}>
              <CreditCard className="size-4" />
              {busy ? 'Redirection…' : `Payer ${formatCurrency(invoice.amountDue)} par carte`}
            </Button>
            <p className="mt-4 flex items-start justify-center gap-2 text-xs leading-relaxed text-slate-600">
              <Lock className="mt-0.5 size-3.5 shrink-0" />
              Paiement sécurisé par Stripe, versé directement à {invoice.companyName}.
            </p>
        {error && <p role="alert" className="mt-3 text-sm text-rose-600">{error}</p>}
      </div>
    </Shell>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <dt className="font-medium text-slate-600">{label}</dt>
      <dd className="text-3xl font-semibold tracking-tight text-brand-800 tabular-nums">{children}</dd>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-8">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-5 shadow-card [overflow-wrap:anywhere] sm:p-8">
        {children}
      </div>
    </main>
  );
}
