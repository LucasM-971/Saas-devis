import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Clock,
  Euro,
  FileText,
  MessageSquareText,
  Plus,
  TrendingUp,
  Upload,
  X,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pagination, usePagination } from '@/components/Pagination';
import { QuoteFormModal } from '@/components/QuoteFormModal';
import { ConversationModal } from '@/components/chat/ConversationModal';
import { SearchInput } from '@/components/SearchInput';
import { EmptyState } from '@/components/EmptyState';
import { FilterPills } from '@/components/FilterPills';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatCard } from '@/components/StatCard';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useApi } from '@/hooks/useApi';
import { api } from '@/lib/api';
import { countByGroup, filterQuotes, type QuoteFilter } from '@/lib/quotes';
import { computeDashboardStats } from '@/lib/stats';
import { computeQuoteTotals } from '@/lib/quote-math';
import {
  GROUP_META,
  GROUP_ORDER,
  STATUS_ORDER,
  groupOf,
  type QuoteGroup,
} from '@/lib/quote-status';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';
import type { Quote, QuoteDraft, QuoteStatus } from '@/types';

// Formats acceptés à l'import (le serveur retombe sur du texte brut au besoin).
const IMPORT_ACCEPT =
  '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

export default function Quotes() {
  const { data, loading, error, refetch } = useApi<Quote[]>('/api/v1/quotes');
  const quotes = useMemo(() => data ?? [], [data]);
  const [filter, setFilter] = useState<QuoteFilter>('a_traiter');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<Quote | null>(null);
  const [creating, setCreating] = useState(false);
  const [importedDraft, setImportedDraft] = useState<QuoteDraft | null>(null);
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [params, setParams] = useSearchParams();

  // Liens profonds : ?new=1, ?status=, ?quote=
  useEffect(() => {
    if (params.get('new') === '1') {
      setCreating(true);
      setParams({}, { replace: true });
      return;
    }
    // ?status= accepte un groupe ou un statut précis (ouvert sur son groupe).
    const status = params.get('status');
    if (
      status &&
      (GROUP_ORDER.includes(status as QuoteGroup) || STATUS_ORDER.includes(status as QuoteStatus))
    ) {
      setFilter(
        GROUP_ORDER.includes(status as QuoteGroup)
          ? (status as QuoteGroup)
          : groupOf(status as QuoteStatus),
      );
      setParams({}, { replace: true });
      return;
    }
    const quoteId = params.get('quote');
    if (quoteId && quotes.some((q) => q.id === quoteId)) {
      setSelectedId(quoteId);
      setParams({}, { replace: true });
    }
  }, [params, setParams, quotes]);

  const counts = useMemo(() => countByGroup(quotes), [quotes]);
  const visible = useMemo(
    () =>
      [...filterQuotes(quotes, filter, search)].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    [quotes, filter, search],
  );
  const stats = useMemo(() => computeDashboardStats(visible), [visible]);
  const amount = useMemo(() => {
    if (filter === 'acceptes' || filter === 'perdus') {
      return Math.round(visible.reduce((sum, q) => sum + computeQuoteTotals(q).total, 0));
    }
    return stats.montantPotentiel;
  }, [filter, visible, stats]);
  const amountLabel =
    filter === 'acceptes' ? 'Montant accepté' : filter === 'perdus' ? 'Montant perdu' : 'Montant en cours';
  const amountHint =
    filter === 'acceptes' ? 'Devis acceptés (TTC)' : filter === 'perdus' ? 'Devis refusés ou expirés (TTC)' : 'Devis non clos (TTC)';
  const pager = usePagination(visible, 10, `${filter}|${search}`);
  const selected = quotes.find((q) => q.id === selectedId) ?? null;

  // Importe un fichier (PDF/DOCX/texte) → brouillon extrait → formulaire pré-rempli.
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // autorise le ré-import du même fichier
    if (!file) return;
    setImporting(true);
    setImportError(null);
    try {
      const draft = await api.upload<QuoteDraft>('/api/v1/quotes/import', file);
      setImportedDraft(draft);
    } catch (err) {
      setImportError((err as Error).message);
    } finally {
      setImporting(false);
    }
  };

  const closeModal = () => {
    setCreating(false);
    setSelectedId(null);
    setImportedDraft(null);
  };

  if (loading) return <LoadingState label="Chargement des devis…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <>
      <PageHeader
        title="Devis"
        subtitle="Suivez, validez et envoyez vos devis."
        action={
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <input
              ref={fileRef}
              type="file"
              accept={IMPORT_ACCEPT}
              className="hidden"
              onChange={onImportFile}
            />
            <Button
              size="sm"
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              loading={importing}
              title="Importer un devis existant (PDF, DOCX ou texte)"
            >
              <Upload className="size-4" />
              Importer
            </Button>
            <Button size="sm" className="col-span-2" onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              Nouveau devis
            </Button>
          </div>
        }
      />

      {importError && (
        <div
          role="alert"
          className="border-danger-line bg-danger-wash text-danger-deep mt-4 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm"
        >
          <span>Import impossible : {importError}</span>
          <button
            type="button"
            aria-label="Fermer"
            onClick={() => setImportError(null)}
            className="hover:text-danger shrink-0 text-rose-400"
          >
            <X className="size-4" />
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={FileText} tone="brand" label="Total devis" value={String(visible.length)} />
        <StatCard
          icon={Clock}
          tone="amber"
          label="En attente"
          value={String(stats.demandesEnAttente)}
        />
        <StatCard
          icon={Euro}
          tone="blue"
          label={amountLabel}
          value={formatCurrency(amount)}
          hint={amountHint}
        />
        <StatCard
          icon={TrendingUp}
          tone="green"
          label="Taux d'acceptation"
          value={formatPercent(stats.tauxCompletion)}
        />
      </div>

      <Card data-tour="quotes-list" className="mt-6" padded={false}>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Rechercher une référence ou un client…"
            className="sm:max-w-sm sm:flex-1"
          />
          <FilterPills
            label="Filtrer par statut"
            title="Statut"
            value={filter}
            onChange={setFilter}
            options={[
              { id: 'tous', label: 'Tous', count: quotes.length },
              ...GROUP_ORDER.map((group) => ({
                id: group,
                label: GROUP_META[group].label,
                count: counts[group],
              })),
            ]}
          />
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Aucun devis"
            description="Aucun devis ne correspond à votre recherche."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell sm:px-5">
                    Référence
                  </th>
                  <th className="px-3 py-2.5 font-medium sm:px-5">Client</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 xl:table-cell">Date</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell sm:px-5">Statut</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-5">Montant TTC</th>
                </tr>
              </thead>
              <tbody>
                {pager.pageItems.map((quote) => (
                  <tr
                    key={quote.id}
                    onClick={() => setSelectedId(quote.id)}
                    className="cursor-pointer border-t border-slate-100 hover:bg-slate-50/60"
                  >
                    <td className="hidden px-3 py-3 font-medium text-slate-700 sm:table-cell sm:px-5">
                      {quote.reference}
                    </td>
                    <td className="px-3 py-3 text-slate-600 sm:px-5">
                      <div className="flex items-center gap-2">
                        <span className="min-w-0">
                          <span className="block truncate">{quote.clientName}</span>
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-400 sm:hidden">
                            <StatusBadge status={quote.status} />
                            {quote.reference}
                          </span>
                          <span className="sm:hidden">
                            <CustomerDecision quote={quote} />
                          </span>
                        </span>
                        {quote.conversationId && (
                          <button
                            type="button"
                            title="Voir la conversation"
                            onClick={(e) => {
                              e.stopPropagation();
                              setTranscript(quote);
                            }}
                            className="hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 inline-flex items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-500 transition-colors"
                          >
                            <MessageSquareText className="size-3.5" />
                            Chat
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 xl:table-cell">
                      {formatDate(quote.createdAt)}
                    </td>
                    <td className="hidden px-3 py-3 sm:table-cell sm:px-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={quote.status} />
                        {quote.emailStatus === 'failed' && (
                          <span
                            title="Le dernier envoi e-mail a échoué — rouvrez le devis et réessayez."
                            className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 text-xs font-medium text-red-600"
                          >
                            e-mail échoué
                          </span>
                        )}
                      </div>
                      <CustomerDecision quote={quote} />
                    </td>
                    <td className="px-3 py-3 text-right font-medium whitespace-nowrap text-slate-700 tabular-nums sm:px-5">
                      {formatCurrency(computeQuoteTotals(quote).total)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          page={pager.page}
          pageCount={pager.pageCount}
          total={pager.total}
          pageSize={pager.pageSize}
          onPageChange={pager.setPage}
          noun="devis"
        />
      </Card>

      <QuoteFormModal
        open={creating || selectedId !== null || importedDraft !== null}
        quote={creating || importedDraft ? null : selected}
        draft={importedDraft}
        onClose={closeModal}
        onSaved={refetch}
      />

      {transcript?.conversationId && (
        <ConversationModal
          conversationId={transcript.conversationId}
          title={`Conversation — ${transcript.clientName || transcript.reference}`}
          subtitle={`Devis ${transcript.reference}`}
          onClose={() => setTranscript(null)}
        />
      )}
    </>
  );
}

// Réponse du client via le lien public : date et, en cas de refus, motif.
function CustomerDecision({ quote }: { quote: Quote }) {
  if (!quote.customerDecisionAt) return null;
  const accepted = quote.status === 'accepte';
  return (
    <p className="mt-1 max-w-56 text-xs text-slate-500">
      <span className={accepted ? 'text-green-700' : 'text-slate-600'}>
        {accepted ? 'Accepté' : 'Refusé'} par le client le {formatDate(quote.customerDecisionAt)}
      </span>
      {!accepted && quote.customerRejectionReason && (
        <span className="block truncate italic" title={quote.customerRejectionReason}>
          « {quote.customerRejectionReason} »
        </span>
      )}
    </p>
  );
}
