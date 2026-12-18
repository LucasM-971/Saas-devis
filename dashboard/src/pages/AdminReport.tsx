import { download } from '@/lib/adminCsv';
import { useEffect, useState, type FormEvent } from 'react';
import { api, userMessage } from '@/lib/api';
import { Card, CardHeader } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import { ErrorState, LoadingState } from '@/components/AsyncStates';
import { SearchInput } from '@/components/SearchInput';
import { Pagination, usePagination } from '@/components/Pagination';

const metrics = {
  signups: 'Inscriptions',
  conversations: 'Conversations',
  leads: 'Prospects',
  quotes: 'Devis',
  invoices: 'Factures',
};
type Metric = keyof typeof metrics;
type Month = Record<Metric | 'month', number>;
type Companies = { id: number; name: string }[];
const sources = { manual: 'Manuel', stripe: 'Stripe', bank: 'Banque', recurring: 'Récurrent' };
type Entry = {
  source: keyof typeof sources;
  receipt: string | null;
  companyId: number | null;
  id: number;
  date: string;
  kind: 'income' | 'expense';
  category: string;
  label: string;
  reference: string;
  amountCents: number;
  vatCents: number;
  cancelled: boolean;
};
type Report = { months: Month[]; entries: Entry[] };
const keys = Object.keys(metrics) as Metric[];
const months = Array.from({ length: 12 }, (_, i) =>
  new Date(2026, i, 1).toLocaleString('fr-FR', { month: 'long' }),
);
const money = (cents: number) =>
  (cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });
const decimal = (n: number) => (n / 100).toFixed(2).replace('.', ',');
const kinds = { income: 'Recette', expense: 'Dépense' };

