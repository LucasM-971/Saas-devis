// Console plateforme (réservée aux SUPERADMIN_USER_IDS côté serveur ; 404 pour les autres).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AdminLimits } from './AdminLimits';
import { AdminAI } from './AdminAI';
import { AdminFinance } from './AdminFinance';
import { AdminReport } from './AdminReport';
import { Tabs } from '@/components/Tabs';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Play, RefreshCw } from '@/lib/icons';
import { Select } from '@/components/ui/Select';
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

interface DataPage {
  columns: string[];
  total: number;
  page: number;
  pageSize: number;
  items: Record<string, unknown>[];
}

const DATASETS = [
  ['companies', 'Entreprises'],
  ['users', 'Utilisateurs'],
  ['memberships', 'Membres'],
  ['invitations', 'Invitations'],
  ['quotes', 'Devis'],
  ['quote_lines', 'Lignes de devis'],
  ['quote_versions', 'Versions de devis'],
  ['quote_templates', 'Modèles de devis'],
  ['questions', 'Questions'],
  ['invoices', 'Factures'],
  ['invoice_payments', 'Encaissements'],
  ['recurring_invoices', 'Factures récurrentes'],
  ['leads', 'Prospects'],
  ['conversations', 'Conversations'],
  ['services', 'Services'],
  ['price_items', 'Catalogue'],
  ['service_zones', 'Zones'],
  ['widget_settings', 'Widget'],
  ['audit_logs', 'Journal d’activité'],
] as const;

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function DataExplorer({ companies }: { companies: AdminCompany[] }) {
  const [dataset, setDataset] = useState<string>('companies');
  const [companyId, setCompanyId] = useState('');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<DataPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ dataset, page: String(page), page_size: '25' });
    if (companyId) params.set('company_id', companyId);
    api
      .get<DataPage>(`/api/v1/admin/data?${params}`)
      .then((data) => {
        if (active) {
          setResult(data);
          setError(null);
        }
      })
      .catch((e: unknown) => {
        if (active) setError(userMessage(e));
      });
    return () => {
      active = false;
    };
  }, [dataset, companyId, page]);
  const changeDataset = (value: string) => {
    setDataset(value);
    setPage(1);
    setResult(null);
    setSelected(null);
  };
  const changeCompany = (value: string) => {
    setCompanyId(value);
    setPage(1);
    setResult(null);
    setSelected(null);
  };
  return (
    <Card padded={false}>
      <div className="flex flex-wrap items-center gap-3 p-4">
        <div>
          <label htmlFor="admin-dataset" className="mb-1 block text-xs text-slate-500">
            Données
          </label>
          <Select
            id="admin-dataset"
            value={dataset}
            onChange={(e) => changeDataset(e.target.value)}
          >
            {DATASETS.map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <div>
          <label htmlFor="admin-company" className="mb-1 block text-xs text-slate-500">
            Entreprise
          </label>
          <Select
            id="admin-company"
            className="max-w-64"
            value={companyId}
            onChange={(e) => changeCompany(e.target.value)}
          >
            <option value="">Toutes les entreprises</option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} (#{c.id})
              </option>
            ))}
          </Select>
        </div>
        {result && (
          <span className="self-end py-2 text-sm text-slate-500">
            {result.total} enregistrements
          </span>
        )}
      </div>
      {error ? (
        <p className="p-4 text-sm text-red-700" role="alert">
          {error}
        </p>
      ) : !result ? (
        <p className="p-4 text-sm text-slate-500">Chargement…</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  {result.columns.map((key) => (
                    <th className="px-3 py-2 font-medium whitespace-nowrap" key={key}>
                      {key}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.items.map((row, index) => (
                  <tr
                    key={String(row.id ?? index)}
                    className="focus-visible:bg-brand-50 cursor-pointer hover:bg-slate-50"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') setSelected(row);
                    }}
                    onClick={() => setSelected(row)}
                    title="Voir la fiche complète"
                  >
                    {result.columns.map((key) => (
                      <td className="max-w-56 truncate px-3 py-2 whitespace-nowrap" key={key}>
                        {displayValue(row[key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {result.items.length === 0 && (
              <p className="p-4 text-sm text-slate-500">Aucune donnée.</p>
            )}
          </div>
          <Pagination
            page={page}
            pageCount={Math.max(1, Math.ceil(result.total / result.pageSize))}
            total={result.total}
            pageSize={result.pageSize}
            onPageChange={setPage}
            noun="enregistrements"
          />
        </>
      )}
      {selected && (
        <div className="border-t border-slate-200 p-4">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="font-medium">Détail de l’enregistrement</h3>
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Fermer
            </Button>
          </div>
          <pre className="max-h-96 overflow-auto rounded bg-slate-50 p-3 text-xs">
            {JSON.stringify(selected, null, 2)}
          </pre>
        </div>
      )}
    </Card>
  );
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
  expired: 'bg-slate-100 text-slate-700',
  disabled: 'bg-slate-100 text-slate-500',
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
  const entries = Object.entries(data).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...entries.map(([, v]) => v));
  return (
    <Card>
      <CardHeader title={title} />
      {entries.length === 0 ? (
        <p className="text-sm text-slate-500">Aucune donnée</p>
      ) : (
        <ul className="space-y-2">
          {entries.slice(0, 8).map(([k, v]) => (
            <li key={k} className="grid grid-cols-[7rem_1fr_2rem] items-center gap-3 text-sm">
              <span className="truncate" title={k}>
                {k === '?' ? 'Inconnu' : k}
              </span>
              <span className="h-2 rounded-full bg-slate-100">
                <span
                  className="bg-brand-500 block h-2 rounded-full"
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

const tabs = [
  { id: 'overview', label: 'Vue d’ensemble' },
  { id: 'companies', label: 'Entreprises' },
  { id: 'stats', label: 'Statistiques' },
  { id: 'finance', label: 'Pilotage' },
  { id: 'ai', label: 'Coûts IA' },
  { id: 'limits', label: 'Alertes IA' },
  { id: 'auto', label: 'Automatisation' },
  { id: 'ledger', label: 'Comptabilité' },
  { id: 'data', label: 'Données' },
];

export default function Admin() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const tab = tabs.find((t) => t.id === params.get('section'))?.id ?? 'overview';
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<AdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [filter, setFilter] = useState<State | 'all'>('all');
  const [search, setSearch] = useState('');

  const load = useCallback(() => {
    api
      .get<AdminOverview>('/api/v1/admin/overview')
      .then((result) => {
        setData(result);
        setError(null);
      })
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

  const alertCount = data.alerts.filter((a) => a.kind.startsWith('ai_')).length;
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
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => navigate('/onboarding?test=1')}>
              <Play className="size-4" /> Tester l’onboarding
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                load();
                setRevision((v) => v + 1);
              }}
            >
              <RefreshCw className="size-4" /> Actualiser
            </Button>
          </div>
        }
      />

      <Tabs
        tabs={tabs.map((t) =>
          t.id === 'limits' ? { ...t, label: t.label + ' (' + alertCount + ')' } : t,
        )}
        active={tab}
        onChange={(section) => setParams({ section })}
        className="flex-wrap"
      />
      {tab === 'overview' && (
        <>
          <dl className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            {kpis.map(([label, value]) => (
              <Card key={label} className="min-w-0 p-4">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="mt-1 text-xl font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-900 tabular-nums">
                  {value}
                </dd>
              </Card>
            ))}
          </dl>

          <section aria-label="Alertes">
            <Card>
              <CardHeader
                title={`Alertes (${data.alerts.length})`}
                subtitle="Consommation IA, rentabilité, paiements, essais et activité"
              />
              {data.alerts.length === 0 ? (
                <p className="text-sm text-slate-500">Rien à signaler.</p>
              ) : (
                <ul className="max-h-64 divide-y divide-slate-100 overflow-auto">
                  {data.alerts.map((a, i) => (
                    <li
                      key={i}
                      className={cn('border-l-4 py-2 pl-3 text-sm', SEVERITY_CLASS[a.severity])}
                    >
                      <span className="font-medium">{a.companyName}</span>
                      <span className="text-slate-600"> · {a.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <Breakdown title="Par département" data={data.byDepartment} />
            <Breakdown title="Par métier" data={data.byMetier} />
            <Breakdown title="Abonnés par offre" data={data.byPlan} />
          </div>
        </>
      )}
      {(tab === 'stats' || tab === 'ledger') && (
        <AdminReport companies={data.companies} ledger={tab === 'ledger'} revision={revision} />
      )}
      {tab === 'ai' && (
        <>
          <Button variant="secondary" onClick={() => setParams({ section: 'limits' })}>
            Gérer les alertes et plafonds IA
          </Button>
          <AdminAI revision={revision} />
        </>
      )}
      {tab === 'limits' && <AdminLimits revision={revision} refresh={load} />}
      {(tab === 'finance' || tab === 'auto') && (
        <AdminFinance
          key={tab}
          automation={tab === 'auto'}
          revision={revision}
          companies={data.companies}
        />
      )}
      {tab === 'companies' && (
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
              <thead className="bg-slate-50 text-left text-xs text-slate-500">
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
              <tbody className="divide-y divide-slate-100">
                {pager.pageItems.map((c) => (
                  <tr key={c.id}>
                    <td className="px-4 py-2">
                      <div className="font-medium">{c.name}</div>
                      <div className="text-xs text-slate-500">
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
                      <span
                        className={cn('rounded-full px-2 py-0.5 text-xs', STATE_CLASS[c.state])}
                      >
                        {STATE_LABEL[c.state]}
                      </span>
                      {c.trialEndsAt && (
                        <div className="mt-1 text-xs text-slate-500">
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
      )}
      {tab === 'data' && (
        <section aria-label="Toutes les données">
          <h2 className="mb-3 text-lg font-semibold">Données de la plateforme</h2>
          <DataExplorer key={revision} companies={data.companies} />
        </section>
      )}
    </div>
  );
}
