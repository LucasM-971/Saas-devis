import { useMemo, useState } from 'react';
import { CalendarDays, ChartColumn, ChartLine, ChartPie, Table2, Inbox } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { StatsChart } from './StatsChart';
import { Pagination, usePagination } from './Pagination';
import { computeQuoteTotals } from '@/lib/quote-math';
import { STATUS_META } from '@/lib/quote-status';
import {
  amountDue,
  billingByQuote,
  netAmount,
  collectionEntries,
  isOverdue,
  METHOD_LABEL,
} from '@/lib/invoices';
import { formatCurrency, formatPercent } from '@/lib/format';
import { cn } from '@/lib/cn';
import type { Invoice, Quote } from '@/types';

type Props = {
  kind: 'quotes' | 'invoices';
  quotes: Quote[];
  invoices?: Invoice[];
  open: boolean;
  onClose: () => void;
  initialMetric?: number;
  initialPeriod?: '30' | '90' | 'year';
};
type Row = {
  id: string;
  date: string;
  reference: string;
  clientName: string;
  amount: number;
  status: string;
  accepted?: boolean;
};
type Metric = { label: string; unit: 'currency' | 'count' | 'percent'; rows: Row[]; basis: string };
const periods = [
  ['30', '30 jours'],
  ['90', '90 jours'],
  ['year', '12 mois'],
  ['all', 'Tout'],
  ['custom', 'Sur mesure'],
] as const;
const views = [
  ['barres', 'Barres', ChartColumn],
  ['ligne', 'Ligne', ChartLine],
  ['camembert', 'Camembert', ChartPie],
  ['tableau', 'Tableau', Table2],
] as const;
const dateFormat = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const displayDate = (key: string) => dateFormat.format(new Date(key));
const iso = (date: Date) => date.toISOString().slice(0, 10);
const localDate = (date: Date) =>
  iso(new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())));
const empty: Invoice[] = [];
const PAGE_SIZES = [5, 10, 20] as const;
const sum = (rows: Row[]) => rows.reduce((n, r) => n + Math.round(r.amount * 100), 0) / 100;
function value(rows: Row[], unit: Metric['unit']) {
  if (unit === 'currency') return formatCurrency(sum(rows));
  if (unit === 'count') return rows.length.toLocaleString('fr-FR');
  return rows.length ? formatPercent(rows.filter((r) => r.accepted).length / rows.length) : '—';
}

function getMetrics(
  kind: Props['kind'],
  quotes: Quote[],
  invoices: Invoice[],
  from: string,
  to: string,
): Metric[] {
  const within = (date: string) => date >= from && (!to || date <= to);
  const documents = quotes.filter((q) => within(localDate(new Date(q.createdAt))));
  const basis = 'Date de création du devis';
  if (kind === 'quotes') {
    const rows = documents.map((q) => ({
      id: q.id,
      reference: q.reference,
      clientName: q.clientName,
      date: localDate(new Date(q.createdAt)),
      status: STATUS_META[q.status].label,
      amount: computeQuoteTotals(q).total,
      accepted: q.status === 'accepte',
    }));
    return [
      { label: 'Total devis', unit: 'count', rows, basis },
      {
        label: 'En attente',
        unit: 'count',
        rows: rows.filter((_, i) => documents[i].status === 'en_attente'),
        basis,
      },
      {
        label: 'Montant en cours',
        unit: 'currency',
        rows: rows.filter((_, i) => ['en_attente', 'pret', 'envoye'].includes(documents[i].status)),
        basis,
      },
      {
        label: 'Taux d’acceptation',
        unit: 'percent',
        rows: rows.filter((_, i) => ['accepte', 'refuse'].includes(documents[i].status)),
        basis: 'Devis acceptés parmi les décisions, par date de création',
      },
    ];
  }
  const signed = billingByQuote(documents, invoices).map(({ quote, total, remaining }) => ({
    id: quote.id,
    reference: quote.reference,
    clientName: quote.clientName,
    date: localDate(new Date(quote.createdAt)),
    amount: total,
    remaining,
    status: remaining === 0 ? 'Facturé' : remaining === total ? 'À facturer' : 'Partiel',
  }));
  const billed: Row[] = [],
    pending: Row[] = [],
    payments: Row[] = [];
  for (const inv of invoices) {
    if (inv.kind === 'avoir') continue;
    const base = { id: inv.id, reference: inv.reference, clientName: inv.clientName };
    if (inv.status !== 'annulee' && within(inv.issuedOn)) {
      const row = {
        ...base,
        date: inv.issuedOn,
        amount: netAmount(inv),
        status:
          inv.status === 'payee'
            ? 'Payée'
            : isOverdue(inv)
              ? 'En retard'
              : inv.partiallyPaid
                ? 'Partielle'
                : 'À encaisser',
      };
      billed.push(row);
      const due = amountDue(inv);
      if (due > 0) pending.push({ ...row, amount: due });
    }
    const entries = collectionEntries(inv);
    for (const entry of entries)
      if (within(entry.paidOn))
        payments.push({
          ...base,
          id: inv.id + '-' + entry.id,
          date: entry.paidOn,
          status: entry.method ? METHOD_LABEL[entry.method] : 'Non renseigné',
          amount: entry.amount,
        });
  }
  return [
    { label: 'CA signé', unit: 'currency', rows: signed, basis },
    { label: 'Facturé', unit: 'currency', rows: billed, basis: 'Date d’émission · Avoirs déduits' },
    {
      label: 'À encaisser',
      unit: 'currency',
      rows: pending,
      basis: 'Solde actuel par date d’émission',
    },
    {
      label: 'Reste à facturer',
      unit: 'currency',
      rows: signed.filter((r) => r.remaining > 0).map((r) => ({ ...r, amount: r.remaining })),
      basis,
    },
    { label: 'Encaissements', unit: 'currency', rows: payments, basis: 'Date de paiement' },
  ];
}