function Stats({ rows, year }: { rows: Month[]; year: number }) {
  const [metric, setMetric] = useState<Metric>('signups');
  const peak = Math.max(1, ...rows.map((row) => row[metric]));
  const columns = ['Mois', ...Object.values(metrics)];
  const values = rows.map((row) => [months[row.month - 1], ...keys.map((k) => row[k])]);
  return (
    <>
      <Card>
        <CardHeader
          title="Activité mensuelle"
          subtitle="Créations sur la plateforme, toutes entreprises confondues. Choisissez un indicateur."
          action={
            <Button variant="secondary" onClick={() => download('activite-' + year, [columns, ...values])}>
              Exporter en CSV
            </Button>
          }
        />
        <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
          {keys.map((k) => (
            <button
              key={k}
              aria-pressed={metric === k}
              onClick={() => setMetric(k)}
              className="aria-pressed:border-brand-500 aria-pressed:bg-brand-50 aria-pressed:text-brand-700 rounded-xl border border-slate-200 p-3 text-left text-xs text-slate-600 hover:bg-slate-50"
            >
              {metrics[k]}
              <strong className="mt-1 block text-xl">
                {rows.reduce((n, r) => n + r[k], 0).toLocaleString('fr-FR')}
              </strong>
            </button>
          ))}
        </div>
        <div className="mt-8 grid grid-cols-12 gap-1 sm:gap-3" aria-label={metrics[metric]}>
          {rows.map((row) => (
            <div key={row.month} className="text-center text-[10px] sm:text-xs">
              <div className="flex h-44 items-end justify-center border-b border-slate-200 bg-slate-50 pt-6">
                <div
                  className="bg-brand-600 relative w-3/4 max-w-12 rounded-t"
                  style={{ height: (row[metric] / peak) * 100 + '%' }}
                >
                  <span className="absolute -top-5 left-1/2 -translate-x-1/2 font-medium">
                    {row[metric].toLocaleString('fr', { notation: 'compact' })}
                  </span>
                </div>
              </div>
              <span className="mt-2 block text-slate-500">{months[row.month - 1].slice(0, 3)}</span>
            </div>
          ))}
        </div>
      </Card>
      <Card padded={false} className="overflow-x-auto">
        <table className="w-full text-right text-sm [&_td]:px-4 [&_td]:py-3 [&_th]:p-4">
          <thead className="bg-slate-50 text-xs text-slate-600">
            <tr>
              {columns.map((c) => (
                <th key={c} className="first:text-left">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {values.map((row) => (
              <tr key={row[0]}>
                {row.map((v, i) => (
                  <td key={i} className="first:text-left first:capitalize">
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </>
  );
}

function Ledger({
  entries,
  year,
  reload,
  companies,
}: {
  companies: Companies;
  entries: Entry[];
  year: number;
  reload: () => void;
}) {
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const filtered = entries.filter(
    (e) =>
      (!month || e.date.slice(5, 7) === month) &&
      [e.label, e.category, e.reference, kinds[e.kind]].some((s) =>
        s.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  const pager = usePagination(filtered, 20, month + '|' + search);
  const total = (kind: Entry['kind'], field: 'amountCents' | 'vatCents') =>
    filtered.reduce((sum, e) => sum + (!e.cancelled && e.kind === kind ? e[field] : 0), 0);
  const income = total('income', 'amountCents'),
    expense = total('expense', 'amountCents');
  const totals = {
    'Recettes TTC': income,
    'Dépenses TTC': expense,
    'Solde TTC': income - expense,
    'TVA sur recettes': total('income', 'vatCents'),
    'TVA sur dépenses': total('expense', 'vatCents'),
  };
  async function save(path: string, body: unknown) {
    setBusy(true);
    setError('');
    try {
      await api.post('/api/v1/admin/entries' + path, body);
      setAdding(false);
      setSearch('');
      setMonth('');
      reload();
    } catch (err) {
      setError(userMessage(err));
    } finally {
      setBusy(false);
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const read = (key: string) => String(form.get(key) ?? '').trim();
    const amountCents = Math.round(Number(read('amount')) * 100);
    const vatCents = Math.round(Number(read('vat')) * 100);
    if (vatCents > amountCents) return setError('La TVA ne peut pas dépasser le montant TTC.');
    void save('', {
      date: read('date'),
      companyId: Number(read('companyId')) || null,
      kind: read('kind'),
      label: read('label'),
      category: read('category'),
      reference: read('reference'),
      amountCents,
      vatCents,
    });
  }
  function exportRows() {
    download('journal-' + year, [
      [
        'N°',
        'Source',
        'Entreprise',
        'Justificatif',
        'Date',
        'Type',
        'Catégorie',
        'Libellé',
        'Référence',
        'HT (€)',
        'TVA (€)',
        'TTC (€)',
        'État',
      ],
      ...filtered.map((e) => [
        e.id,
        sources[e.source],
        companies.find((c) => c.id === e.companyId)?.name ?? '',
        e.receipt ?? '',
        e.date,
        kinds[e.kind],
        e.category,
        e.label,
        e.reference,
        decimal(e.amountCents - e.vatCents),
        decimal(e.vatCents),
        decimal(e.amountCents),
        e.cancelled ? 'Annulée' : 'Validée',
      ]),
    ]);
  }
  return (
    <>
      <Card>
        <CardHeader
          title="Journal de trésorerie"
          subtitle="Saisie manuelle des flux de la plateforme en euros. Les factures des clients et le MRR estimé sont exclus."
          action={
            <Button
              disabled={busy}
              onClick={() => {
                setAdding(!adding);
                setError('');
              }}
            >
              {adding ? 'Fermer' : 'Nouvelle opération'}
            </Button>
          }
        />
        {adding && (
          <form
            onSubmit={submit}
            className="mb-5 grid items-end gap-3 border-b border-slate-200 pb-5 text-sm sm:grid-cols-2 xl:grid-cols-4 [&_label]:grid [&_label]:gap-1"
          >
            <label>
              Type
              <Select name="kind">
                {Object.entries(kinds).map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </Select>
            </label>
            <label>
              Date
              <Input
                name="date"
                type="date"
                required
                min={year + '-01-01'}
                max={year + '-12-31'}
                defaultValue={
                  year === new Date().getFullYear() ? new Date().toLocaleDateString('sv-SE') : year + '-01-01'
                }
              />
            </label>
            <label>
              Libellé
              <Input name="label" required maxLength={160} />
            </label>
            <label>
              Catégorie
              <Input name="category" required maxLength={60} placeholder="Ex. Hébergement" />
            </label>
            <label>
              Référence (facultatif)
              <Input name="reference" maxLength={100} />
            </label>
            <label>
              Montant TTC (€)
              <Input type="number" step="0.01" min="0.01" name="amount" required />
            </label>
            <label>
              Dont TVA (€)
              <Input type="number" step="0.01" min="0" name="vat" defaultValue="0" required />
            </label>
            <label>
              Entreprise
              <Select name="companyId">
                <option value="">Non affectée</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </label>
            <Button type="submit" loading={busy}>
              Enregistrer
            </Button>
          </form>
        )}
        {error && (
          <p role="alert" className="mb-3 text-sm text-rose-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Select aria-label="Mois" value={month} onChange={(e) => setMonth(e.target.value)}>
            <option value="">Tous les mois</option>
            {months.map((m, i) => (
              <option key={m} value={String(i + 1).padStart(2, '0')}>
                {m}
              </option>
            ))}
          </Select>
          <SearchInput value={search} onChange={setSearch} placeholder="Libellé, type, catégorie…" />
          <Button variant="secondary" disabled={!filtered.length} onClick={exportRows}>
            Exporter en CSV
          </Button>
        </div>
        <dl className="my-5 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
          {Object.entries(totals).map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-slate-500">{k}</dt>
              <dd className="mt-1 text-lg font-semibold [overflow-wrap:anywhere]">{money(v)}</dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-slate-500">
          Les totaux suivent les filtres et excluent les opérations annulées. Le CSV conserve leur historique.
        </p>
      </Card>
      <Card padded={false}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm [&_td]:p-4 [&_th]:p-4">
            <thead className="bg-slate-50 text-xs text-slate-600">
              <tr>
                {['Date', 'Opération', 'Catégorie', 'TVA', 'TTC', 'Entreprise', 'Justificatif', 'État'].map(
                  (c) => (
                    <th key={c}>{c}</th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pager.pageItems.map((e) => (
                <tr key={e.id} className={e.cancelled ? 'text-slate-500 line-through' : ''}>
                  <td>{e.date.split('-').reverse().join('/')}</td>
                  <td className="max-w-80 min-w-40 break-words">
                    {e.label}
                    <div className="text-xs text-slate-500">
                      {sources[e.source]} · {kinds[e.kind]} · #{e.id} {e.reference}
                    </div>
                  </td>
                  <td>{e.category}</td>
                  <td>{money(e.vatCents)}</td>
                  <td className={e.kind === 'income' ? 'text-emerald-700' : 'text-rose-700'}>
                    {money(e.kind === 'income' ? e.amountCents : -e.amountCents)}
                  </td>
                  <td className="min-w-44">
                    <Select
                      aria-label={'Entreprise de ' + e.label}
                      disabled={busy || adding || e.cancelled || e.source === 'stripe'}
                      value={e.companyId ?? ''}
                      onChange={(ev) =>
                        void save('/' + e.id + '/company', { companyId: Number(ev.target.value) || null })
                      }
                    >
                      <option value="">Non affectée</option>
                      {companies.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </Select>
                  </td>
                  <td>
                    {e.receipt ? (
                      <Button
                        variant="secondary"
                        title={e.receipt}
                        onClick={() =>
                          api
                            .download('/api/v1/admin/entries/' + e.id + '/receipt', e.receipt!)
                            .catch((err) => setError(userMessage(err)))
                        }
                      >
                        Télécharger
                      </Button>
                    ) : (
                      <label className="text-brand-700 block cursor-pointer whitespace-nowrap focus-within:ring-2">
                        Joindre un fichier
                        <input
                          className="sr-only"
                          type="file"
                          accept=".pdf,.jpeg,.jpg,.png"
                          disabled={busy || adding || e.cancelled}
                          onChange={async (ev) => {
                            const f = ev.target.files?.[0];
                            ev.target.value = '';
                            if (!f) return;
                            if (f.size > 4 * 1024 * 1024) return setError('Maximum 4 Mio.');
                            setBusy(true);
                            try {
                              await api.upload('/api/v1/admin/entries/' + e.id + '/receipt', f);
                              reload();
                            } catch (err) {
                              setError(userMessage(err));
                            } finally {
                              setBusy(false);
                            }
                          }}
                        />
                        <span className="block text-xs text-slate-500">PDF, JPEG, PNG · 4 Mio</span>
                      </label>
                    )}
                  </td>
                  <td>
                    {e.cancelled ? (
                      'Annulée'
                    ) : (
                      <Button
                        variant="secondary"
                        disabled={busy || adding}
                        onClick={() => {
                          if (
                            window.confirm(
                              'Annuler définitivement cette opération de ' +
                                money(e.amountCents) +
                                ' (« ' +
                                e.label +
                                ' ») ?',
                            )
                          )
                            void save('/' + e.id + '/cancel', {});
                        }}
                      >
                        Annuler
                      </Button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!filtered.length && (
          <p className="p-6 text-center text-sm text-slate-500">Aucune opération pour cette sélection.</p>
        )}
        <Pagination
          page={pager.page}
          pageSize={pager.pageSize}
          pageCount={pager.pageCount}
          total={pager.total}
          onPageChange={pager.setPage}
          noun="opérations"
        />
      </Card>
    </>
  );
}

export function AdminReport({
  ledger,
  revision,
  companies,
}: {
  companies: Companies;
  ledger: boolean;
  revision: number;
}) {
  const [year, setYear] = useState(new Date().getFullYear());
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  function reload() {
    setError('');
    setReport(null);
    setVersion((v) => v + 1);
  }
  useEffect(() => {
    let active = true;
    api
      .get<Report>('/api/v1/admin/report?year=' + year)
      .then((result) => {
        if (active) {
          setReport(result);
          setError('');
        }
      })
      .catch((e) => {
        if (active) setError(userMessage(e));
      });
    return () => {
      active = false;
    };
  }, [year, revision, version]);
  return (
    <section className="space-y-4 tabular-nums">
      <label className="flex items-center gap-3 text-sm font-medium">
        Année
        <Select
          value={year}
          onChange={(e) => {
            setYear(Number(e.target.value));
            reload();
          }}
        >
          {Array.from({ length: 101 }, (_, i) => (
            <option key={i}>{2100 - i}</option>
          ))}
        </Select>
      </label>
      {error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !report ? (
        <LoadingState />
      ) : ledger ? (
        <Ledger companies={companies} entries={report.entries} year={year} reload={reload} />
      ) : (
        <Stats rows={report.months} year={year} />
      )}
    </section>
  );
}
