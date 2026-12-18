import { documentTotals, HeaderTotal } from '@/components/DocumentTotals';
import { ModalPresence } from '@/components/ui/ModalPresence';
import { Link } from 'react-router-dom';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ChevronDown, Plus, ArrowRight, Clock, FilePenLine, Wallet, Download, FileSpreadsheet, Link2, Mail, MessageSquare, Receipt, Repeat } from '@/lib/icons';
import { PageHeader } from '@/components/PageHeader';
import { QuoteByIdModal } from '@/components/QuoteByIdModal';
import { RecurringInvoices } from '@/components/RecurringInvoices';
import type { ConnectStatus } from '@/components/StripeConnectSettings';
import { EmptyState } from '@/components/EmptyState';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatsChart } from '@/components/StatsChart';
import { StatCard } from '@/components/StatCard';
import { DocumentStats } from '@/components/DocumentStats';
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
import {
  aging,
  amountDue,
  averagePaymentDelay,
  billingByQuote,
  monthlyCollections,
  METHOD_LABEL,
  isOverdue,
  netAmount,
  paidAmount,
  summarize,
  type QuoteBilling,
} from '@/lib/invoices';
import type { Invoice, InvoiceKind, InvoiceStatus, InvoicePaymentMethod, Quote } from '@/types';

const STATUS_META: Record<InvoiceStatus, { label: string; tone: Tone }> = {
  emise: { label: 'À encaisser', tone: 'amber' },
  payee: { label: 'Payée', tone: 'green' },
  annulee: { label: 'Annulée', tone: 'slate' },
};

const KIND_LABEL: Record<InvoiceKind, string> = {
  acompte: 'Acompte',
  solde: 'Solde',
  avoir: 'Avoir',
};

type FollowRow = QuoteBilling & { standalone?: boolean };

// Factures sans devis (récurrentes, saisies à part) : une ligne chacune, avec ses avoirs.
function standaloneRows(invoices: Invoice[]): FollowRow[] {
  const orphans = invoices.filter((i) => !i.quoteId);
  return orphans
    .filter((i) => i.kind !== 'avoir')
    .map((inv) => {
      const own = [inv, ...orphans.filter((o) => o.kind === 'avoir' && o.creditedInvoiceReference === inv.reference)];
      const total = netAmount(inv);
      return {
        standalone: true,
        quote: {
          id: `inv-${inv.id}`,
          reference: inv.reference,
          clientName: inv.clientName,
          clientEmail: inv.clientEmail ?? undefined,
          status: 'accepte',
          lines: [],
          vatRate: 0,
          createdAt: inv.issuedOn,
        } as Quote,
        total,
        invoiced: total,
        paid: paidAmount(inv),
        remaining: 0,
        invoices: own,
      };
    });
}

