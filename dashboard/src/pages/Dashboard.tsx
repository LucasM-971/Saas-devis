import { useState } from 'react';
import { Link } from 'react-router-dom';
import { QuoteFormModal } from '@/components/QuoteFormModal';
import { ArrowRight, ChevronRight, Plus, FileText, Wallet, Target, Receipt } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { OnboardingChecklist } from '@/components/OnboardingChecklist';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatCard } from '@/components/StatCard';
import { PipelinePanel, STATUS_DOT } from '@/components/PipelinePanel';
import { InvoiceForecast } from '@/components/InvoiceForecast';
import { STATUS_META } from '@/lib/quote-status';
import { Card } from '@/components/ui/Card';
import { DocumentStats } from '@/components/DocumentStats';
import { computeDashboardStats } from '@/lib/stats';
import { useApi } from '@/hooks/useApi';
import { computeQuoteTotals } from '@/lib/quote-math';
import { billingByQuote, summarize } from '@/lib/invoices';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';
import type { Invoice, Quote } from '@/types';

export default function Dashboard() {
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
  const recent = (quotesQuery.data ?? []).slice(0, 5);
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
        subtitle="Vue d’ensemble de votre activité"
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
      <InvoiceForecast
        invoices={invoicesQuery.data ?? []}
        quotes={quotesQuery.data ?? []}
        pending={stats.demandesEnAttente}
        ready={stats.pretAValider}
      />

      {/* Derniers devis */}
      <div className="mt-4 grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
        <Card data-tour="recent-quotes" className="min-w-0" padded={false}>
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5 sm:px-5 sm:py-4">
            <h2 className="text-base font-semibold text-slate-900">Derniers devis</h2>
            <Link
              to="/dashboard/quotes"
              className="group text-brand-600 hover:text-brand-700 flex items-center gap-1 text-sm font-medium"
            >
              Voir tout
              <ArrowRight className="size-4" />
            </Link>
          </div>
          {recent.length === 0 && (
            <p className="px-5 py-8 text-center text-sm text-slate-400">Aucun devis</p>
          )}
          <ul className="divide-y divide-slate-100 sm:hidden">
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
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">
                      <span
                        className={`size-1.5 shrink-0 rounded-full ${STATUS_DOT[quote.status]}`}
                      />
                      <span className="truncate">
                        {STATUS_META[quote.status].label} · {formatDate(quote.createdAt)}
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
                  <th className="hidden px-4 py-2.5 font-medium 2xl:table-cell">Référence</th>
                  <th className="px-4 py-2.5 font-medium">Client</th>
                  <th className="hidden px-4 py-2.5 font-medium lg:table-cell">Date</th>
                  <th className="px-4 py-2.5 font-medium">Statut</th>
                  <th className="px-4 py-2.5 text-right font-medium">Montant TTC</th>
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
                        className="group-hover:text-brand-600 block max-w-[13rem] cursor-pointer truncate text-left"
                        onClick={(event) => {
                          event.stopPropagation();
                          setOpenId(quote.id);
                        }}
                      >
                        {quote.clientName}
                      </button>
                    </td>
                    <td className="hidden px-4 py-3 text-slate-500 lg:table-cell">
                      {formatDate(quote.createdAt)}
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2 whitespace-nowrap text-slate-600">
                        <span className={`size-2 rounded-full ${STATUS_DOT[quote.status]}`} />
                        {STATUS_META[quote.status].label}
                      </span>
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
        </Card>
        <PipelinePanel quotes={quotesQuery.data ?? []} />
      </div>
      <QuoteFormModal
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
