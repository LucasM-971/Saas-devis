import { OfferPicker } from '@/components/OfferPicker';
import { OFFER_LABELS } from '@/lib/quote-math';
import type { Offer } from '@/types';
// Page publique envoyée au client : consulter, accepter ou refuser son devis.
import { useEffect, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { CheckCircle2, FileText, XCircle } from '@/lib/icons';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { api, ApiError, userMessage } from '@/lib/api';
import { formatCurrency, formatDate } from '@/lib/format';

type CustomerInfo = {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  siteAddress: string | null;
};

const EMPTY: Record<keyof CustomerInfo, string> = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  address: '',
  siteAddress: '',
};

type PublicOffer = { total: number; subtotal: number; lines: PublicQuote['lines'] };
type PublicQuote = {
  selectedOffer?: Offer | null;
  offers?: { economy: PublicOffer; premium: PublicOffer } | null;
  reference: string;
  companyName: string;
  total: number;
  subtotal: number;
  vatRate: number;
  currency: string;
  validUntil: string | null;
  state: 'pending' | 'accepted' | 'rejected';
  decidedAt: string | null;
  hasPdf: boolean;
  lines: { label: string; quantity: number; unit: string; unitPrice: number; total: number }[];
};

export default function QuoteResponse() {
  const { token: legacyToken = '' } = useParams();
  const { hash } = useLocation();
  const token = hash.slice(1) || legacyToken;
  return <QuoteResponseForm key={token} token={token} />;
}

const base = '/api/v1/public/quotes';

type QuoteView = { emailCodeAvailable: boolean; details: PublicQuote | null };

