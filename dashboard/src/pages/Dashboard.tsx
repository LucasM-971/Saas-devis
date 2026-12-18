import { documentTotals, HeaderTotal } from '@/components/DocumentTotals';
import { ModalPresence } from '@/components/ui/ModalPresence';
import { useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { Link } from 'react-router-dom';
import { ReplyCount } from '@/components/ReplyCount';
import { QuoteFormModal } from '@/components/QuoteFormModal';
import {
  Mail,
  ArrowRight,
  ChevronRight,
  Search,
  Plus,
  FileText,
  Wallet,
  Target,
  Receipt,
} from '@/lib/icons';
import { PageHeader } from '@/components/PageHeader';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatCard } from '@/components/StatCard';
import { PipelinePanel, STATUS_DOT } from '@/components/PipelinePanel';
import { InvoiceForecast } from '@/components/InvoiceForecast';
import { STATUS_META } from '@/lib/quote-status';
import { quoteWorklist, worklistFilters, type WorklistFilter } from '@/lib/quote-worklist';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { DocumentStats } from '@/components/DocumentStats';
import { computeDashboardStats } from '@/lib/stats';
import { useApi } from '@/hooks/useApi';
import { computeQuoteTotals } from '@/lib/quote-math';
import { billingByQuote, summarize } from '@/lib/invoices';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';
import type { Invoice, Quote } from '@/types';

