// Page publique envoyée au client : consulter, accepter ou refuser son devis.
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2, FileText, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { api, BASE_URL, userMessage } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';

type PublicQuote = {
  reference: string;
  companyName: string;
  clientName: string;
  total: number;
  subtotal: number;
  vatRate: number;
  currency: string;
  validUntil: string | null;
  state: 'pending' | 'accepted' | 'rejected' | 'expired';
  decidedAt: string | null;
  hasPdf: boolean;
  lines: { label: string; quantity: number; unit: string; unitPrice: number; total: number }[];
};

export default function QuoteResponse() {
  const { token = '' } = useParams();
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const base = `/api/v1/public/quotes/${encodeURIComponent(token)}`;

  useEffect(() => {
    api.get<PublicQuote>(base).then(setQuote).catch(() => setNotFound(true));
  }, [base]);

  const decide = async (action: 'accept' | 'reject') => {
    setBusy(true);
    setError(null);
    try {
      const body = action === 'accept' ? { agreed: true } : { reason: reason.trim() || null };
      setQuote(await api.post<PublicQuote>(`${base}/${action}`, body));
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  };

  if (notFound) {
    return (
      <Shell>
        <h1 className="text-lg font-semibold text-slate-900">Lien invalide ou expiré</h1>
        <p className="mt-2 text-sm text-slate-600">
          Ce lien ne correspond à aucun devis. Si l'entreprise vous a renvoyé le devis, utilisez le
          lien du dernier e-mail reçu.
        </p>
      </Shell>
    );
  }
  if (!quote) return <Shell><p className="text-sm text-slate-500">Chargement…</p></Shell>;

  return (
    <Shell>
      <p className="text-sm font-medium text-brand-600">{quote.companyName}</p>
      <h1 className="mt-1 text-xl font-semibold text-slate-900">Devis {quote.reference}</h1>
      {quote.clientName && <p className="mt-1 text-sm text-slate-500">Pour {quote.clientName}</p>}

      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-left text-slate-500">
            <th className="py-2 font-medium">Prestation</th>
            <th className="py-2 text-right font-medium">Qté</th>
            <th className="py-2 text-right font-medium">Total HT</th>
          </tr>
        </thead>
        <tbody>
          {quote.lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="py-2 text-slate-800">{l.label}</td>
              <td className="py-2 text-right tabular-nums text-slate-600">{l.quantity}</td>
              <td className="py-2 text-right tabular-nums text-slate-800">{formatCurrency(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex justify-between text-base font-semibold text-slate-900">
        <span>Total TTC</span>
        <span className="tabular-nums">{formatCurrency(quote.total)}</span>
      </div>
      {quote.validUntil && (
        <p className="mt-1 text-xs text-slate-500">Valable jusqu'au {formatDate(quote.validUntil)}</p>
      )}
      {quote.hasPdf && (
        <a
          href={`${BASE_URL}${base}/pdf`}
          target="_blank"
          rel="noreferrer"
          className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-brand-600 hover:text-brand-700"
        >
          <FileText className="size-4" /> Voir le devis complet (PDF)
        </a>
      )}

      <div className="mt-8 border-t border-slate-200 pt-6">
        {quote.state === 'accepted' && (
          <Result icon={<CheckCircle2 className="size-5 text-green-600" />}>
            Devis accepté{quote.decidedAt ? ` le ${formatDate(quote.decidedAt)}` : ''}. L'entreprise
            a été prévenue et reviendra vers vous.
          </Result>
        )}
        {quote.state === 'rejected' && (
          <Result icon={<XCircle className="size-5 text-slate-500" />}>
            Vous avez refusé ce devis. Merci pour votre réponse.
          </Result>
        )}
        {quote.state === 'expired' && (
          <Result icon={<XCircle className="size-5 text-slate-500" />}>
            La durée de validité de ce devis est dépassée. Contactez {quote.companyName} pour un
            devis à jour.
          </Result>
        )}
        {quote.state === 'pending' && !rejecting && (
          <>
            <Checkbox
              id="agree"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              label={`Bon pour accord : j'accepte le devis ${quote.reference} d'un montant de ${formatCurrency(quote.total)} TTC et ses conditions.`}
            />
            <div className="mt-4 flex flex-wrap gap-3">
              <Button disabled={!agreed} loading={busy} onClick={() => decide('accept')}>
                Accepter le devis
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
                Refuser
              </Button>
            </div>
          </>
        )}
        {quote.state === 'pending' && rejecting && (
          <>
            <label htmlFor="reason" className="text-sm font-medium text-slate-700">
              Motif du refus (facultatif)
            </label>
            <textarea
              id="reason"
              value={reason}
              maxLength={1000}
              rows={3}
              onChange={(e) => setReason(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 p-2 text-sm focus:border-brand-500 focus:ring-brand-500"
              placeholder="Prix, délai, autre prestataire…"
            />
            <div className="mt-3 flex flex-wrap gap-3">
              <Button variant="danger" loading={busy} onClick={() => decide('reject')}>
                Confirmer le refus
              </Button>
              <Button variant="ghost" disabled={busy} onClick={() => setRejecting(false)}>
                Retour
              </Button>
            </div>
          </>
        )}
        {error && <p className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-xl rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        {children}
      </div>
    </main>
  );
}

function Result({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 text-sm text-slate-700">
      {icon}
      <p>{children}</p>
    </div>
  );
}
