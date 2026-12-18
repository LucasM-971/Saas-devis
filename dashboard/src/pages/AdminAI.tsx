import { useEffect, useState } from 'react';
import { Table } from '@/components/AdminTable';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { Card, CardHeader } from '@/components/ui/Card';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { api, userMessage } from '@/lib/api';
import { download } from '@/lib/adminCsv';

type Usage = {
  companyId: number;
  provider: string;
  model: string;
  feature: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheRead: number;
  cacheWrite: number;
  missingUsage: number;
  unpriced: number;
  costUsd: number;
  costEur: number;
};
type Company = {
  id: number;
  name: string;
  incomeCents: number;
  expenseCents: number;
  bookedAiCents: number;
};
type Report = {
  fxDate: string | null;
  usdPerEuro: number | null;
  trackingSince: string | null;
  companies: Company[];
  usage: Usage[];
};
const fmt = (n: number) => n.toLocaleString('fr-FR');
const eur = (n: number) =>
  n.toLocaleString('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 8 });
const decimal = (n: number) => n.toFixed(8).replace('.', ',');
const day = (s: string) => s.slice(0, 10).split('-').reverse().join('/');
function aggregate(rows: Usage[]) {
  const sum = (key: Exclude<keyof Usage, 'provider' | 'model' | 'feature'>) =>
    rows.reduce((n, r) => n + r[key], 0);
  const calls = sum('calls'),
    missing = sum('missingUsage'),
    unpriced = sum('unpriced');
  const tokens = sum('inputTokens') + sum('outputTokens') + sum('cacheRead') + sum('cacheWrite');
  return {
    calls,
    missing,
    unpriced,
    tokens,
    cost: sum('costEur'),
    partial: !!(missing + unpriced),
    priced: calls > missing + unpriced,
  };
}

function Results({
  report,
  period,
  partialPeriod,
}: {
  report: Report;
  period: string;
  partialPeriod: boolean;
}) {
  const [search, setSearch] = useState('');
  const [id, setId] = useState<number>();
  const groups = new Map<number, Usage[]>();
  for (const u of report.usage) {
    if (!groups.has(u.companyId)) groups.set(u.companyId, []);
    groups.get(u.companyId)!.push(u);
  }
  const rows = report.companies
    .filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()))
    .map((c) => {
      const usage = groups.get(c.id) ?? [];
      const a = aggregate(usage);
      const margin = a.calls && !a.partial ? (c.incomeCents - c.expenseCents) / 100 - a.cost : null;
      return { ...c, ...a, usage, margin };
    })
    .sort((a, b) => b.cost - a.cost || b.tokens - a.tokens || b.incomeCents - a.incomeCents);
  const total = aggregate(rows.flatMap((r) => r.usage));
  const selected = rows.find((c) => c.id === id) ?? rows[0];
  const max = rows[0]?.cost || 1;
  const status = (r: typeof selected) =>
    !r.calls
      ? 'Aucun appel observé'
      : r.partial
        ? 'Incomplet'
        : partialPeriod
          ? 'Période partielle'
          : 'Mesuré';
  function exportCsv() {
    download('ia-' + period, [
      [
        'Entreprise',
        'Période',
        'Suivi',
        'Appels',
        'Tokens connus',
        'Sans compteurs',
        'Sans tarif ou change',
        'Recettes HT (€)',
        'Charges directes hors IA HT (€)',
        'IA journal HT (€)',
        'IA estimée connue (€)',
        'Marge estimée (€)',
      ],
      ...rows.map((r) => [
        r.name,
        period,
        status(r),
        r.calls,
        r.calls > r.missing ? r.tokens : '',
        r.missing,
        r.unpriced,
        decimal(r.incomeCents / 100),
        decimal(r.expenseCents / 100),
        decimal(r.bookedAiCents / 100),
        r.priced ? decimal(r.cost) : '',
        r.margin === null ? '' : decimal(r.margin),
      ]),
    ]);
  }
  return (
    <>
      <Card>
        <CardHeader
          title="Rentabilité par entreprise"
          subtitle="Les compteurs proviennent des réponses des modèles. Les coûts sont estimés au tarif et au taux de change retenus pour chaque appel."
          action={
            <Button variant="secondary" disabled={!rows.length} onClick={exportCsv}>
              Exporter en CSV
            </Button>
          }
        />
        <div className="mb-4 max-w-md">
          <Input
            type="search"
            aria-label="Rechercher une entreprise"
            placeholder="Rechercher une entreprise"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {Object.entries({
            'Appels observés': fmt(total.calls),
            'Tokens mesurés': total.calls > total.missing ? fmt(total.tokens) : '—',
            'Coût IA connu': total.priced ? eur(total.cost) : '—',
            'Recettes HT': eur(rows.reduce((n, c) => n + c.incomeCents, 0) / 100),
          }).map(([label, value]) => (
            <div key={label} className="bg-brand-50 rounded-xl p-3">
              <dt className="text-xs text-slate-600">{label}</dt>
              <dd className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-slate-600">
          {report.trackingSince ? 'Suivi depuis le ' + day(report.trackingSince) + '. ' : ''}
          {report.fxDate && report.usdPerEuro
            ? 'Dernier cours BCE du ' +
              day(report.fxDate) +
              ' · 1 € = ' +
              report.usdPerEuro.toLocaleString('fr-FR', { maximumFractionDigits: 6 }) +
              ' USD.'
            : 'Cours BCE indisponible.'}
        </p>
        {partialPeriod && (
          <p className="mt-2 text-sm text-amber-800">
            Période partielle. Les appels antérieurs au suivi sont inconnus et la marge peut être
            surestimée.
          </p>
        )}
        {total.partial && (
          <p className="mt-2 text-sm text-amber-800">
            Calcul incomplet · {total.missing} sans compteurs, {total.unpriced} sans tarif ou taux
            de change. Les montants connus excluent ces appels.
          </p>
        )}
        {!rows.length ? (
          <p className="mt-4">Aucune entreprise trouvée.</p>
        ) : (
          <>
            {!total.calls && (
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm">
                Aucun appel observé sur cette sélection. Les coûts et marges seront disponibles dès
                les premiers appels mesurés.
              </p>
            )}
            <p className="mt-5 mb-3 text-sm text-slate-600">
              Sélectionnez une entreprise pour examiner ses appels. La marge directe déduit des
              recettes HT les charges affectées hors IA et le coût IA estimé. Celui-ci remplace la
              catégorie IA du journal. Les charges communes restent exclues.
            </p>
            <Table
              heads={[
                'Entreprise',
                'Appels',
                'Tokens',
                'Recettes HT',
                'Charges hors IA',
                'IA du journal',
                'IA estimée',
                'Marge estimée',
              ]}
            >
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className={selected.id === r.id ? 'bg-brand-50' : 'hover:bg-slate-50'}
                >
                  <td>
                    <button
                      className="text-brand-700 cursor-pointer font-semibold hover:underline"
                      aria-pressed={selected.id === r.id}
                      onClick={() => setId(r.id)}
                    >
                      {r.name}
                    </button>
                    {r.partial && <span className="block text-xs text-amber-800">Incomplet</span>}
                  </td>
                  <td>{fmt(r.calls)}</td>
                  <td>{r.calls > r.missing ? fmt(r.tokens) : '—'}</td>
                  <td>{eur(r.incomeCents / 100)}</td>
                  <td>{eur(r.expenseCents / 100)}</td>
                  <td>{eur(r.bookedAiCents / 100)}</td>
                  <td>
                    {r.priced ? eur(r.cost) : '—'}
                    {r.priced && (
                      <div className="mt-1 h-1 rounded-full bg-slate-200">
                        <div
                          className="bg-brand-600 h-full rounded-full"
                          style={{ width: (100 * r.cost) / max + '%' }}
                        />
                      </div>
                    )}
                  </td>
                  <td
                    className={
                      r.margin === null
                        ? 'text-slate-500'
                        : r.margin < 0
                          ? 'text-rose-700'
                          : 'font-semibold text-emerald-700'
                    }
                  >
                    {r.margin === null ? '—' : eur(r.margin)}
                  </td>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Card>
      {selected && (
        <Card>
          <CardHeader
            title={'Consommation · ' + selected.name}
            subtitle="Les entrées excluent les tokens de cache, détaillés séparément."
          />
          {selected.calls ? (
            <Table
              heads={[
                'Fonction',
                'Modèle',
                'Appels',
                'Entrées',
                'Sorties',
                'Cache lu',
                'Cache écrit',
                'Coût connu',
                'Sans compteurs',
                'Sans tarif ou change',
              ]}
            >
              {selected.usage.map((u, i) => (
                <tr key={i}>
                  <td>{u.feature}</td>
                  <td>
                    {u.model}
                    <span className="block text-xs text-slate-500">{u.provider}</span>
                  </td>
                  <td>{fmt(u.calls)}</td>
                  {[u.inputTokens, u.outputTokens, u.cacheRead, u.cacheWrite].map((n, j) => (
                    <td key={j}>{u.calls > u.missingUsage ? fmt(n) : '—'}</td>
                  ))}
                  <td>{u.calls > u.missingUsage + u.unpriced ? eur(u.costEur) : '—'}</td>
                  <td>{u.missingUsage}</td>
                  <td>{u.unpriced}</td>
                </tr>
              ))}
            </Table>
          ) : (
            <p className="text-sm text-slate-600">
              Aucun appel enregistré pour cette entreprise sur la période.
            </p>
          )}
        </Card>
      )}
    </>
  );
}
export function AdminAI({ revision }: { revision: number }) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(0);
  const [retry, setRetry] = useState(0);
  const key = [year, month, revision, retry].join('-');
  const [result, setResult] = useState<{ key: string; report?: Report; error?: string }>();
  const { report, error } = result?.key === key ? result : {};
  useEffect(() => {
    let active = true;
    api
      .get<Report>('/api/v1/admin/ai?year=' + year + '&month=' + month)
      .then((data) => {
        if (active) setResult({ key, report: data });
      })
      .catch((e) => {
        if (active) setResult({ key, error: userMessage(e) });
      });
    return () => {
      active = false;
    };
  }, [year, month, key]);
  const period = String(year) + (month ? '-' + String(month).padStart(2, '0') : '');
  return (
    <section className="space-y-4 tabular-nums">
      <div className="flex flex-wrap gap-3 text-sm font-medium">
        <label>
          Année
          <Select value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {Array.from({ length: 101 }, (_, i) => (
              <option key={i}>{2100 - i}</option>
            ))}
          </Select>
        </label>
        <label>
          Mois
          <Select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            <option value={0}>Toute l’année</option>
            {Array.from({ length: 12 }, (_, i) => (
              <option value={i + 1} key={i}>
                {new Date(year, i, 1).toLocaleString('fr-FR', { month: 'long' })}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {error ? (
        <ErrorState message={error} onRetry={() => setRetry(retry + 1)} />
      ) : report ? (
        <Results
          report={report}
          period={period}
          partialPeriod={
            !!report.trackingSince &&
            Date.parse(report.trackingSince) > Date.UTC(year, Math.max(0, month - 1), 1)
          }
        />
      ) : (
        <LoadingState />
      )}
    </section>
  );
}
