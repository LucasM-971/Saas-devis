// Console plateforme (réservée aux SUPERADMIN_EMAILS côté serveur ; 404 pour les autres).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { PageHeader } from '@/components/PageHeader';
import { Pagination, usePagination } from '@/components/Pagination';
import { SearchInput } from '@/components/SearchInput';
import { FilterPills, type FilterOption } from '@/components/FilterPills';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { ApiError, api, userMessage } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/cn';

type State = 'trial' | 'paying' | 'payment_failed' | 'expired' | 'disabled';

interface AdminCompany {
  id: number;
  name: string;
  ownerEmail: string | null;
  metier: string | null;
  department: string | null;
  city: string | null;
  plan: string;
  subscriptionStatus: string | null;
  state: State;
  createdAt: string;
  customerForDays: number;
  trialEndsAt: string | null;
  lastActivityAt: string | null;
  quotesCount: number;
  conversationsCount: number;
  onboardingComplete: boolean;
}

interface AdminAlert {
  kind: string;
  severity: 'critical' | 'warning' | 'info';
  companyId: number;
  companyName: string;
  message: string;
}

interface AdminOverview {
  generatedAt: string;
  totals: Record<string, number>;
  estimatedMrr: number;
  byPlan: Record<string, number>;
  byDepartment: Record<string, number>;
  byMetier: Record<string, number>;
  companies: AdminCompany[];
  alerts: AdminAlert[];
}

const STATE_LABEL: Record<State, string> = {
  trial: 'Essai',
  paying: 'Abonné',
  payment_failed: 'Paiement KO',
  expired: 'Expiré',
  disabled: 'Désactivé',
};

const STATE_CLASS: Record<State, string> = {
  trial: 'bg-sky-50 text-sky-800',
  paying: 'bg-emerald-50 text-emerald-800',
  payment_failed: 'bg-red-50 text-red-800',
  expired: 'bg-stone-100 text-stone-700',
  disabled: 'bg-stone-100 text-stone-500',
};

const SEVERITY_CLASS: Record<AdminAlert['severity'], string> = {
  critical: 'border-l-red-600',
  warning: 'border-l-amber-500',
  info: 'border-l-sky-500',
};

const FILTERS: FilterOption<State | 'all'>[] = [
  { id: 'all', label: 'Tous' },
  { id: 'paying', label: 'Abonnés' },
  { id: 'trial', label: 'Essai' },
  { id: 'payment_failed', label: 'Paiement KO' },
  { id: 'expired', label: 'Expirés' },
];

function duration(days: number): string {
  if (days < 1) return "aujourd'hui";
  if (days < 60) return `${days} j`;
  const months = Math.floor(days / 30);
  return months < 24 ? `${months} mois` : `${Math.floor(months / 12)} ans`;
}

