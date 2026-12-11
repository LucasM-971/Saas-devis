import { useCallback, useMemo, useRef, useState } from 'react';
import { Download, Mail, Receipt } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { QuoteByIdModal } from '@/components/QuoteByIdModal';
import { EmptyState } from '@/components/EmptyState';
import { FilterPills } from '@/components/FilterPills';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatCard } from '@/components/StatCard';
import { Badge, type Tone } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { formatCurrency, formatDate } from '@/lib/format';
import { billingByQuote, isOverdue, summarize, type QuoteBilling } from '@/lib/invoices';
import type { Invoice, InvoiceKind, InvoiceStatus, Quote } from '@/types';

const STATUS_META: Record<InvoiceStatus, { label: string; tone: Tone }> = {
  emise: { label: 'À encaisser', tone: 'amber' },
  payee: { label: 'Payée', tone: 'green' },
  annulee: { label: 'Annulée', tone: 'slate' },
};

type Tab = 'devis' | 'factures';

export default function Invoices() {
  const { activeMembership } = useAuth();
  const quotesApi = useApi<Quote[]>('/api/v1/quotes');
  const invoicesApi = useApi<Invoice[]>('/api/v1/invoices');
  const quotes = useMemo(() => quotesApi.data ?? [], [quotesApi.data]);
  const invoices = useMemo(() => invoicesApi.data ?? [], [invoicesApi.data]);
  const [tab, setTab] = useState<Tab>('devis');
  const [billing, setBilling] = useState<QuoteBilling | null>(null);
  const [openQuoteId, setOpenQuoteId] = useState<string | null>(null);
  const [sending, setSending] = useState<Invoice | null>(null);
  const [archiving, setArchiving] = useState<Invoice | null>(null);
  const closeQuote = useCallback(() => setOpenQuoteId(null), []);

  const rows = useMemo(() => billingByQuote(quotes, invoices), [quotes, invoices]);
  const summary = useMemo(() => summarize(rows, invoices), [rows, invoices]);

  const refetch = () => {
    quotesApi.refetch();
    invoicesApi.refetch();
  };

  const setStatus = async (invoice: Invoice, status: InvoiceStatus) => {
    if (status === 'annulee' && !window.confirm(`Annuler la facture ${invoice.reference} ?`))
      return;
    try {
      await api.patch(`/api/v1/invoices/${invoice.id}/status`, { status });
      toast.success(status === 'payee' ? 'Paiement enregistré' : 'Facture annulée');
      invoicesApi.refetch();
    } catch (e) {
      toast.error(userMessage(e));
    }
  };

  const downloadPdf = async (invoice: Invoice) => {
    try {
      await api.download(`/api/v1/invoices/${invoice.id}/pdf`, `${invoice.reference}.pdf`);
    } catch (e) {
      toast.error(userMessage(e));
    }
  };

  if (quotesApi.loading || invoicesApi.loading)
    return <LoadingState label="Chargement de la facturation…" />;
  const error = quotesApi.error || invoicesApi.error;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  const signedRate = summary.signed > 0 ? summary.invoiced / summary.signed : 0;

  return (
    <>
      <PageHeader
        title="Factures"
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="CA signé (devis acceptés)" value={formatCurrency(summary.signed)} />
        <StatCard
          label="Facturé"
          value={formatCurrency(summary.invoiced)}
          hint={`${Math.round(signedRate * 100)} % du signé`}
        />
        <StatCard
          label="À encaisser"
          value={formatCurrency(summary.outstanding)}
          hint={
            summary.overdue > 0
              ? `dont ${formatCurrency(summary.overdue)} en retard`
              : 'Aucun retard'
          }
        />
        <StatCard label="Reste à facturer" value={formatCurrency(summary.toInvoice)} />
      </div>

      <Card className="mt-6" padded={false}>
        <div className="border-b border-slate-100 p-3 sm:p-4">
          <FilterPills
            label="Vue"
            value={tab}
            onChange={setTab}
            options={[
              { id: 'devis', label: 'Par devis', count: rows.length },
              { id: 'factures', label: 'Toutes les factures', count: invoices.length },
            ]}
          />
        </div>

        {tab === 'devis' ? (
          rows.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="Aucun devis accepté"
              description="Les devis marqués « Accepté » apparaissent ici pour être facturés."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                    <th className="px-3 py-2.5 font-medium sm:px-5">Devis</th>
                    <th className="px-3 py-2.5 text-right font-medium sm:px-5">Montant TTC</th>
                    <th className="hidden px-3 py-2.5 font-medium sm:px-5 md:table-cell">
                      Avancement
                    </th>
                    <th className="hidden px-3 py-2.5 text-right font-medium sm:px-5 lg:table-cell">
                      Encaissé
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium sm:px-5">Reste à facturer</th>
                    <th className="px-3 py-2.5 text-right font-medium sm:px-5">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const pctInvoiced = row.total > 0 ? Math.min(1, row.invoiced / row.total) : 0;
                    const pctPaid = row.total > 0 ? Math.min(1, row.paid / row.total) : 0;
                    return (
                      <tr
                        key={row.quote.id}
                        className="border-t border-slate-100 hover:bg-slate-50/60"
                      >
                        <td className="px-3 py-3 sm:px-5">
                          <button
                            type="button"
                            onClick={() => setOpenQuoteId(row.quote.id)}
                            className="font-medium text-slate-700 hover:underline"
                          >
                            {row.quote.reference}
                          </button>
                          <p className="text-xs text-slate-400">{row.quote.clientName || '—'}</p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums sm:px-5">
                          {formatCurrency(row.total)}
                        </td>
                        <td className="hidden px-3 py-3 sm:px-5 md:table-cell">
                          <div
                            className="relative h-2 w-40 overflow-hidden rounded-full bg-slate-100"
                            title={`Facturé ${Math.round(pctInvoiced * 100)} % · encaissé ${Math.round(pctPaid * 100)} %`}
                          >
                            <div
                              className="bg-brand-200 absolute inset-y-0 left-0"
                              style={{ width: `${pctInvoiced * 100}%` }}
                            />
                            <div
                              className="bg-brand-600 absolute inset-y-0 left-0"
                              style={{ width: `${pctPaid * 100}%` }}
                            />
                          </div>
                          <p className="mt-1 text-xs text-slate-400">
                            {Math.round(pctInvoiced * 100)} % facturé · {Math.round(pctPaid * 100)}{' '}
                            % encaissé
                          </p>
                        </td>
                        <td className="hidden px-3 py-3 text-right text-slate-500 tabular-nums sm:px-5 lg:table-cell">
                          {formatCurrency(row.paid)}
                        </td>
                        <td className="px-3 py-3 text-right font-medium tabular-nums sm:px-5">
                          {row.remaining > 0 ? (
                            formatCurrency(row.remaining)
                          ) : (
                            <Badge tone="green">Soldé</Badge>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right sm:px-5">
                          <Button
                            size="sm"
                            disabled={row.remaining <= 0}
                            onClick={() => setBilling(row)}
                          >
                            Facturer
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )
        ) : invoices.length === 0 ? (
          <EmptyState
            icon={Receipt}
            title="Aucune facture"
            description="Facturez un devis accepté depuis la vue « Par devis »."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="px-3 py-2.5 font-medium sm:px-5">Facture</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 md:table-cell">Devis</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 lg:table-cell">Émise le</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 lg:table-cell">Échéance</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-5">Montant TTC</th>
                  <th className="px-3 py-2.5 font-medium sm:px-5">Statut</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-5">Action</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((invoice) => (
                  <tr key={invoice.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                    <td className="px-3 py-3 sm:px-5">
                      <p className="font-medium text-slate-700">{invoice.reference}</p>
                      <p className="text-xs text-slate-400">
                        {invoice.kind === 'acompte' ? 'Acompte' : 'Solde'} · {invoice.clientName}
                      </p>
                      {invoice.sentAt && (
                        <p className="text-xs text-slate-400" title={invoice.sentTo ?? undefined}>
                          Envoyée le {formatDate(invoice.sentAt)}
                        </p>
                      )}
                      {!!invoice.reminderCount && invoice.lastReminderAt && (
                        <p className="text-xs text-amber-600">
                          {invoice.reminderCount} relance{invoice.reminderCount > 1 ? 's' : ''} ·
                          dernière le {formatDate(invoice.lastReminderAt)}
                        </p>
                      )}
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 md:table-cell">
                      {invoice.quoteId ? (
                        <button
                          type="button"
                          className="hover:underline"
                          onClick={() => setOpenQuoteId(invoice.quoteId!)}
                        >
                          {invoice.quoteReference}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 lg:table-cell">
                      {formatDate(invoice.issuedOn)}
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 lg:table-cell">
                      {invoice.dueOn ? formatDate(invoice.dueOn) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums sm:px-5">
                      {formatCurrency(invoice.amount)}
                    </td>
                    <td className="px-3 py-3 sm:px-5">
                      {isOverdue(invoice) ? (
                        <Badge tone="rose">En retard</Badge>
                      ) : (
                        <Badge tone={STATUS_META[invoice.status].tone}>
                          {STATUS_META[invoice.status].label}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right whitespace-nowrap sm:px-5">
                      <div className="inline-flex gap-2">
                        {invoice.documentArchived ? <Button
                          size="sm"
                          variant="secondary"
                          title="Télécharger le PDF"
                          aria-label={`Télécharger le PDF de ${invoice.reference}`}
                          onClick={() => downloadPdf(invoice)}
                        >
                          <Download className="size-4" />
                          PDF
                        </Button> : activeMembership?.role === 'owner' ? (
                          <Button size="sm" variant="secondary" onClick={() => setArchiving(invoice)}>
                            Archiver le PDF original
                          </Button>
                        ) : <span className="self-center text-xs text-slate-500">Original à archiver</span>}
                        {invoice.documentArchived && invoice.status !== 'annulee' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            aria-label={`Envoyer ${invoice.reference} par e-mail`}
                            onClick={() => setSending(invoice)}
                          >
                            <Mail className="size-4" />
                            {invoice.sentAt ? 'Renvoyer' : 'Envoyer'}
                          </Button>
                        )}
                        {invoice.status === 'emise' && (
                          <>
                            <Button size="sm" onClick={() => setStatus(invoice, 'payee')}>
                              Marquer payée
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setStatus(invoice, 'annulee')}
                            >
                              Annuler
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {billing && (
        <InvoiceFormModal
          row={billing}
          onClose={() => setBilling(null)}
          onCreated={() => {
            setBilling(null);
            setTab('factures');
            invoicesApi.refetch();
          }}
        />
      )}
      {sending && (
        <SendInvoiceModal
          invoice={sending}
          onClose={() => setSending(null)}
          onSent={() => {
            setSending(null);
            invoicesApi.refetch();
          }}
        />
      )}
      {archiving && (
        <ArchiveInvoiceModal
          invoice={archiving}
          onClose={() => setArchiving(null)}
          onArchived={() => {
            setArchiving(null);
            invoicesApi.refetch();
          }}
        />
      )}
      <QuoteByIdModal quoteId={openQuoteId} onClose={closeQuote} />
    </>
  );
}

function ArchiveInvoiceModal({
  invoice, onClose, onArchived,
}: { invoice: Invoice; onClose: () => void; onArchived: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <Modal open onClose={onClose} title={`Archiver ${invoice.reference}`}>
      <form className="flex flex-col gap-4" onSubmit={async (event) => {
        event.preventDefault();
        if (!file || !password) return;
        setError(null);
        setBusy(true);
        try {
          await api.upload(`/api/v1/invoices/archive/${invoice.id}`, file, 'file', { password });
          toast.success('PDF original archivé');
          onArchived();
        } catch (e) {
          setError(userMessage(e));
        } finally {
          setBusy(false);
        }
      }}>
        <p className="text-sm text-slate-600">
          Sélectionnez l’exemplaire émis à l’origine et vérifiez sa référence. Ce fichier sera repris
          à l’identique dans les téléchargements et les envois.
        </p>
        <Field label="Exemplaire original (PDF)" htmlFor="invoice-original" required>
          <Input id="invoice-original" type="file" accept="application/pdf,.pdf" required
            onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Mot de passe" htmlFor="invoice-archive-password" required>
          <Input id="invoice-archive-password" type="password" autoComplete="current-password"
            value={password} required onChange={(event) => setPassword(event.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <Button type="submit" disabled={!file || !password} loading={busy}>Archiver l’original</Button>
      </form>
    </Modal>
  );
}

function InvoiceFormModal({
  row,
  onClose,
  onCreated,
}: {
  row: QuoteBilling;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [kind, setKind] = useState<InvoiceKind>(row.invoiced > 0 ? 'solde' : 'acompte');
  const [amount, setAmount] = useState(
    String(row.invoiced > 0 ? row.remaining : Math.round(row.total * 30) / 100),
  );
  const [dueOn, setDueOn] = useState('');
  const [saving, setSaving] = useState(false);
  const setError = (msg: string) => { toast.error(msg); };

  const value = Number(amount.replace(',', '.'));
  const invalid = !(value > 0) || value > row.remaining + 0.001;

  const submit = async () => {
    setSaving(true);
    try {
      const created = await api.post<Invoice>('/api/v1/invoices', {
        quoteId: row.quote.id,
        kind,
        amount: value,
        dueOn: dueOn || null,
      });
      toast.success(`Facture ${created.reference} émise`);
      onCreated();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="md"
      onClose={onClose}
      title={`Facturer ${row.quote.reference}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={saving} disabled={invalid} onClick={submit}>
            Émettre la facture
          </Button>
        </div>
      }
    >
      <p className="text-sm text-slate-500">
        Devis {formatCurrency(row.total)} · déjà facturé {formatCurrency(row.invoiced)} · reste{' '}
        <span className="font-medium text-slate-700">{formatCurrency(row.remaining)}</span>
      </p>
      <div className="mt-4 grid gap-4">
        <Field label="Type" htmlFor="inv-kind">
          <Select
            id="inv-kind"
            value={kind}
            onChange={(e) => {
              const k = e.target.value as InvoiceKind;
              setKind(k);
              if (k === 'solde') setAmount(String(row.remaining));
            }}
          >
            <option value="acompte">Acompte</option>
            <option value="solde">Solde</option>
          </Select>
        </Field>
        <Field
          label="Montant TTC (€)"
          htmlFor="inv-amount"
          required
          error={invalid && amount ? `Entre 0 et ${formatCurrency(row.remaining)}` : undefined}
        >
          <Input
            id="inv-amount"
            inputMode="decimal"
            value={amount}
            invalid={invalid}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field
          label="Échéance de paiement"
          htmlFor="inv-due"
          hint="Facultatif — sert à repérer les retards."
        >
          <Input
            id="inv-due"
            type="date"
            value={dueOn}
            onChange={(e) => setDueOn(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

function SendInvoiceModal({
  invoice,
  onClose,
  onSent,
}: {
  invoice: Invoice;
  onClose: () => void;
  onSent: () => void;
}) {
  const [to, setTo] = useState(invoice.sentTo ?? invoice.clientEmail ?? '');
  const attempt = useRef<{ to: string; key: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const invalid = !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to.trim());

  const submit = async () => {
    setSaving(true);
    try {
      const email = to.trim();
      if (attempt.current?.to !== email) attempt.current = { to: email, key: crypto.randomUUID() };
      await api.post<Invoice>(`/api/v1/invoices/${invoice.id}/send`, { to: email }, {
        'Idempotency-Key': attempt.current.key,
      });
      toast.success(`Facture ${invoice.reference} envoyée à ${to.trim()}`);
      onSent();
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      size="md"
      onClose={onClose}
      title={`${invoice.sentAt ? 'Renvoyer' : 'Envoyer'} ${invoice.reference}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={saving} disabled={invalid} onClick={submit}>
            Envoyer
          </Button>
        </div>
      }
    >
      <p className="text-sm text-slate-500">
        La facture ({formatCurrency(invoice.amount)}) part en PDF joint. Le client peut vous
        répondre directement.
        {invoice.sentAt && <> Dernier envoi le {formatDate(invoice.sentAt)}.</>}
      </p>
      <div className="mt-4">
        <Field label="E-mail du client" htmlFor="inv-send-to" required>
          <Input
            id="inv-send-to"
            type="email"
            value={to}
            invalid={!!to && invalid}
            onChange={(e) => setTo(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}
