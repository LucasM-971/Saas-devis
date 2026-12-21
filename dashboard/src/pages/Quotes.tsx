import { HeaderTotal } from '@/components/DocumentTotals';
import { ModalPresence } from '@/components/ui/ModalPresence';
import { useEffect, useCallback, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Clock, FileText, Plus, X, Euro, MessageSquareText, TrendingUp, Upload } from '@/lib/icons';
import { PageHeader } from '@/components/PageHeader';
import { Pagination } from '@/components/Pagination';
import { ReplyCount } from '@/components/ReplyCount';
import { QuoteFormModal } from '@/components/QuoteFormModal';
import { ConversationModal } from '@/components/chat/ConversationModal';
import { SearchInput } from '@/components/SearchInput';
import { EmptyState } from '@/components/EmptyState';
import { FilterPills } from '@/components/FilterPills';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatCard } from '@/components/StatCard';
import { DocumentStats } from '@/components/DocumentStats';
import { StatusBadge } from '@/components/StatusBadge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { type QuoteFilter } from '@/lib/quotes';
import { useDocumentPage } from '@/hooks/useDocumentPage';
import { QuoteByIdModal } from '@/components/QuoteByIdModal';
import { computeQuoteTotals } from '@/lib/quote-math';
import {
  GROUP_META,
  GROUP_ORDER,
  STATUS_ORDER,
  STATUS_META,
  groupOf,
  type QuoteGroup,
} from '@/lib/quote-status';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';
import type { Quote, QuoteDraft, QuoteStatus } from '@/types';

// Formats acceptés à l'import (le serveur retombe sur du texte brut au besoin).
const IMPORT_ACCEPT =
  '.pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain';

function QuoteStats({ metric, close }: { metric: number; close: () => void }) {
  const { data, error, refetch } = useApi<Quote[]>('/api/v1/quotes');
  if (error) return <ErrorState message={error} onRetry={refetch} />;
  if (!data) return <LoadingState label="Chargement des statistiques…" />;
  return <DocumentStats kind="quotes" quotes={data} open onClose={close} initialMetric={metric} />;
}

