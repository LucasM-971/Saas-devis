import { ModalPresence } from '@/components/ui/ModalPresence';
import { useCallback, useMemo, useState } from 'react';
import { CheckCircle2, FileText, Inbox, Trash2, Users, MessageSquareText, TrendingUp } from '@/lib/icons';
import { PageHeader } from '@/components/PageHeader';
import { Pagination, usePagination } from '@/components/Pagination';
import { QuoteByIdModal } from '@/components/QuoteByIdModal';
import { ConversationModal } from '@/components/chat/ConversationModal';
import { SearchInput } from '@/components/SearchInput';
import { EmptyState } from '@/components/EmptyState';
import { FilterPills } from '@/components/FilterPills';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { StatCard } from '@/components/StatCard';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useApi } from '@/hooks/useApi';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { computeLeadStats, filterLeads, isConverted, type LeadFilter } from '@/lib/leads';
import { formatDate, formatPercent } from '@/lib/format';
import type { Lead } from '@/types';

export default function Leads() {
  const { data, loading, error, refetch } = useApi<Lead[]>('/api/v1/leads');
  const leads = useMemo(() => data ?? [], [data]);
  const [filter, setFilter] = useState<LeadFilter>('tous');
  const [search, setSearch] = useState('');
  const [transcript, setTranscript] = useState<Lead | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [openQuoteId, setOpenQuoteId] = useState<string | null>(null);
  const closeQuote = useCallback(() => setOpenQuoteId(null), []);

  const stats = useMemo(() => computeLeadStats(leads), [leads]);
  const visible = useMemo(
    () =>
      [...filterLeads(leads, filter, search)].sort((a, b) =>
        b.createdAt.localeCompare(a.createdAt),
      ),
    [leads, filter, search],
  );
  const pager = usePagination(visible, 10, `${filter}|${search}`);

  // Crée un devis brouillon puis l'ouvre
  const convert = async (id: string) => {
    setConvertingId(id);
    try {
      const updated = await api.post<Lead>(`/api/v1/leads/${id}/convert`);
      toast.success('Devis brouillon créé', {
        description: 'Complétez-le puis envoyez-le au client.',
      });
      refetch();
      if (updated.quoteId) setOpenQuoteId(updated.quoteId);
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setConvertingId(null);
    }
  };

  // Droit à l'effacement : supprime le prospect, sa conversation et son devis non envoyé.
  const remove = async (lead: Lead) => {
    if (
      !window.confirm(
        `Supprimer définitivement les données de ${lead.name} (prospect, conversation, devis non envoyé) ?`,
      )
    )
      return;
    try {
      await api.delete(`/api/v1/leads/${lead.id}`);
      toast.success(`Données de ${lead.name} supprimées`);
      refetch();
    } catch (e) {
      toast.error(userMessage(e));
    }
  };

  const openQuote = (lead: Lead) => {
    if (lead.quoteId) setOpenQuoteId(lead.quoteId);
  };

  if (loading) return <LoadingState label="Chargement des prospects…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <>
      <PageHeader title="Prospects" />

      <div data-tour="leads-stats" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard icon={Users} tone="brand" label="Total prospects" value={String(stats.total)} />
        <StatCard icon={Inbox} tone="amber" label="À traiter" value={String(stats.aTraiter)} />
        <StatCard
          icon={CheckCircle2}
          tone="green"
          label="Convertis"
          value={String(stats.convertis)}
        />
        <StatCard
          icon={TrendingUp}
          tone="blue"
          label="Taux de conversion"
          value={formatPercent(stats.tauxConversion)}
        />
      </div>

      <Card data-tour="leads-list" className="mt-6" padded={false}>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row sm:items-center sm:p-4">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Rechercher un nom ou un email…"
            className="sm:max-w-sm sm:flex-1"
          />
          <FilterPills tour="leads-filter"
            label="Filtrer les prospects"
            title="Statut"
            value={filter}
            onChange={setFilter}
            options={[
              { id: 'tous', label: 'Tous', count: stats.total },
              { id: 'a_traiter', label: 'À traiter', count: stats.aTraiter },
              { id: 'convertis', label: 'Convertis', count: stats.convertis },
            ]}
          />
        </div>

        {visible.length === 0 ? (
          <EmptyState
            icon={Users}
            title="Aucun prospect"
            description={
              leads.length
                ? 'Aucun prospect ne correspond à ces filtres.'
                : 'Les coordonnées recueillies par votre assistant apparaîtront ici.'
            }
            action={
              leads.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setFilter('tous');
                    setSearch('');
                  }}
                >
                  Afficher tous les prospects
                </Button>
              )
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 text-left text-xs font-medium text-slate-500">
                  <th className="px-3 py-2.5 font-medium sm:px-5">Prospect</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 lg:table-cell">
                    Téléphone
                  </th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 xl:table-cell">Source</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:px-5 md:table-cell">Reçu le</th>
                  <th className="hidden px-3 py-2.5 font-medium sm:table-cell sm:px-5">Statut</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-5">Action</th>
                </tr>
              </thead>
              <tbody>
                {pager.pageItems.map((lead) => (
                  <tr key={lead.id} className="border-t border-slate-100 hover:bg-slate-50/60">
                    <td className="px-3 py-3 sm:px-5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <p className="font-medium [overflow-wrap:anywhere] text-slate-800">
                          {lead.name}
                        </p>
                        {lead.conversationId && (
                          <button
                            type="button"
                            title="Voir la conversation"
                            onClick={() => setTranscript(lead)}
                            className="hover:border-brand-200 hover:bg-brand-50 hover:text-brand-700 inline-flex min-h-8 items-center gap-1 rounded-full border border-slate-200 px-2 py-0.5 text-xs font-medium text-slate-500 transition-colors"
                          >
                            <MessageSquareText className="size-3.5" />
                            Chat
                          </button>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-slate-500 sm:hidden">
                        {isConverted(lead) ? 'Converti' : 'À traiter'} ·{' '}
                        {formatDate(lead.createdAt)}
                      </p>
                      <p className="text-xs break-all text-slate-600">
                        <a className="hover:underline" href={`mailto:${lead.email}`}>
                          {lead.email}
                        </a>
                      </p>
                      {lead.phone && (
                        <a
                          className="text-brand-600 block py-1 text-xs lg:hidden"
                          href={`tel:${lead.phone}`}
                        >
                          {lead.phone}
                        </a>
                      )}
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 lg:table-cell">
                      {lead.phone ? (
                        <a
                          href={`tel:${lead.phone}`}
                          className="hover:text-brand-600 hover:underline"
                        >
                          {lead.phone}
                        </a>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 xl:table-cell">
                      {lead.source}
                    </td>
                    <td className="hidden px-3 py-3 text-slate-500 sm:px-5 md:table-cell">
                      {formatDate(lead.createdAt)}
                    </td>
                    <td className="hidden px-3 py-3 sm:table-cell sm:px-5">
                      {isConverted(lead) ? (
                        <Badge tone="green">Converti</Badge>
                      ) : (
                        <Badge tone="amber">À traiter</Badge>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right sm:px-5">
                      <div className="flex items-center justify-end">
                        {isConverted(lead) ? (
                          <button
                            type="button"
                            title="Ouvrir le devis pour le suivi"
                            onClick={() => openQuote(lead)}
                            className="text-brand-700 hover:bg-brand-50 inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-sm font-medium transition-colors"
                          >
                            <FileText className="size-4" />
                            <span className="sm:hidden">Suivi</span>
                            <span className="hidden sm:inline">Suivre le devis</span>
                          </button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => convert(lead.id)}
                            loading={convertingId === lead.id}
                          >
                            <span className="sm:hidden">Créer</span>
                            <span className="hidden sm:inline">Créer un devis</span>
                          </Button>
                        )}
                        <button
                          title="Supprimer les données de ce prospect"
                          aria-label={`Supprimer les données de ${lead.name}`}
                          onClick={() => void remove(lead)}
                          className="hover:text-danger ml-1 inline-flex size-9 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-red-50"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      </div>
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
          noun="prospects"
        />
      </Card>

      <QuoteByIdModal quoteId={openQuoteId} onClose={closeQuote} onSaved={refetch} />

      <ModalPresence>
        {transcript?.conversationId && (
          <ConversationModal
            conversationId={transcript.conversationId}
            title={`Conversation — ${transcript.name}`}
            subtitle="Prospect capté via le widget"
            onClose={() => setTranscript(null)}
          />
        )}
      </ModalPresence>
    </>
  );
}