export default function Dashboard() {
  const { activeMembership } = useAuth();
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ kind: 'quotes' | 'invoices'; metric: number } | null>(
    null,
  );
  const quotesQuery = useApi<Quote[]>('/api/v1/quotes');
  const invoicesQuery = useApi<Invoice[]>('/api/v1/invoices');
  const quotes = quotesQuery.data ?? [];
  const stats = computeDashboardStats(quotes);
  const inProgress = quotes.reduce(
    (sum, q) =>
      ['en_attente', 'pret', 'envoye'].includes(q.status) ? sum + computeQuoteTotals(q).total : sum,
    0,
  );
  const [filter, setFilter] = useState<WorklistFilter>('Tous');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(5);
  const results = quoteWorklist(quotes, filter, search);
  const totals = documentTotals({ quotes: results });
  const recent = results.slice(0, limit);
  const following = filter === 'À suivre';
  const dateLabel = (q: Quote) =>
    following
      ? q.validUntil
        ? formatDate(q.validUntil)
        : 'Non précisée'
      : formatDate(q.createdAt);
  const billing = summarize(
    billingByQuote(quotesQuery.data ?? [], invoicesQuery.data ?? []),
    invoicesQuery.data ?? [],
  );

  if (quotesQuery.loading || invoicesQuery.loading) {
    return <LoadingState label="Chargement de votre activité…" />;
  }
  if (quotesQuery.error || invoicesQuery.error) {
    return (
      <ErrorState
        message={quotesQuery.error ?? invoicesQuery.error}
        onRetry={() => {
          quotesQuery.refetch();
          invoicesQuery.refetch();
        }}
      />
    );
  }

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        subtitle={new Date()
          .toLocaleDateString('fr-FR', { dateStyle: 'full' })
          .replace(/^./, (c) => c.toUpperCase())}
        action={
          <Link
            data-tour="new-quote"
            to="/dashboard/quotes?new=1"
            className="bg-brand-600 hover:bg-brand-700 flex min-h-10 items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white transition-colors"
          >
            <Plus className="size-4" aria-hidden /> Nouveau devis
          </Link>
        }
      />

      <OnboardingChecklist />

      <div data-tour="stats" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          featured
          icon={FileText}
          label="Devis en cours TTC"
          value={formatCurrency(inProgress)}
          onClick={() => setDetail({ kind: 'quotes', metric: 2 })}
        />
        <StatCard
          icon={Target}
          tone="green"
          label="Taux d’acceptation"
          value={formatPercent(stats.tauxCompletion)}
          onClick={() => setDetail({ kind: 'quotes', metric: 3 })}
        />
        <StatCard
          icon={Wallet}
          tone="amber"
          label="À encaisser"
          value={formatCurrency(billing.outstanding)}
          onClick={() => setDetail({ kind: 'invoices', metric: 2 })}
        />
        <StatCard
          icon={Receipt}
          tone="blue"
          label="Reste à facturer"
          value={formatCurrency(billing.toInvoice)}
          onClick={() => setDetail({ kind: 'invoices', metric: 3 })}
        />
      </div>

      <ModalPresence>
        {detail && (
          <DocumentStats
            kind={detail.kind}
            initialMetric={detail.metric}
            quotes={quotes}
            invoices={invoicesQuery.data ?? []}
            open
            onClose={() => setDetail(null)}
          />
        )}
      </ModalPresence>
      <InvoiceForecast
        invoices={invoicesQuery.data ?? []}
        quotes={quotesQuery.data ?? []}
        pending={stats.demandesEnAttente}
        ready={stats.pretAValider}
      />

      {/* Suivi des devis */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <Card data-tour="recent-quotes" className="min-w-0" padded={false}>
          <div className="flex flex-wrap items-center justify-between gap-y-1 border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4">
            <h2 className="text-base font-semibold text-slate-900">Suivi des devis</h2>
            {(activeMembership?.role === 'owner' || activeMembership?.role === 'admin') && (
              <Link
                to="/dashboard/settings?tab=relances"
                className="text-slate-900 hover:text-slate-900 ml-auto mr-3 flex min-h-9 items-center gap-1 text-sm font-medium"
              >
                <Mail className="hidden size-4 sm:block" aria-hidden />
                Relances
              </Link>
            )}
            <Link
              to="/dashboard/quotes"
              className="group text-slate-900 hover:text-slate-900 flex items-center gap-1 text-sm font-medium"
            >
              Voir tout
              <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-5">
            <div
              role="group"
              aria-label="Filtrer les devis"
              className="grid grid-cols-2 gap-1 rounded-lg bg-slate-100 p-1 max-sm:w-full sm:flex"
            >
              {worklistFilters.map((item) => (
                <button
                  type="button"
                  key={item}
                  aria-pressed={filter === item}
                  onClick={() => {
                    setFilter(item);
                    setLimit(5);
                  }}
                  className="hover:text-slate-900 aria-pressed:text-slate-900 min-h-9 flex-1 cursor-pointer rounded-md px-3 text-xs font-medium whitespace-nowrap text-slate-600 aria-pressed:bg-white aria-pressed:shadow-sm"
                >
                  {item}
                </button>
              ))}
            </div>
            <label className="focus-within:border-brand-500 flex min-h-10 min-w-0 flex-1 basis-48 items-center gap-2 rounded-lg border border-slate-200 px-3 sm:max-w-64">
              <Search className="size-4 shrink-0 text-slate-500" aria-hidden />
              <input
                type="search"
                aria-label="Rechercher un devis par client ou référence"
                placeholder="Client ou référence"
                className="w-full min-w-0 text-sm outline-none"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                  setLimit(5);
                }}
              />
            </label>
          </div>
          {following && (
            <p className="px-4 pb-3 text-xs text-slate-600 sm:px-5">
              Devis envoyés sans réponse, par fin de validité croissante.
            </p>
          )}
          <span role="status" className="sr-only">
            {results.length} devis
          </span>
          {!recent.length && (
            <p className="px-5 py-8 text-center text-sm text-slate-500">
              {quotes.length ? 'Aucun devis ne correspond à ces critères.' : 'Aucun devis'}
            </p>
          )}
          {recent.length > 0 && (
            <>
              <ul className="divide-y divide-slate-100 sm:hidden">
                <li className="flex items-center justify-between gap-2 bg-slate-50 px-4 py-2 text-xs font-medium text-slate-500">
                  <span>
                    {totals.count} devis · {totals.clients}
                  </span>
                  <span className="text-right">
                    Total TTC<HeaderTotal>{totals.amount}</HeaderTotal>
                  </span>
                </li>
                {recent.map((quote) => (
                  <li key={quote.id}>
                    <button
                      type="button"
                      onClick={() => setOpenId(quote.id)}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-slate-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-slate-900">
                          {quote.clientName}
                        </p>
                        <ReplyCount count={quote.emailReplyCount} />
                        <p className="text-xs text-slate-500">{quote.reference}</p>
                        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                          <span
                            className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[quote.status]}`}
                          />
                          <span className="truncate">
                            {STATUS_META[quote.status].label} · {following && 'Validité '}{' '}
                            {dateLabel(quote)}
                          </span>
                        </p>
                      </div>
                      <span className="shrink-0 text-sm font-medium text-slate-900 tabular-nums">
                        {formatCurrency(computeQuoteTotals(quote).total)}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-slate-300" />
                    </button>
                  </li>
                ))}
              </ul>
              <div className="hidden overflow-x-auto sm:block">
                <table className="w-full text-sm whitespace-nowrap">
                  <thead>
                    <tr className="bg-slate-50/60 text-left text-xs font-medium text-slate-500">
                      <th className="hidden px-4 py-2.5 font-medium 2xl:table-cell">
                        Référence<HeaderTotal>{totals.count} devis</HeaderTotal>
                      </th>
                      <th className="px-4 py-2.5 font-medium">
                        Client
                        <HeaderTotal>
                          <span className="2xl:hidden">{totals.count} devis · </span>
                          {totals.clients}
                        </HeaderTotal>
                      </th>
                      <th className="px-4 py-2.5 font-medium">
                        {following ? 'Fin de validité' : 'Création'}
                      </th>
                      <th className="px-4 py-2.5 font-medium">Statut</th>
                      <th className="px-4 py-2.5 text-right font-medium">
                        Montant TTC<HeaderTotal>{totals.amount}</HeaderTotal>
                      </th>
                      <th className="w-8 py-2.5 pr-4" />
                    </tr>
                  </thead>
                  <tbody>
                    {recent.map((quote) => (
                      <tr
                        key={quote.id}
                        onClick={() => setOpenId(quote.id)}
                        className="group cursor-pointer border-t border-slate-100 hover:bg-slate-50"
                      >
                        <td className="hidden px-4 py-3 font-mono text-xs text-slate-500 2xl:table-cell">
                          {quote.reference}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900">
                          <button
                            type="button"
                            className="group-hover:text-slate-900 block max-w-[13rem] cursor-pointer truncate text-left"
                            onClick={(event) => {
                              event.stopPropagation();
                              setOpenId(quote.id);
                            }}
                          >
                            {quote.clientName}
                          </button>
                          <ReplyCount count={quote.emailReplyCount} />
                          <span className="text-xs text-slate-500 2xl:hidden">
                            {quote.reference}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-slate-500">{dateLabel(quote)}</td>
                        <td className="px-4 py-3">
                          <Badge tone={STATUS_META[quote.status].tone}>
                            {STATUS_META[quote.status].label}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right text-base font-medium text-slate-900 tabular-nums">
                          {formatCurrency(computeQuoteTotals(quote).total)}
                        </td>
                        <td className="px-4 py-3">
                          <ChevronRight className="size-4 text-slate-300 transition-colors group-hover:text-slate-500" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {results.length > limit && (
                <button
                  type="button"
                  onClick={() => setLimit(limit + 10)}
                  className="w-full cursor-pointer border-t text-slate-900 hover:bg-slate-50 border-slate-100 p-3 text-sm font-medium"
                >
                  Voir plus de devis ({limit} sur {results.length})
                </button>
              )}
            </>
          )}
        </Card>
        <PipelinePanel quotes={quotesQuery.data ?? []} />
      </div>
      <QuoteFormModal
        showReplies={filter === 'Réponses'}
        open={openId !== null}
        quote={(quotesQuery.data ?? []).find((q) => q.id === openId) ?? null}
        onClose={() => setOpenId(null)}
        onSaved={() => {
          quotesQuery.refetch();
        }}
      />
    </>
  );
}