export default function Invoices() {
  const { activeMembership } = useAuth();
  const quotesApi = useApi<Quote[]>('/api/v1/quotes');
  const invoicesApi = useApi<Invoice[]>('/api/v1/invoices');
  const connectApi = useApi<ConnectStatus>('/api/v1/billing/connect');
  const cardPayment = !!connectApi.data?.ready;
  const quotes = useMemo(() => quotesApi.data ?? [], [quotesApi.data]);
  const invoices = useMemo(() => invoicesApi.data ?? [], [invoicesApi.data]);
  const [statsMetric, setStatsMetric] = useState<number | null>(null);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [billing, setBilling] = useState<QuoteBilling | null>(null);
  const [openQuoteId, setOpenQuoteId] = useState<string | null>(null);
  const [sending, setSending] = useState<Invoice | null>(null);
  const [archiving, setArchiving] = useState<Invoice | null>(null);
  const [crediting, setCrediting] = useState<Invoice | null>(null);
  const [collecting, setCollecting] = useState<Invoice | null>(null);
  const [exporting, setExporting] = useState(false);
  const [followingId, setFollowingId] = useState<string | null>(null);
  const closeQuote = useCallback(() => setOpenQuoteId(null), []);

  const rows = useMemo(() => billingByQuote(quotes, invoices), [quotes, invoices]);
  const summary = useMemo(() => summarize(rows, invoices), [rows, invoices]);
  const allRows = useMemo<FollowRow[]>(() => [...rows, ...standaloneRows(invoices)], [rows, invoices]);
  const totals = documentTotals({ rows: allRows });

  const refetch = () => {
    quotesApi.refetch();
    invoicesApi.refetch();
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

  const remainingRate = summary.signed > 0 ? summary.toInvoice / summary.signed : 0;

  return (
    <>
      <PageHeader
        title="Factures"
        subtitle="Suivez les montants facturés, les règlements et les échéances."
        action={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setRecurringOpen(true)}>
              <Repeat className="size-4" />
              Récurrentes
            </Button>
            {(activeMembership?.role === 'owner' || activeMembership?.role === 'admin') && (
              <Button size="sm" variant="secondary" onClick={() => setExporting(true)}>
                <FileSpreadsheet className="size-4" />
                Export comptable
              </Button>
            )}
          </div>
        }
      />

      <div data-tour="invoice-stats" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={FilePenLine} label="CA signé" hint="Devis acceptés" value={formatCurrency(summary.signed)} onClick={() => setStatsMetric(0)} />
        <StatCard
          icon={Receipt}
          tone="green"
          label="Facturé"
          value={formatCurrency(summary.invoiced)}
          hint="Net des avoirs"
          onClick={() => setStatsMetric(1)}
        />
        <StatCard
          icon={Clock}
          tone="amber"
          label="À encaisser"
          value={formatCurrency(summary.outstanding)}
          onClick={() => setStatsMetric(2)}
          hint={
            summary.overdue > 0
              ? `dont ${formatCurrency(summary.overdue)} en retard`
              : 'Aucun retard'
          }
        />
        <StatCard
          icon={Wallet}
          tone="blue"
          label="Reste à facturer"
          hint={summary.signed > 0 ? `${Math.round(remainingRate * 100)} % du CA signé` : 'Aucun devis signé'}
          value={formatCurrency(summary.toInvoice)}
          onClick={() => setStatsMetric(3)}
        />
      </div>

      <ModalPresence>
        {statsMetric !== null && <DocumentStats key={statsMetric} kind="invoices" quotes={quotes} invoices={invoices} open onClose={() => setStatsMetric(null)} initialMetric={statsMetric} />}
      </ModalPresence>

      <Treasury invoices={invoices} onMore={() => setStatsMetric(4)} />

      <Card data-tour="invoices-list" className="mt-6" padded={false}>
        {allRows.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="Rien à facturer pour l'instant"
              description="Vous pourrez facturer vos devis dès leur acceptation."
              action={<Link className="text-sm font-medium text-slate-900 hover:underline" to="/dashboard/quotes">Voir les devis</Link>}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm max-sm:block">
                <thead className="max-sm:block">
                  <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500 max-sm:grid max-sm:grid-cols-2 max-sm:[&>th:nth-child(n+3)]:hidden">
                    <th className="px-3 py-2.5 font-medium sm:px-5">
                      Devis / facture
                      <HeaderTotal>
                        {totals.count} {totals.count > 1 ? 'documents' : 'document'} ·{' '}
                        {totals.clients}
                      </HeaderTotal>
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium sm:px-5">
                      Montant TTC<HeaderTotal>{totals.amount}</HeaderTotal>
                    </th>
                    <th className="hidden px-3 py-2.5 font-medium sm:px-5 md:table-cell">
                      Avancement
                    </th>
                    <th className="hidden px-3 py-2.5 text-right font-medium sm:px-5 lg:table-cell">
                      Encaissé
                      <HeaderTotal>
                        {formatCurrency(allRows.reduce((sum, row) => sum + row.paid, 0))}
                      </HeaderTotal>
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium sm:px-5">
                      Reste à facturer
                      <HeaderTotal>
                        {formatCurrency(allRows.reduce((sum, row) => sum + row.remaining, 0))}
                      </HeaderTotal>
                    </th>
                    <th className="px-3 py-2.5 text-right font-medium sm:px-5">Action</th>
                  </tr>
                </thead>
                <tbody className="max-sm:block">
                  {allRows.map((row) => {
                    const pctInvoiced = row.total > 0 ? Math.min(1, row.invoiced / row.total) : 0;
                    const pctPaid = row.total > 0 ? Math.min(1, row.paid / row.total) : 0;
                    return (
                      <tr
                        key={row.quote.id}
                        onClick={() => setFollowingId(row.quote.id)}
                        title="Voir le suivi"
                        className="cursor-pointer border-t border-slate-100 hover:bg-slate-50/60 max-sm:grid max-sm:grid-cols-2 max-sm:items-center max-sm:p-3 max-sm:[&>td]:p-1"
                      >
                        <td className="px-3 py-3 sm:px-5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setFollowingId(row.quote.id);
                            }}
                            className="cursor-pointer text-left font-medium text-slate-900 hover:underline [overflow-wrap:anywhere]"
                          >
                            {row.quote.reference}
                          </button>
                          <p className="text-xs text-slate-600 [overflow-wrap:anywhere]">{row.quote.clientName || '—'}</p>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums sm:px-5">
                          <span className="block text-xs text-slate-500 sm:hidden">Total TTC</span>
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
                        <td className="px-3 py-3 font-medium tabular-nums sm:text-right sm:px-5">
                          <span className="block text-xs font-normal text-slate-500 sm:hidden">Reste à facturer</span>
                          {row.remaining > 0 ? (
                            formatCurrency(row.remaining)
                          ) : (
                            <Badge tone="green">Facturé</Badge>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right sm:px-5" onClick={(e) => e.stopPropagation()}>
                          {row.standalone || row.remaining<=0 ? (
                            <Button size="sm" variant="secondary" onClick={() => setFollowingId(row.quote.id)}>
                              Suivi
                            </Button>
                          ) : (
                            <Button
                              size="sm"
                              disabled={row.remaining <= 0}
                              onClick={() => setBilling(row)}
                            >
                              Facturer
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
        )}
      </Card>

      <ModalPresence>
        {followingId && (() => {
          const row = allRows.find((r) => r.quote.id === followingId);
          if (!row) return null;
          return (
            <FollowUpModal
              row={row}
              cardPayment={cardPayment}
              onClose={() => setFollowingId(null)}
              onOpenQuote={() => setOpenQuoteId(row.quote.id)}
              onBill={() => { setFollowingId(null); setBilling(row); }}
              onSend={(i) => setSending(i)}
              onCollect={(i) => setCollecting(i)}
              onDownload={downloadPdf}
              onArchive={activeMembership?.role === 'owner' ? (i) => setArchiving(i) : undefined}
              onCredit={(i) => setCrediting(i)}
            />
          );
        })()}
      </ModalPresence>
      <ModalPresence>
        {billing && (
          <InvoiceFormModal
            row={billing}
            onClose={() => setBilling(null)}
            onCreated={() => {
              setBilling(null);
              setFollowingId(billing.quote.id);
              invoicesApi.refetch();
            }}
          />
        )}
      </ModalPresence>
      <ModalPresence>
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
      </ModalPresence>
      <ModalPresence>
        {collecting && (
          <PaymentModal
            // L'objet suit la liste rechargée (ajout ou suppression d'un encaissement).
            invoice={invoices.find((i) => i.id === collecting.id) ?? collecting}
            onClose={() => setCollecting(null)}
            onChanged={() => invoicesApi.refetch()}
          />
        )}
      </ModalPresence>
      <ModalPresence>
        {crediting && (
          <CreditNoteModal
            invoice={crediting}
            onClose={() => setCrediting(null)}
            onCreated={() => {
              setCrediting(null);
              refetch();
            }}
          />
        )}
      </ModalPresence>
      <ModalPresence>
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
      </ModalPresence>
      <ModalPresence>
        {recurringOpen && (
          <Modal open size="xl" onClose={() => setRecurringOpen(false)} title="Factures récurrentes">
            <RecurringInvoices onIssued={() => invoicesApi.refetch()} />
          </Modal>
        )}
      </ModalPresence>
      <ModalPresence>
        {exporting && <ExportModal onClose={() => setExporting(false)} />}
      </ModalPresence>
      <QuoteByIdModal quoteId={openQuoteId} onClose={closeQuote} />
    </>
  );
}

async function copyPaymentLink(invoice: Invoice) {
  let url: string;
  try {
    const link = await api.post<{ url: string }>(`/api/v1/invoices/${invoice.id}/payment-link`, {});
    url = link.url;
  } catch (error) {
    toast.error(userMessage(error));
    return;
  }
  try {
    await navigator.clipboard.writeText(url);
    toast.success('Lien copié pour 7 jours. Le précédent est invalidé.');
  } catch {
    window.prompt('Lien de paiement par carte', url);
  }
}

function daysLate(invoice: Invoice): number {
  if (!isOverdue(invoice) || !invoice.dueOn) return 0;
  const ms = Date.now() - new Date(`${invoice.dueOn}T00:00:00`).getTime();
  return Math.max(0, Math.floor(ms / 86_400_000));
}

// Suivi d'un devis accepté : factures, retards, encaissements, relances et actions rapides.
function FollowUpModal({
  row,
  cardPayment,
  onClose,
  onOpenQuote,
  onBill,
  onSend,
  onCollect,
  onDownload,
  onArchive,
  onCredit,
}: {
  row: FollowRow;
  onArchive?: (invoice: Invoice) => void;
  onCredit: (invoice: Invoice) => void;
  cardPayment: boolean;
  onClose: () => void;
  onOpenQuote: () => void;
  onBill: () => void;
  onSend: (invoice: Invoice) => void;
  onCollect: (invoice: Invoice) => void;
  onDownload: (invoice: Invoice) => void;
}) {
  const { quote } = row;
  const billable = row.invoices.filter((i) => i.kind !== 'avoir');
  const open = billable.filter((i) => i.status === 'emise');
  const due = open.reduce((s, i) => s + amountDue(i), 0);
  const late = open.filter((i) => isOverdue(i));
  const lateDue = late.reduce((s, i) => s + amountDue(i), 0);
  const maxLate = Math.max(0, ...late.map(daysLate));
  const penalties = late.reduce((s, i) => s + (i.latePenalty?.interest ?? 0), 0);
  const email = quote.clientEmail || row.invoices.find((i) => i.clientEmail)?.clientEmail || '';

  const paidDeposit =
    !row.standalone &&
    row.remaining > 0 &&
    due === 0 &&
    row.invoices.length === 1 &&
    billable[0]?.kind === 'acompte' &&
    billable[0].status === 'payee' &&
    row.paid === row.invoiced &&
    row.paid > 0;
  const subjectDocument = `${row.standalone ? 'facture' : 'devis'} ${quote.reference}`;
  const mailto = () => {
    const lines = late.length
      ? [
          `Bonjour,`,
          ``,
          `Sauf erreur de notre part, ${late.length > 1 ? 'les factures suivantes restent' : 'la facture suivante reste'} impayée${late.length > 1 ? 's' : ''} :`,
          ...late.map((i) => `- ${i.reference} : ${formatCurrency(amountDue(i))} (échéance ${formatDate(i.dueOn!)})`),
          ``,
          `Merci de procéder au règlement dans les meilleurs délais.`,
          ``,
          `Cordialement,`,
        ]
      : [
          `Bonjour,`,
          ``,
          `Je reviens vers vous au sujet ${row.standalone ? 'de la' : 'du'} ${subjectDocument}.`,
          ``,
          `Cordialement,`,
        ];
    const subject = late.length ? `Relance de paiement – ${quote.reference}` : `Suivi de votre ${subjectDocument}`;
    return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(lines.join('\n'))}`;
  };

  const progress = row.total > 0 ? Math.max(0, Math.min(100, (row.invoiced / row.total) * 100)) : 0;
  const percent =
    progress > 99 && progress < 100 ? '> 99' : progress > 0 && progress < 1 ? '< 1' : Math.round(progress);

  return (
    <Modal
      open
      size="lg"
      onClose={onClose}
      title={
        <>
          Suivi de facturation
          <span className="hidden sm:inline"> · </span>
          <span className="[overflow-wrap:anywhere] max-sm:block max-sm:text-sm max-sm:font-medium max-sm:tracking-normal max-sm:text-slate-600">
            {quote.reference}
          </span>
        </>
      }
    >
      <div className="space-y-5 [overflow-wrap:anywhere] tabular-nums">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="font-medium text-slate-900">{quote.clientName || '—'}</p>
            {email && <p className="text-sm text-slate-600">{email}</p>}
            {quote.siteAddress && <p className="text-xs text-slate-600">{quote.siteAddress}</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            {email && (
              <a
                href={mailto()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <MessageSquare className="size-4" />
                {late.length ? 'Préparer une relance' : 'Écrire au client'}
              </a>
            )}
            {!row.standalone && (
              <Button size="sm" variant="secondary" onClick={onOpenQuote}>
                Voir le devis
              </Button>
            )}
          </div>
        </div>

        <section className="rounded-xl border border-slate-200 text-sm">
          {!row.standalone && (
            <div className="bg-brand-50 rounded-t-xl p-4">
              <dl className="text-slate-900 space-y-2">
                <div className="flex flex-wrap justify-between gap-x-3">
                  <dt>Total du devis TTC</dt>
                  <dd className="font-semibold">{formatCurrency(row.total)}</dd>
                </div>
                <div className="text-slate-900 flex flex-wrap justify-between gap-x-3">
                  <dt>Déjà facturé ({percent} %)</dt>
                  <dd>− {formatCurrency(row.invoiced)}</dd>
                </div>
                <div className="border-brand-200 flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-2 font-semibold">
                  <dt>Reste à facturer</dt>
                  <dd className="text-xl tracking-tight min-[380px]:text-2xl">{formatCurrency(row.remaining)}</dd>
                </div>
              </dl>
              <div className="bg-brand-200 mt-3 h-2 overflow-hidden rounded-full">
                <div className="bg-brand-600 h-full rounded-full" style={{ width: `${progress}%` }} />
              </div>
              {row.remaining > 0 && (
                <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
                  {paidDeposit && (
                    <p className="text-slate-900 min-w-0 flex-[1_1_18rem]">
                      L’acompte de {formatCurrency(row.paid)} est réglé. Aucun paiement n’est en attente. Le solde de{' '}
                      {formatCurrency(row.remaining)} reste à facturer.
                    </p>
                  )}
                  <Button size="sm" onClick={onBill}>
                    <Plus className="size-4" /> {row.invoiced > 0 ? 'Facturer le solde' : 'Créer une facture'}
                  </Button>
                </div>
              )}
            </div>
          )}
          {!paidDeposit && (
            <div className="p-4">
              <h3 className="mb-2 font-semibold text-slate-900">
                {row.standalone ? `Montant net TTC · ${formatCurrency(row.total)}` : 'Paiement des factures émises'}
              </h3>
              <dl className="flex flex-wrap gap-y-2">
                <div className="min-w-0 flex-auto pr-2 min-[480px]:flex-1">
                  <dt className="text-xs text-slate-600">Encaissé</dt>
                  <dd className="text-lg font-semibold text-emerald-700">{formatCurrency(row.paid)}</dd>
                </div>
                <div className="min-w-0 flex-auto border-slate-200 min-[380px]:border-l min-[380px]:pl-3 min-[480px]:flex-1 sm:pl-5">
                  <dt className="text-xs text-slate-600">Reste à encaisser</dt>
                  <dd className={`text-lg font-semibold ${due > 0 ? 'text-amber-700' : 'text-slate-900'}`}>
                    {formatCurrency(due)}
                  </dd>
                </div>
              </dl>
            </div>
          )}
        </section>

        {late.length > 0 && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
            {late.length} facture{late.length > 1 ? 's' : ''} en retard pour un total de {formatCurrency(lateDue)}{' '}
            (jusqu'à {maxLate} jour{maxLate > 1 ? 's' : ''}).
            {penalties > 0 && <> Pénalités de retard calculées : {formatCurrency(penalties)}.</>}
          </div>
        )}

        <div>
          <p className="mb-2 text-sm font-semibold text-slate-900">Factures et avoirs</p>
          {row.invoices.length === 0 ? (
            <p className="text-sm text-slate-600">Aucune facture émise pour ce devis.</p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
              {row.invoices.map((i) => {
                const d = daysLate(i);
                return (
                  <li key={i.id}>
                    <details className="group" open={row.invoices.length === 1}>
                      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg p-3 hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                        <div className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900">{i.reference}</p>
                            <p className="text-xs text-slate-600">
                              {KIND_LABEL[i.kind]} · {formatDate(i.issuedOn)}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 font-medium">
                            <span className="tabular-nums">
                              {i.kind === 'avoir' ? '−' : ''}
                              {formatCurrency(i.amount)}
                            </span>
                            {i.kind === 'avoir' ? (
                              <Badge tone="slate">Avoir</Badge>
                            ) : i.kind === 'acompte' && i.status === 'payee' ? (
                              <Badge tone="green">Acompte réglé</Badge>
                            ) : d > 0 ? (
                              <Badge tone="rose">En retard</Badge>
                            ) : (
                              <Badge tone={STATUS_META[i.status].tone}>{STATUS_META[i.status].label}</Badge>
                            )}
                          </div>
                        </div>
                        <ChevronDown className="size-4 shrink-0 text-slate-600 group-open:rotate-180" />
                      </summary>
                      <div className="space-y-1 px-3 pb-3">
                        {i.status === 'emise' && i.kind !== 'avoir' && (
                          <p className="font-medium text-amber-800">À encaisser · {formatCurrency(amountDue(i))}</p>
                        )}
                        <p className="text-xs text-slate-600">
                          {i.dueOn && i.status === 'emise' && <>Échéance {formatDate(i.dueOn)}</>}
                          {i.sentAt && <> Envoi le {formatDate(i.sentAt)}</>}
                        </p>
                        {d > 0 && (
                          <p className="text-xs text-rose-600">
                            {d} j de retard
                            {i.latePenalty && <> · pénalités {formatCurrency(i.latePenalty.interest)}</>}
                          </p>
                        )}
                        {!!i.reminderCount && i.lastReminderAt && (
                          <p className="text-xs text-amber-700">
                            {i.reminderCount} relance{i.reminderCount > 1 ? 's' : ''} · dernière le{' '}
                            {formatDate(i.lastReminderAt)}
                          </p>
                        )}
                        {!!i.payments?.length && (
                          <p className="text-xs text-slate-600">
                            {i.payments
                              .map(
                                (p) =>
                                  `${formatCurrency(p.amount)} le ${formatDate(p.paidOn)} (${METHOD_LABEL[p.method]})`,
                              )
                              .join(' · ')}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 pt-2">
                          {cardPayment && i.status === 'emise' && i.kind !== 'avoir' && amountDue(i) > 0 && (
                            <Button size="sm" variant="secondary" onClick={() => copyPaymentLink(i)}>
                              <Link2 className="size-4" /> Copier le lien de paiement
                            </Button>
                          )}
                          {i.documentArchived && (
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`PDF ${i.reference}`}
                              onClick={() => onDownload(i)}
                            >
                              <Download className="size-4" /> PDF
                            </Button>
                          )}
                          {i.documentArchived && i.status !== 'annulee' && (
                            <Button size="sm" variant="secondary" onClick={() => onSend(i)}>
                              <Mail className="size-4" />
                              {i.sentAt ? 'Renvoyer' : 'Envoyer'}
                            </Button>
                          )}
                          {!i.documentArchived && onArchive && (
                            <Button size="sm" variant="secondary" onClick={() => onArchive(i)}>
                              Archiver le PDF
                            </Button>
                          )}
                          {i.kind !== 'avoir' && (i.status === 'emise' || !!i.payments?.length) && (
                            <Button
                              size="sm"
                              variant={i.status === 'emise' ? 'primary' : 'secondary'}
                              onClick={() => onCollect(i)}
                            >
                              {i.status === 'emise' ? 'Encaisser' : 'Encaissements'}
                            </Button>
                          )}
                          {i.documentArchived && netAmount(i) > 0 && (
                            <Button
                              size="sm"
                              variant="ghost"
                              title="Annuler tout ou partie par un avoir"
                              onClick={() => onCredit(i)}
                            >
                              Créer un avoir
                            </Button>
                          )}
                        </div>
                      </div>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}

// Trésorerie : balance âgée du reste dû, délai moyen de paiement, encaissements mensuels.
function Treasury({ invoices, onMore }: { invoices: Invoice[]; onMore: () => void }) {
  const buckets = useMemo(() => aging(invoices), [invoices]);
  const delay = useMemo(() => averagePaymentDelay(invoices), [invoices]);
  const months = useMemo(() => monthlyCollections(invoices), [invoices]);
  const collected = months.reduce((sum, month) => sum + month.amount, 0);
  const rows: { label: string; value: number; tone: string }[] = [
    { label: 'Non échu', value: buckets.notDue, tone: 'bg-slate-300' },
    { label: '1 à 30 j de retard', value: buckets.d0_30, tone: 'bg-amber-400' },
    { label: '31 à 60 j', value: buckets.d31_60, tone: 'bg-orange-500' },
    { label: 'Plus de 60 j', value: buckets.d60plus, tone: 'bg-rose-600' },
  ];
  const total = rows.reduce((s, r) => s + r.value, 0);
  if (invoices.length === 0) return null;

  return (
    <Card className="mt-4 grid divide-y divide-slate-200 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:divide-x md:divide-y-0" padded={false}>
      <section data-tour="invoice-age" className="min-w-0 p-4 sm:p-5">
        <h2 className="text-sm font-semibold text-slate-900">Reste à encaisser par ancienneté</h2>
        <p className="mt-1 text-xs text-slate-500">
          Délai moyen de paiement · {delay == null ? '—' : `${delay} jour${delay > 1 ? 's' : ''}`}
        </p>
        <div className="my-4 flex h-2 overflow-hidden rounded-full bg-slate-100">
          {total > 0 && rows.map((r) => (
            <div key={r.label} className={r.tone} style={{ width: `${(r.value / total) * 100}%` }} />
          ))}
        </div>
        <dl className="space-y-2.5 text-sm">
          {rows.map((r) => (
            <div key={r.label} className="flex flex-wrap items-center justify-between gap-x-2">
              <dt className="flex items-center gap-2 text-slate-600">
                <span className={`size-2 rounded-full ${r.tone}`} />
                {r.label}
              </dt>
              <dd className="font-medium tabular-nums text-slate-900">{formatCurrency(r.value)}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section data-tour="invoice-history" className="min-w-0 p-4 sm:p-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Encaissements sur 12 mois</h2>
            <p className="mt-1 text-xs tabular-nums text-slate-600">{formatCurrency(collected)} encaissés</p>
          </div>
          <button
            type="button"
            onClick={onMore}
            aria-haspopup="dialog"
            className="group inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 text-sm font-medium text-slate-900 hover:bg-brand-50 active:bg-brand-100"
          >
            Voir plus
            <ArrowRight aria-hidden className="size-4 motion-safe:transition-transform motion-safe:group-hover:translate-x-0.5" />
          </button>
        </div>
        <StatsChart
          compact
          chart="barres"
          unit="currency"
          label="Encaissements"
          segments={[]}
          buckets={months.map(m => [m.month, m.amount])}
        />
      </section>
    </Card>
  );
}

function ExportModal({ onClose }: { onClose: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [start, setStart] = useState(`${today.slice(0, 4)}-01-01`);
  const [end, setEnd] = useState(today);
  const [busy, setBusy] = useState<'csv' | 'fec' | null>(null);

  const run = async (format: 'csv' | 'fec') => {
    setBusy(format);
    try {
      const name = format === 'csv' ? `factures-${start}-${end}.csv` : `FEC-ventes-${end}.txt`;
      await api.download(`/api/v1/invoices/export?format=${format}&start=${start}&end=${end}`, name);
      onClose();
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal open onClose={onClose} title="Export comptable">
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <Field label="Du">
            <Input type="date" value={start} max={end} onChange={(e) => setStart(e.target.value)} />
          </Field>
          <Field label="Au">
            <Input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">
          CSV : une ligne par facture et avoir (HT, TVA, TTC, encaissé), à ouvrir dans un tableur.
          FEC : journal des ventes et des encaissements au format des écritures comptables, à
          transmettre à votre expert-comptable.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" disabled={!!busy || !start || !end} onClick={() => run('csv')}>
            {busy === 'csv' ? 'Export…' : 'Télécharger le CSV'}
          </Button>
          <Button disabled={!!busy || !start || !end} onClick={() => run('fec')}>
            {busy === 'fec' ? 'Export…' : 'Télécharger le FEC'}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ArchiveInvoiceModal({
  invoice, onClose, onArchived,
}: { invoice: Invoice; onClose: () => void; onArchived: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <Modal open onClose={onClose} title={`Archiver ${invoice.reference}`}>
      <form className="flex flex-col gap-4" onSubmit={async (event) => {
        event.preventDefault();
        if (!file || !password) return;
        setBusy(true);
        try {
          await api.upload(`/api/v1/invoices/archive/${invoice.id}`, file, 'file', { password });
          toast.success('PDF original archivé');
          onArchived();
        } catch (e) {
          toast.error(userMessage(e));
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
  const localToday = () => new Date().toLocaleDateString('sv-SE');
  const today = localToday();
  const dueError = 'L’échéance ne peut pas être antérieure à aujourd’hui.';
  const pastDue = !!dueOn && dueOn < today;
  const [saving, setSaving] = useState(false);
  const setError = (msg: string) => { toast.error(msg); };

  const value = Number(amount.replace(',', '.'));
  const invalid = !(value > 0) || value > row.remaining + 0.001;

  const submit = async () => {
    if (invalid || saving) return;
    if (dueOn && dueOn < localToday()) return setError(dueError);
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
          <Button loading={saving} disabled={invalid || pastDue} onClick={submit}>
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
          error={pastDue ? dueError : undefined}
          hint="Facultatif — sert à repérer les retards."
        >
          <Input
            id="inv-due"
            type="date"
            min={today}
            invalid={pastDue}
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
      toast.success(`${invoice.kind === 'avoir' ? 'Avoir' : 'Facture'} ${invoice.reference} envoyé${invoice.kind === 'avoir' ? '' : 'e'} à ${to.trim()}`);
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
        {invoice.kind === 'avoir' ? "L'avoir" : 'La facture'} ({formatCurrency(invoice.amount)}) part en PDF joint. Le client peut vous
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

// Avoir total (par défaut) ou partiel : seule façon d'annuler une facture émise.
function CreditNoteModal({
  invoice,
  onClose,
  onCreated,
}: {
  invoice: Invoice;
  onClose: () => void;
  onCreated: () => void;
}) {
  const max = netAmount(invoice);
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const value = Number(amount.replace(',', '.'));
  const invalidAmount = !(value > 0 && value <= max && Math.abs(Math.round(value * 100) - value * 100) < 1e-6);
  const invalid = invalidAmount || reason.trim().length < 3;
  const full = value === max && max === invoice.amount;

  const submit = async () => {
    setSaving(true);
    try {
      const note = await api.post<Invoice>(`/api/v1/invoices/${invoice.id}/credit-note`, {
        amount: value,
        reason: reason.trim(),
      });
      toast.success(`Avoir ${note.reference} émis`);
      onCreated();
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
      title={`Avoir sur ${invoice.reference}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button loading={saving} disabled={invalid} onClick={submit}>
            Émettre l'avoir
          </Button>
        </div>
      }
    >
      <p className="text-sm text-slate-500">
        Une facture émise ne se supprime pas : l'avoir la compense, avec son propre numéro et son
        PDF. {full ? 'Pour le montant total, la facture passe en « Annulée ».' : ''}
      </p>
      <div className="mt-4 space-y-4">
        <Field label={`Montant TTC (max ${formatCurrency(max)})`} htmlFor="credit-amount" required>
          <Input
            id="credit-amount"
            inputMode="decimal"
            value={amount}
            invalid={!!amount && invalidAmount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </Field>
        <Field label="Motif" htmlFor="credit-reason" required>
          <Input
            id="credit-reason"
            value={reason}
            maxLength={500}
            placeholder="Erreur de montant, remise commerciale, travaux non réalisés…"
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </div>
    </Modal>
  );
}

// Encaissements d'une facture : historique, suppression d'une saisie erronée, et saisie
// d'un encaissement partiel ou du reste dû.
function PaymentModal({
  invoice,
  onClose,
  onChanged,
}: {
  invoice: Invoice;
  onClose: () => void;
  onChanged: () => void;
}) {
  const due = amountDue(invoice);
  const today = new Date().toISOString().slice(0, 10);
  const [amount, setAmount] = useState(String(due));
  const [paidOn, setPaidOn] = useState(today);
  const [method, setMethod] = useState<InvoicePaymentMethod>('virement');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const value = Number(amount.replace(',', '.'));
  const invalid =
    !(value > 0 && value <= due && Math.abs(Math.round(value * 100) - value * 100) < 1e-6) ||
    !paidOn || paidOn > today || paidOn < invoice.issuedOn;

  const submit = async () => {
    setSaving(true);
    try {
      const updated = await api.post<Invoice>(`/api/v1/invoices/${invoice.id}/payments`, {
        amount: value,
        paidOn,
        method,
        note: note.trim() || null,
      });
      toast.success(updated.status === 'payee' ? 'Facture soldée' : 'Encaissement enregistré');
      onChanged();
      if (updated.status === 'payee') onClose();
      else {
        setAmount(String(amountDue(updated)));
        setNote('');
      }
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (paymentId: string) => {
    if (!window.confirm('Supprimer cet encaissement ?')) return;
    try {
      await api.delete(`/api/v1/invoices/${invoice.id}/payments/${paymentId}`);
      toast.success('Encaissement supprimé');
      onChanged();
    } catch (e) {
      toast.error(userMessage(e));
    }
  };

  return (
    <Modal
      open
      size="md"
      onClose={onClose}
      title={`Encaissements · ${invoice.reference}`}
      footer={
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Fermer
          </Button>
          {due > 0 && (
            <Button loading={saving} disabled={invalid} onClick={submit}>
              Enregistrer
            </Button>
          )}
        </div>
      }
    >
      <p className="text-sm text-slate-500">
        Facture {formatCurrency(netAmount(invoice))} TTC · encaissé{' '}
        {formatCurrency(paidAmount(invoice))} · reste dû{' '}
        <strong className="text-slate-700">{formatCurrency(due)}</strong>
      </p>
      {!!invoice.payments?.length && (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
          {invoice.payments.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-slate-600">
                {formatDate(p.paidOn)} · {METHOD_LABEL[p.method]}
                {p.note && <span className="text-slate-400"> · {p.note}</span>}
              </span>
              <span className="flex items-center gap-2">
                <span className="tabular-nums">{formatCurrency(p.amount)}</span>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={`Supprimer l'encaissement du ${formatDate(p.paidOn)}`}
                  onClick={() => remove(p.id)}
                >
                  Supprimer
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {due > 0 && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Montant TTC" htmlFor="pay-amount" required>
            <Input
              id="pay-amount"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </Field>
          <Field label="Date" htmlFor="pay-date" required>
            <Input
              id="pay-date"
              type="date"
              value={paidOn}
              min={invoice.issuedOn}
              max={today}
              onChange={(e) => setPaidOn(e.target.value)}
            />
          </Field>
          <Field label="Moyen" htmlFor="pay-method">
            <Select
              id="pay-method"
              value={method}
              onChange={(e) => setMethod(e.target.value as InvoicePaymentMethod)}
            >
              {(Object.keys(METHOD_LABEL) as InvoicePaymentMethod[]).map((m) => (
                <option key={m} value={m}>
                  {METHOD_LABEL[m]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Référence (facultatif)" htmlFor="pay-note">
            <Input
              id="pay-note"
              value={note}
              maxLength={255}
              placeholder="N° de chèque, libellé du virement…"
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
        </div>
      )}
    </Modal>
  );
}
