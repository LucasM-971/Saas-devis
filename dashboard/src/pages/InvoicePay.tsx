// Page publique envoyée au client : régler sa facture par carte (Stripe Checkout).
import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { CheckCircle2, CreditCard, Lock } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { api, ApiError, userMessage } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';

type PublicInvoice = {
  reference: string;
  companyName: string;
  clientName: string;
  amount: number;
  amountDue: number;
  issuedOn: string;
  dueOn: string | null;
  state: 'a_payer' | 'payee' | 'annulee';
  cardPayment: boolean;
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

  const paid = invoice.state === 'payee' || justPaid;
  return (
    <Shell>
      <p className="text-sm text-slate-500">{invoice.companyName}</p>
      <h1 className="mt-1 text-xl font-semibold text-slate-900">Facture {invoice.reference}</h1>
      <dl className="mt-5 space-y-2 text-sm">
        <Row label="Client">{invoice.clientName}</Row>
        <Row label="Émise le">{formatDate(invoice.issuedOn)}</Row>
        {invoice.dueOn && <Row label="Échéance">{formatDate(invoice.dueOn)}</Row>}
        <Row label="Montant TTC">{formatCurrency(invoice.amount)}</Row>
        {!paid && invoice.state === 'a_payer' && invoice.amountDue !== invoice.amount && (
          <Row label="Reste à payer">{formatCurrency(invoice.amountDue)}</Row>
        )}
      </dl>

      <div className="mt-6 border-t border-slate-100 pt-6">
        {paid ? (
          <div className="flex items-start gap-3 text-sm text-slate-700">
            <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
            <p>
              {justPaid && invoice.state !== 'payee'
                ? 'Merci, votre paiement est en cours de validation. Vous recevrez un reçu de Stripe par e-mail.'
                : 'Cette facture est réglée. Merci !'}
            </p>
          </div>
        ) : invoice.state === 'annulee' ? (
          <p className="text-sm text-slate-600">
            Cette facture a été annulée : il n'y a rien à régler.
          </p>
        ) : invoice.cardPayment ? (
          <>
            <Button className="w-full" size="lg" disabled={busy} onClick={pay}>
              <CreditCard className="size-4" />
              {busy ? 'Redirection…' : `Payer ${formatCurrency(invoice.amountDue)} par carte`}
            </Button>
            <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-slate-400">
              <Lock className="size-3" />
              Paiement sécurisé par Stripe, versé directement à {invoice.companyName}.
            </p>
          </>
        ) : (
          <p className="text-sm text-slate-600">
            Le paiement par carte n'est pas disponible pour cette facture. Reportez-vous aux
            modalités de règlement indiquées sur la facture.
          </p>
        )}
        {error && <p className="mt-3 text-sm text-rose-600">{error}</p>}
      </div>
    </Shell>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium text-slate-900 tabular-nums">{children}</dd>
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        {children}
      </div>
    </main>
  );
}