function QuoteResponseForm({ token }: { token: string }) {
  const [quote, setQuote] = useState<PublicQuote | null>(null);
  const [notFound, setNotFound] = useState(!token);
  const [access, setAccess] = useState<QuoteView | null>(null);
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [choice, setChoice] = useState<Offer>('standard');
  const [agreed, setAgreed] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState(EMPTY);
  const set = (k: keyof CustomerInfo) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setInfo((prev) => ({ ...prev, [k]: e.target.value }));
  useEffect(() => {
    if (!token) return;
    let active = true;
    api
      .post<QuoteView>(`${base}/view`, { token })
      .then((result) => { if (active) setAccess(result); })
      .catch((e) => {
        if (!active) return;
        if (e instanceof ApiError && e.status === 404) setNotFound(true);
        else setError(userMessage(e));
      });
    return () => { active = false; };
  }, [token]);

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      if (e instanceof ApiError && e.status === 404) setNotFound(true);
      else setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const credentials = { token, code: code.trim() };
  const decide = (action: 'accept' | 'reject') => act(async () => {
    const body = action === 'accept'
      ? { agreed, ...(quote?.offers && { selectedOffer: choice }), customer: Object.fromEntries(Object.entries(info).map(([key, value]) => [key, value.trim() || null])) }
      : { reason: reason.trim() || null };
    setQuote(await api.post<PublicQuote>(`${base}/${action}`, { ...body, ...credentials }));
    setCode('');
  });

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
  if (!access) return <Shell><p className="text-sm text-slate-500">{error ?? 'Chargement…'}</p></Shell>;
  if (!quote) return (
    <Shell>
      <h1 className="text-xl font-semibold text-slate-900">Consulter votre devis</h1>
      <p className="mt-2 text-sm text-slate-600">
        {access.emailCodeAvailable
          ? 'Demandez un code à l’adresse e-mail associée au devis.'
          : 'Saisissez le code transmis séparément par l’entreprise.'}
      </p>
      {access.emailCodeAvailable && (
        <Button className="mt-4" variant="secondary" disabled={busy} onClick={() => act(async () => {
          await api.post(`${base}/code`, { token });
          setCodeSent(true);
        })}>
          {codeSent ? 'Envoyer un nouveau code' : 'Recevoir un code par e-mail'}
        </Button>
      )}
      {codeSent && <p role="status" className="mt-2 text-sm text-slate-600">Code envoyé. Il expire dans 15 minutes.</p>}
      <form className="mt-4 flex flex-col gap-3" onSubmit={(event) => {
        event.preventDefault();
        void act(async () => {
          const result = await api.post<QuoteView>(`${base}/view`, credentials);
          setQuote(result.details);
        });
      }}>
        <Field label="Code d’accès" htmlFor="quote-code">
          <Input id="quote-code" autoComplete="one-time-code" autoCapitalize="none" spellCheck={false}
            value={code} onChange={(event) => setCode(event.target.value)} maxLength={64} />
        </Field>
        <Button type="submit" disabled={!code.trim()} loading={busy}>Ouvrir le devis</Button>
      </form>
      {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
    </Shell>
  );

  const display = quote.state === 'pending' && quote.offers && choice !== 'standard' ? quote.offers[choice] : quote;
  return (
    <Shell>
      <p className="text-sm font-medium text-slate-900">{quote.companyName}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Devis {quote.reference}</h1>

      {quote.selectedOffer && <p>Formule retenue · {OFFER_LABELS[quote.selectedOffer]}</p>}
      {quote.offers && quote.state === 'pending' && (
        <section className="mt-5">
          <h2 className="text-sm font-semibold">Choisissez votre formule</h2>
          <OfferPicker value={choice} disabled={busy || rejecting}
            onChange={next => { if (next !== choice) setAgreed(false); setChoice(next); }}
            prices={{ economy: quote.offers.economy.total, standard: quote.total, premium: quote.offers.premium.total }} />
        </section>
      )}
      <table className="mt-6 w-full overflow-hidden rounded-xl text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-600">
            <th className="px-3 py-3 font-medium">Prestation</th>
            <th className="px-2 py-3 text-right font-medium whitespace-nowrap">Qté</th>
            <th className="px-2 py-3 text-right font-medium whitespace-nowrap">Total HT</th>
          </tr>
        </thead>
        <tbody>
          {display.lines.map((l, i) => (
            <tr key={i} className="border-b border-slate-100">
              <td className="px-3 py-3 text-slate-800">{l.label}</td>
              <td className="px-2 py-3 text-right whitespace-nowrap tabular-nums text-slate-600">{l.quantity}</td>
              <td className="px-2 py-3 text-right whitespace-nowrap tabular-nums text-slate-800">{formatCurrency(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 rounded-xl bg-brand-50 px-3 py-3 font-semibold text-slate-900">
        <span>Total TTC</span>
        <span className="text-xl tracking-tight tabular-nums">{formatCurrency(display.total)}</span>
      </div>
      {quote.validUntil && (
        <p className="mt-2 text-xs text-slate-600">Valable jusqu'au {formatDate(quote.validUntil)}</p>
      )}
      {quote.hasPdf && quote.state === 'pending' && (
        <Button className="mt-4" variant="secondary" disabled={busy}
          onClick={() => act(() => api.download(`${base}/pdf`, `devis-${quote.reference}.pdf`, credentials))}>
          <FileText className="size-4" /> Télécharger le devis complet
        </Button>
      )}
      {access.emailCodeAvailable && quote.state === 'pending' && (
        <Button className="mt-4 sm:ml-2" variant="ghost" disabled={busy} onClick={() => {
          setQuote(null);
          setAgreed(false);
          setChoice('standard');
          setCode('');
          setCodeSent(false);
          setRejecting(false);
          setError(null);
        }}>
          Saisir un nouveau code
        </Button>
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
        {quote.state === 'pending' && !rejecting && (
          <>
            <h2 className="text-sm font-semibold text-slate-900">Vos coordonnées</h2>
            <p className="mt-1 text-xs text-slate-500">
              Complétez ou corrigez les informations nécessaires à l’attestation.
            </p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="Prénom" htmlFor="c-firstName">
                <Input id="c-firstName" value={info.firstName} onChange={set('firstName')} autoComplete="given-name" maxLength={100} />
              </Field>
              <Field label="Nom" htmlFor="c-lastName">
                <Input id="c-lastName" value={info.lastName} onChange={set('lastName')} autoComplete="family-name" maxLength={100} />
              </Field>
              {!access.emailCodeAvailable && <Field label="E-mail de confirmation" htmlFor="c-email">
                <Input id="c-email" type="email" value={info.email} onChange={set('email')} autoComplete="email" maxLength={255} />
              </Field>}
              <Field label="Téléphone" htmlFor="c-phone">
                <Input id="c-phone" type="tel" value={info.phone} onChange={set('phone')} autoComplete="tel" maxLength={30} />
              </Field>
              <div className="sm:col-span-2">
                <Field label="Adresse" htmlFor="c-address">
                  <Input id="c-address" value={info.address} onChange={set('address')} autoComplete="street-address" maxLength={255} placeholder="N°, rue, code postal, ville" />
                </Field>
              </div>
              <div className="sm:col-span-2">
                <Field label="Adresse du chantier (si différente)" htmlFor="c-siteAddress">
                  <Input id="c-siteAddress" value={info.siteAddress} onChange={set('siteAddress')} maxLength={255} />
                </Field>
              </div>
            </div>
            <div className="mt-5" />
            <Checkbox
              id="agree"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              label={`Bon pour accord : j'accepte ${quote.offers ? 'la formule ' + OFFER_LABELS[choice] + ' du' : 'le'} devis ${quote.reference} d'un montant de ${formatCurrency(display.total)} TTC et ses conditions.`}
            />
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button disabled={!agreed} loading={busy} onClick={() => decide('accept')}>
                Valider et accepter
              </Button>
              <Button variant="secondary" disabled={busy} onClick={() => setRejecting(true)}>
                {quote.offers ? 'Refuser les trois formules' : 'Refuser'}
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
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-3 py-5 sm:py-10">
      <div className="w-full min-w-0 max-w-2xl rounded-3xl border border-slate-200 bg-white p-5 shadow-card [overflow-wrap:anywhere] sm:p-8">
        {children}
      </div>
    </main>
  );
}

function Result({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-xl bg-slate-50 p-4 text-sm leading-relaxed text-slate-700">
      {icon}
      <p>{children}</p>
    </div>
  );
}