function Breakdown({ title, data }: { title: string; data: Record<string, number> }) {
  const entries = Object.entries(data);
  const max = Math.max(1, ...entries.map(([, v]) => v));
  return (
    <Card>
      <CardHeader title={title} />
      {entries.length === 0 ? (
        <p className="text-sm text-stone-500">Aucune donnée</p>
      ) : (
        <ul className="space-y-2">
          {entries.slice(0, 8).map(([k, v]) => (
            <li key={k} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-3 text-sm">
              <span className="truncate">{k === '?' ? 'Inconnu' : k}</span>
              <span className="h-2 rounded-full bg-stone-100">
                <span
                  className="block h-2 rounded-full bg-stone-800"
                  style={{ width: `${(v / max) * 100}%` }}
                />
              </span>
              <span className="text-right tabular-nums">{v}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export default function Admin() {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [filter, setFilter] = useState<State | 'all'>('all');
  const [search, setSearch] = useState('');

  const load = useCallback(() => {
    setError(null);
    api
      .get<AdminOverview>('/api/v1/admin/overview')
      .then(setData)
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 404) setForbidden(true);
        else setError(userMessage(e));
      });
  }, []);

  useEffect(() => {
    load();
    const id = window.setInterval(load, 5 * 60_000);
    return () => window.clearInterval(id);
  }, [load]);

  const companies = useMemo(() => {
    if (!data) return [];
    const q = search.trim().toLowerCase();
    return data.companies.filter(
      (c) =>
        (filter === 'all' || c.state === filter) &&
        (!q || [c.name, c.ownerEmail, c.city, c.metier].some((v) => v?.toLowerCase().includes(q))),
    );
  }, [data, filter, search]);

  const pager = usePagination(companies, 10, `${filter}|${search}`);

  if (forbidden) return <Navigate to="/dashboard" replace />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <LoadingState />;

  const t = data.totals;
  const kpis: [string, string][] = [
    ['Entreprises', String(t.companies)],
    ['Actives', String(t.active)],
    ['Abonnés', String(t.paying)],
    ['En essai', String(t.trial)],
    ['MRR estimé', `${data.estimatedMrr.toLocaleString('fr-FR')} €`],
    ['Nouveaux 7 j', String(t.newLast7Days)],
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Console plateforme"
        subtitle={`Mis à jour ${new Date(data.generatedAt + 'Z').toLocaleTimeString('fr-FR')}`}
        action={
          <Button variant="secondary" onClick={load}>
            Actualiser
          </Button>
        }
      />

      <section aria-label="Alertes">
        <Card>
          <CardHeader
            title={`Alertes (${data.alerts.length})`}
            subtitle="Paiements en échec, essais qui finissent, clients inactifs, nouvelles inscriptions"
          />
          {data.alerts.length === 0 ? (
            <p className="text-sm text-stone-500">Rien à signaler.</p>
          ) : (
            <ul className="divide-y divide-stone-100">
              {data.alerts.map((a, i) => (
                <li
                  key={i}
                  className={cn('border-l-4 py-2 pl-3 text-sm', SEVERITY_CLASS[a.severity])}
                >
                  <span className="font-medium">{a.companyName}</span>
                  <span className="text-stone-600"> · {a.message}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
        {kpis.map(([label, value]) => (
          <Card key={label}>
            <dt className="text-xs text-stone-500">{label}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">{value}</dd>
          </Card>
        ))}
      </dl>

      <div className="grid gap-4 lg:grid-cols-3">
        <Breakdown title="Par département" data={data.byDepartment} />
        <Breakdown title="Par métier" data={data.byMetier} />
        <Breakdown title="Abonnés par offre" data={data.byPlan} />
      </div>

      <Card padded={false}>
        <div className="flex flex-wrap items-center gap-3 p-4">
          <FilterPills
            label="État"
            title="État"
            options={FILTERS}
            value={filter}
            onChange={setFilter}
          />
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Nom, e-mail, ville, métier"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-stone-50 text-left text-xs text-stone-500">
              <tr>
                {[
                  'Entreprise',
                  'Lieu',
                  'État',
                  'Offre',
                  'Client depuis',
                  'Dernière activité',
                  'Devis',
                  'Conv.',
                ].map((h) => (
                  <th key={h} className="px-4 py-2 font-medium">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {pager.pageItems.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2">
                    <div className="font-medium">{c.name}</div>
                    <div className="text-xs text-stone-500">
                      {c.ownerEmail ?? '—'}
                      {c.metier ? ` · ${c.metier}` : ''}
                      {!c.onboardingComplete ? ' · onboarding incomplet' : ''}
                    </div>
                  </td>
                  <td className="px-4 py-2">
                    {c.city ?? '—'}
                    {c.department ? ` (${c.department})` : ''}
                  </td>
                  <td className="px-4 py-2">
                    <span className={cn('rounded-full px-2 py-0.5 text-xs', STATE_CLASS[c.state])}>
                      {STATE_LABEL[c.state]}
                    </span>
                    {c.trialEndsAt && (
                      <div className="mt-1 text-xs text-stone-500">
                        fin {formatDate(c.trialEndsAt)}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-2 capitalize">{c.plan}</td>
                  <td className="px-4 py-2">{duration(c.customerForDays)}</td>
                  <td className="px-4 py-2">
                    {c.lastActivityAt ? formatDate(c.lastActivityAt) : 'Jamais'}
                  </td>
                  <td className="px-4 py-2 tabular-nums">{c.quotesCount}</td>
                  <td className="px-4 py-2 tabular-nums">{c.conversationsCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Pagination
          page={pager.page}
          pageCount={pager.pageCount}
          total={pager.total}
          pageSize={pager.pageSize}
          onPageChange={pager.setPage}
          noun="entreprises"
        />
      </Card>
    </div>
  );
}