function series(rows: Row[], unit: Metric['unit'], from: string, to: string) {
  const first = from || rows.at(-1)?.date || '';
  const last = to || rows[0]?.date || '';
  const daily = Date.parse(last) - Date.parse(first) < 32 * 86400000;
  const length = daily ? 10 : 7;
  const groups = new Map<string, number>(),
    decisions = new Map<string, number>(),
    split = new Map<string, number>();
  if (rows.length && first && last) {
    const cursor = new Date(daily ? first : first.slice(0, 7) + '-01');
    while (cursor.getTime() <= Date.parse(last)) {
      const key = iso(cursor).slice(0, length);
      if (unit !== 'percent') groups.set(key, 0);
      if (daily) cursor.setUTCDate(cursor.getUTCDate() + 1);
      else cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
  }
  for (const row of rows) {
    const key = row.date.slice(0, length);
    const count = unit === 'currency' ? row.amount : 1;
    split.set(row.status, (split.get(row.status) ?? 0) + count);
    decisions.set(key, (decisions.get(key) ?? 0) + 1);
    groups.set(key, (groups.get(key) ?? 0) + (unit === 'percent' ? Number(row.accepted) : count));
  }
  if (unit === 'percent')
    for (const [key, n] of groups) groups.set(key, (n * 100) / decisions.get(key)!);
  return { buckets: [...groups].sort(([a], [b]) => a.localeCompare(b)), segments: [...split] };
}

export function DocumentStats({
  kind,
  quotes,
  invoices = empty,
  open,
  onClose,
  initialMetric = 0,
  initialPeriod,
}: Props) {
  const [period, setPeriod] = useState<(typeof periods)[number][0]>(
    initialPeriod ?? (initialMetric === 4 ? 'year' : 'all'),
  );
  const [metric, setMetric] = useState(initialMetric);
  const [chart, setChart] = useState<(typeof views)[number][0]>('barres');
  const today = localDate(new Date());
  const start = new Date(today);
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - 11);
  const [customFrom, setFrom] = useState(iso(start));
  const [customTo, setTo] = useState(today);
  const from =
    period === 'all'
      ? ''
      : period === 'custom'
        ? customFrom
        : period === 'year'
          ? iso(start)
          : iso(new Date(Date.parse(today) - (Number(period) - 1) * 86400000));
  const to = period === 'all' ? '' : period === 'custom' ? customTo : today;
  const invalid = period === 'custom' && (!from || !to || from > to);
  const metrics = useMemo(
    () => getMetrics(kind, quotes, invoices, from, to),
    [kind, quotes, invoices, from, to],
  );
  const active = metrics[metric];
  const rows = useMemo(
    () => [...active.rows].sort((a, b) => b.date.localeCompare(a.date)),
    [active],
  );
  const [pageSize, setPageSize] = useState<number>(10);
  const pager = usePagination(rows, pageSize, `${metric}-${period}-${from}-${to}`);
  const data = useMemo(() => series(rows, active.unit, from, to), [rows, active.unit, from, to]);
  const first = from || rows.at(-1)?.date;
  const last = to || rows[0]?.date;
  const range =
    first && last && !invalid
      ? first === last
        ? displayDate(first)
        : displayDate(first) + ' – ' + displayDate(last)
      : '';
  const payments = kind === 'invoices' && metric === 4;
  const splitLabel = payments ? 'Répartition par mode de paiement' : 'Répartition par statut';
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="stats"
      title={kind === 'quotes' ? 'Statistiques des devis' : 'Statistiques des factures'}
    >
      <div className="space-y-5 tabular-nums">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            role="group"
            aria-label="Période"
            className="flex w-full items-center justify-between rounded-xl bg-slate-100 p-1 sm:w-auto"
          >
            {periods.map(([id, text]) => (
              <button
                type="button"
                key={id}
                aria-pressed={id === period}
                onClick={() => setPeriod(id)}
                className={cn(
                  'min-h-9 rounded-lg px-1 text-xs font-medium sm:px-3 sm:text-sm',
                  period === id
                    ? 'text-brand-700 bg-white shadow-sm'
                    : 'hover:text-brand-600 text-slate-600',
                )}
              >
                {text}
              </button>
            ))}
          </div>
          {period === 'custom' ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <label>
                Du{' '}
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setFrom(e.target.value)}
                  className="rounded-lg border border-slate-200 p-2"
                />
              </label>
              <label>
                au{' '}
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setTo(e.target.value)}
                  className="rounded-lg border border-slate-200 p-2"
                />
              </label>
            </div>
          ) : (
            range && (
              <span className="flex items-center gap-2 text-xs text-slate-600 sm:text-sm">
                <CalendarDays className="size-4" />
                {range}
              </span>
            )
          )}
        </div>
        {invalid ? (
          <p role="alert" className="text-sm text-rose-700">
            Choisissez une date de début et une date de fin dans l’ordre chronologique.
          </p>
        ) : (
          <>
            <div
              role="group"
              aria-label="Indicateur"
              className={cn(
                'grid grid-cols-2 gap-2',
                kind === 'quotes' ? 'md:grid-cols-4' : 'md:grid-cols-5',
              )}
            >
              {metrics.map((item, index) => (
                <button
                  type="button"
                  key={item.label}
                  aria-pressed={metric === index}
                  onClick={() => setMetric(index)}
                  className={cn(
                    'min-w-0 rounded-xl border p-3 text-left transition-colors lg:px-4 lg:py-3.5',
                    metric === index
                      ? 'border-brand-600 bg-brand-600 text-white'
                      : 'hover:border-brand-300 hover:bg-brand-50/50 border-slate-200',
                    index === 4 &&
                      'col-span-2 flex items-center justify-between md:col-span-1 md:block',
                  )}
                >
                  <span
                    className={cn(
                      'block text-xs font-medium lg:text-sm',
                      metric === index ? 'text-brand-100' : 'text-slate-600',
                    )}
                  >
                    {item.label}
                  </span>
                  <strong className="mt-1 block text-base font-semibold tracking-tight [overflow-wrap:anywhere] lg:text-xl">
                    {value(item.rows, item.unit)}
                  </strong>
                </button>
              ))}
            </div>
            <section>
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-semibold tracking-tight">{active.label}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {chart === 'camembert' ? splitLabel : active.basis}
                    {active.unit === 'currency' ? ' · TTC' : ''}
                  </p>
                </div>
                <div
                  role="group"
                  aria-label="Affichage"
                  className="flex rounded-xl border border-slate-200 p-1"
                >
                  {views.map(([id, text, Icon]) => (
                    <button
                      type="button"
                      key={id}
                      title={text}
                      aria-label={text}
                      aria-pressed={chart === id}
                      onClick={() => setChart(id)}
                      className={cn(
                        'flex min-h-9 items-center gap-2 rounded-lg px-3 text-xs font-medium',
                        chart === id
                          ? 'bg-brand-50 text-brand-700'
                          : 'text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      <Icon className="size-4" />
                      <span className={chart === id ? '' : 'hidden sm:inline'}>{text}</span>
                    </button>
                  ))}
                </div>
              </div>
              {rows.length ? (
                <StatsChart
                  key={metric + period + chart + from + to}
                  chart={chart}
                  unit={active.unit}
                  label={active.label}
                  {...data}
                />
              ) : (
                <div className="flex h-56 flex-col items-center justify-center gap-2 rounded-xl bg-slate-50 text-sm text-slate-600">
                  <Inbox className="size-7 text-slate-400" />
                  Aucune donnée pour cette sélection.
                  {period !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setPeriod('all')}
                      className="text-brand-600 font-medium"
                    >
                      Voir toute la période
                    </button>
                  )}
                </div>
              )}
            </section>
            <section className="border-t border-slate-200 pt-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">
                  Détail{' '}
                  <span className="ml-1 rounded-md bg-slate-100 px-2 py-1 text-xs font-medium text-slate-600">
                    {rows.length}
                  </span>
                </h3>
                <div className="flex flex-wrap items-center gap-4">
                  <div
                    role="group"
                    aria-label="Lignes par page"
                    className="flex items-center gap-1 text-xs text-slate-600"
                  >
                    <span className="mr-1">Afficher</span>
                    {PAGE_SIZES.map((n) => (
                      <button
                        type="button"
                        key={n}
                        aria-pressed={pageSize === n}
                        onClick={() => {
                          setPageSize(n);
                          pager.setPage(1);
                        }}
                        className={cn(
                          'min-h-8 min-w-8 rounded-lg px-2 font-medium',
                          pageSize === n
                            ? 'bg-brand-50 text-brand-700'
                            : 'text-slate-600 hover:bg-slate-50',
                        )}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <p className="text-sm text-slate-600">
                    Total TTC{' '}
                    <strong className="ml-2 text-base font-semibold text-slate-900">
                      {formatCurrency(sum(rows))}
                    </strong>
                  </p>
                </div>
              </div>
              <div className="overflow-hidden rounded-xl border border-slate-200">
                <table className="w-full text-left text-sm">
                  <thead className="bg-slate-50 text-xs text-slate-600">
                    <tr>
                      {[
                        'Date',
                        'Référence',
                        'Client',
                        payments ? 'Mode de paiement' : 'Statut',
                        'Montant TTC',
                      ].map((name, i) => (
                        <th
                          key={name}
                          className={cn(
                            'px-4 py-2.5 font-medium',
                            i === 4 && 'text-right',
                            i !== 2 && i !== 4 && 'hidden sm:table-cell',
                          )}
                        >
                          {name}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pager.pageItems.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="hidden px-4 py-3 whitespace-nowrap text-slate-600 sm:table-cell">
                          {displayDate(row.date)}
                        </td>
                        <td className="hidden px-4 py-3 text-slate-600 sm:table-cell">
                          {row.reference}
                        </td>
                        <td className="px-4 py-3 font-medium [overflow-wrap:anywhere]">
                          {row.clientName}
                          <span className="mt-1 block text-xs font-normal text-slate-500 sm:hidden">
                            {row.reference} · {displayDate(row.date)}
                          </span>
                        </td>
                        <td className="hidden px-4 py-3 text-slate-600 sm:table-cell">
                          {row.status}
                        </td>
                        <td className="px-4 py-3 text-right font-medium whitespace-nowrap">
                          {formatCurrency(row.amount)}
                          <span className="mt-1 block text-xs font-normal text-slate-500 sm:hidden">
                            {row.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <Pagination
                  page={pager.page}
                  pageCount={pager.pageCount}
                  total={pager.total}
                  pageSize={pageSize}
                  onPageChange={pager.setPage}
                  noun="lignes"
                />
              </div>
            </section>
          </>
        )}
      </div>
    </Modal>
  );
}