export default function Quotes() {
  const [statsMetric, setStatsMetric] = useState<number | null>(null);
  const [filter, setFilter] = useState<QuoteFilter>('a_traiter');
  const [exactStatus, setExactStatus] = useState<QuoteStatus | null>(null);
  const changeFilter = (group: QuoteFilter) => {
    setExactStatus(null);
    setFilter(group);
  };
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<Quote | null>(null);
  const [creating, setCreating] = useState(false);
  const [importedDraft, setImportedDraft] = useState<QuoteDraft | null>(null);
  const [importing, setImporting] = useState(false);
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
      setExactStatus(STATUS_ORDER.includes(status as QuoteStatus) ? (status as QuoteStatus) : null);
      setFilter(
        GROUP_ORDER.includes(status as QuoteGroup)
          ? (status as QuoteGroup)
          : groupOf(status as QuoteStatus),
      );
      setParams({}, { replace: true });
      return;
    }
    const quoteId = params.get('quote');
    if (quoteId && /^\d+$/.test(quoteId)) {
      setSelectedId(quoteId);
      setParams({}, { replace: true });
    }
  }, [params, setParams]);

  const statuses = exactStatus ?? (filter === 'tous' ? '' : GROUP_META[filter].statuses.join(','));
  const { data, error, refetch, pager } = useDocumentPage<{
    items: Quote[]; page: number; pageSize: number; total: number;
    counts: Record<QuoteStatus, number>; clients: number; amount: number; outstanding: number;
  }>('quotes', statuses, search);
  const closeSelected = useCallback(() => setSelectedId(null), []);

  // Importe un fichier (PDF/DOCX/texte) → brouillon extrait → formulaire pré-rempli.
  const onImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // autorise le ré-import du même fichier
    if (!file) return;
    setImporting(true);
    try {
      const draft = await api.upload<QuoteDraft>('/api/v1/quotes/import', file);
      setImportedDraft(draft);
    } catch (err) {
      toast.error('Import impossible', { description: userMessage(err) });
    } finally {
      setImporting(false);
    }
  };

  const closeModal = () => {
    setCreating(false);
    setSelectedId(null);
    setImportedDraft(null);
  };

  if (error) return <ErrorState message={error} onRetry={refetch} />;

  if (!data) return <LoadingState label="Chargement des devis…" />;
  const { counts, items: visible } = data;
  const totalCount = Object.values(counts).reduce((a, b) => a + b, 0);
  const decided = counts.accepte + counts.refuse;
  const totals = {
    count: data.total,
    clients: data.clients + (data.clients > 1 ? ' clients' : ' client'),
    amount: formatCurrency(data.amount),
  };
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
            <Button data-tour="quote-import"
              size="sm"
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              loading={importing}
              title="Importer un devis existant (PDF, DOCX ou texte)"
            >
              <Upload className="size-4" />
              Importer
            </Button>
            <Button data-tour="new-quote" size="sm" onClick={() => setCreating(true)}>
              <Plus className="size-4" />
              Nouveau devis
            </Button>
          </div>
        }
      />

      <div data-tour="quotes-stats" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          icon={FileText}
          tone="brand"
          label="Total devis"
          value={String(totalCount)}
          onClick={() => setStatsMetric(0)}
        />
        <StatCard
          icon={Clock}
          tone="amber"
          label="En attente"
          value={String(counts.en_attente)}
          onClick={() => setStatsMetric(1)}
        />
        <StatCard
          icon={Euro}
          tone="blue"
          label="Montant en cours"
          value={formatCurrency(data.outstanding)}
          onClick={() => setStatsMetric(2)}
        />
        <StatCard
          icon={TrendingUp}
          tone="green"
          label="Taux d'acceptation"
          value={formatPercent(decided ? counts.accepte / decided : 0)}
          onClick={() => setStatsMetric(3)}
        />
      </div>

      <ModalPresence>
        {statsMetric !== null && (
          <QuoteStats key={statsMetric} metric={statsMetric} close={() => setStatsMetric(null)} />
        )}
      </ModalPresence>

      <Card data-tour="quotes-list" className="mt-6" padded={false}>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Rechercher une référence ou un client…"
            className="sm:max-w-sm sm:flex-1"
          />
          <FilterPills tour="quotes-filter"
            label="Filtrer par statut"
            title="Statut"
            value={filter}
            onChange={changeFilter}
            options={[
              { id: 'tous', label: 'Tous', count: totalCount },
              ...GROUP_ORDER.map((group) => ({
                id: group,
                label: GROUP_META[group].label,
                count: GROUP_META[group].statuses.reduce((n, status) => n + counts[status], 0),
              })),
            ]}
          />
        </div>

        {exactStatus && (
          <div className="border-b border-slate-100 px-4 py-2">
            <button
              type="button"
              onClick={() => setExactStatus(null)}
              aria-label={`Retirer le filtre ${STATUS_META[exactStatus].label}`}
              className="bg-brand-50 text-slate-900 hover:bg-brand-100 inline-flex min-h-8 cursor-pointer items-center gap-2 rounded-full px-3 text-xs font-medium"
            >
              {STATUS_META[exactStatus].label} <X className="size-3.5" aria-hidden />
            </button>
          </div>
        )}
        {visible.length === 0 ? (
          <EmptyState
            icon={FileText}
            title="Aucun devis"
            description={
              totalCount
                ? 'Aucun devis ne correspond à ces filtres.'
                : 'Créez un premier devis ou importez un document existant.'
            }
            action={
              totalCount ? (
                <Button
                  variant="secondary"
                  onClick={() => {
                    changeFilter('tous');
                    setSearch('');
                  }}
                >
                  Afficher tous les devis
                </Button>
              ) : (
                <Button onClick={() => setCreating(true)}>Créer un devis</Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell sm:px-5">
                    Référence<HeaderTotal>{totals.count} devis</HeaderTotal>
                  </th>
                  <th className="px-3 py-2.5 font-medium sm:px-5">
                    Client
                    <HeaderTotal>
                      <span className="sm:hidden">{totals.count} devis · </span>
                      {totals.clients}
                    </HeaderTotal>
                  </th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 xl:table-cell">Date</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell sm:px-5">Statut</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-5">
                    Montant TTC<HeaderTotal>{totals.amount}</HeaderTotal>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((quote) => (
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
                          <button
                            type="button"
                            aria-label={`Ouvrir le devis ${quote.reference} de ${quote.clientName}`}
                            className="hover:text-slate-900 block cursor-pointer text-left font-medium [overflow-wrap:anywhere] text-slate-900"
                          >
                            {quote.clientName || quote.reference}
                          </button>
                          <ReplyCount count={quote.emailReplyCount} />
                          <span className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-600 sm:hidden">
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
                            className="hover:border-brand-200 hover:bg-brand-50 hover:text-slate-900 inline-flex min-h-8 items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-500 transition-colors"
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

      {selectedId && <QuoteByIdModal quoteId={selectedId} onClose={closeSelected} onSaved={refetch} />}
      <QuoteFormModal
        open={creating || importedDraft !== null}
        quote={null}
        draft={importedDraft}
        onClose={closeModal}
        onSaved={refetch}
      />

      <ModalPresence>
        {transcript?.conversationId && (
          <ConversationModal
            conversationId={transcript.conversationId}
            title={`Conversation — ${transcript.clientName || transcript.reference}`}
            subtitle={`Devis ${transcript.reference}`}
            onClose={() => setTranscript(null)}
          />
        )}
      </ModalPresence>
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
