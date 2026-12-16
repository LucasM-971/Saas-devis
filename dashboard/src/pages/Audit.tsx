import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, ScrollText } from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Pagination, usePagination } from '@/components/Pagination';
import { SearchInput } from '@/components/SearchInput';
import { EmptyState } from '@/components/EmptyState';
import { FilterPills, type FilterOption } from '@/components/FilterPills';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { AUDIT_TYPE_META, groupAuditByDay } from '@/lib/audit';
import { cn } from '@/lib/cn';
import type { AuditEntry, AuditType } from '@/types';

// Taille de page côté API (le journal grossit indéfiniment).
const PAGE_SIZE = 100;

const TYPE_FILTERS: FilterOption<AuditType | 'tous'>[] = [
  { id: 'tous', label: 'Tout' },
  { id: 'quote', label: 'Devis' },
  { id: 'ai', label: 'IA' },
  { id: 'lead', label: 'Prospects' },
  { id: 'pricing', label: 'Tarifs' },
  { id: 'member', label: 'Équipe' },
];

export default function Audit() {
  const [type, setType] = useState<AuditType | 'tous'>('tous');
  const [search, setSearch] = useState('');

  // Pages accumulées : le bouton « Charger plus » ajoute la suivante.
  const [entries, setEntries] = useState<AuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);

  const loadPage = useCallback(async (offset: number) => {
    const page = await api.get<AuditEntry[]>(`/api/v1/audit?limit=${PAGE_SIZE}&offset=${offset}`);
    setEntries((prev) => (offset === 0 ? page : [...prev, ...page]));
    setHasMore(page.length === PAGE_SIZE);
  }, []);

  const refetch = useCallback(() => {
    setLoading(true);
    setError(null);
    loadPage(0)
      .catch((e: unknown) => {
        const message = userMessage(e);
        setError(message);
        toast.error(message);
      })
      .finally(() => setLoading(false));
  }, [loadPage]);

  useEffect(() => {
    refetch();
  }, [refetch]);

  const loadMore = async () => {
    setLoadingMore(true);
    try {
      await loadPage(entries.length);
    } catch (e) {
      const message = userMessage(e);
      toast.error(message);
    } finally {
      setLoadingMore(false);
    }
  };

  // Export CSV de tout le journal (pas seulement les pages chargées), filtres appliqués.
  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    setExporting(true);
    const params = new URLSearchParams();
    if (type !== 'tous') params.set('type', type);
    if (search.trim()) params.set('q', search.trim());
    const query = params.toString();
    try {
      await api.download(
        `/api/v1/audit/export${query ? `?${query}` : ''}`,
        `journal-activite-${new Date().toISOString().slice(0, 10)}.csv`,
      );
      toast.success('Export CSV téléchargé');
    } catch (e) {
      toast.error(userMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (type !== 'tous' && entry.type !== type) return false;
      if (!needle) return true;
      return (
        entry.actor.toLowerCase().includes(needle) ||
        entry.action.toLowerCase().includes(needle) ||
        entry.target.toLowerCase().includes(needle)
      );
    });
  }, [entries, type, search]);
  // 10 événements par page : le journal tient dans l'écran sans défiler.
  const pager = usePagination(filtered, 10, `${type}|${search}`);
  const groups = useMemo(() => groupAuditByDay(pager.pageItems), [pager.pageItems]);

  if (loading) return <LoadingState label="Chargement du journal…" />;
  if (error) return <ErrorState message={error} onRetry={refetch} />;

  return (
    <>
      <PageHeader
        title="Journal d'activité"
        subtitle="L'historique des actions sur votre espace."
        action={
          <Button
            variant="secondary"
            onClick={exportCsv}
            loading={exporting}
            disabled={entries.length === 0}
          >
            <Download className="size-4" /> Exporter en CSV
          </Button>
        }
      />

      <div
        data-tour="audit-filters"
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      >
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Personne, action, document…"
          className="w-full sm:order-last sm:max-w-xs"
        />
        <FilterPills
          label="Filtrer par type"
          title="Type"
          value={type}
          onChange={setType}
          options={TYPE_FILTERS}
        />
      </div>

      {groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={ScrollText}
            title="Aucune activité"
            description={
              entries.length
                ? 'Aucun événement ne correspond à ces filtres.'
                : 'Les prochaines actions de votre équipe apparaîtront ici.'
            }
            action={
              entries.length > 0 && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setType('tous');
                    setSearch('');
                  }}
                >
                  Effacer les filtres
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <Card padded={false}>
          {groups.map((group) => (
            <section key={group.key} aria-label={group.label}>
              <p className="border-b border-slate-100 bg-slate-50 px-4 py-1.5 text-xs font-medium text-slate-500">
                {group.label}
              </p>
              <ul>
                {group.entries.map((entry) => {
                  const meta = AUDIT_TYPE_META[entry.type];
                  const Icon = meta.icon;
                  return (
                    <li
                      key={entry.id}
                      className="flex items-center gap-3 border-b border-slate-100 px-4 py-2.5 last:border-b-0"
                    >
                      <span
                        className={cn(
                          'grid size-7 shrink-0 place-items-center rounded-md',
                          TONE_STYLES[meta.tone],
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <p className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere] text-slate-600">
                        <span className="font-medium text-slate-900">{entry.actor}</span>{' '}
                        {entry.action}{' '}
                        <span className="font-medium text-slate-700">{entry.target}</span>
                      </p>
                      <time
                        className="text-xs text-slate-500 tabular-nums"
                        dateTime={entry.createdAt}
                      >
                        {new Date(entry.createdAt).toLocaleTimeString('fr-FR', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </time>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          <Pagination
            page={pager.page}
            pageCount={pager.pageCount}
            total={pager.total}
            pageSize={pager.pageSize}
            onPageChange={pager.setPage}
            noun="événements"
          />
        </Card>
      )}

      {hasMore && pager.page === pager.pageCount && (
        <div className="mt-4 flex justify-center">
          <Button variant="secondary" onClick={loadMore} loading={loadingMore}>
            Charger plus d'événements
          </Button>
        </div>
      )}
    </>
  );
}

// Pastilles d'icône par couleur (alignées sur les tons des badges).
const TONE_STYLES: Record<string, string> = {
  brand: 'bg-brand-50 text-brand-600',
  blue: 'bg-blue-50 text-blue-600',
  green: 'bg-emerald-50 text-emerald-600',
  amber: 'bg-amber-50 text-amber-600',
  slate: 'bg-slate-100 text-slate-500',
  rose: 'bg-rose-50 text-rose-600',
};
