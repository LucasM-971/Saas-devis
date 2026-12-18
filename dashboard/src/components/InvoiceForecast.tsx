import { ModalPresence } from '@/components/ui/ModalPresence';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, ChevronRight, CircleCheck, FileCheck2, Inbox, Maximize2 } from '@/lib/icons';
import { Card } from '@/components/ui/Card';
import { DocumentStats } from '@/components/DocumentStats';
import { StatsChart } from '@/components/StatsChart';
import { amountDue, collectionEntries, monthlyCollections } from '@/lib/invoices';
import { formatCurrency } from '@/lib/format';
import type { Invoice, Quote } from '@/types';

const periods = [
  ['30', '30 jours'],
  ['90', '90 jours'],
  ['year', '12 mois'],
] as const;
type Period = (typeof periods)[number][0];
const iso = (date: Date) => date.toISOString().slice(0, 10);

function collectionSeries(invoices: Invoice[], today: string, period: Period): [string, number][] {
  if (period === 'year') return monthlyCollections(invoices, today).map((m) => [m.month, m.amount]);
  const start = Date.parse(today) - (Number(period) - 1) * 86400000;
  const length = period === '30' ? 10 : 7;
  const sums = new Map<string, number>();
  for (let day = start; day <= Date.parse(today); day += 86400000) {
    sums.set(iso(new Date(day)).slice(0, length), 0);
  }
  for (const invoice of invoices) {
    for (const entry of collectionEntries(invoice)) {
      if (entry.paidOn > today || Date.parse(entry.paidOn) < start) continue;
      const key = entry.paidOn.slice(0, length);
      sums.set(key, (sums.get(key) ?? 0) + entry.amount);
    }
  }
  return [...sums];
}

function deadlines(invoices: Invoice[], today: string) {
  const limit = new Date(today);
  limit.setUTCDate(1);
  limit.setUTCMonth(limit.getUTCMonth() + 6);
  const sums = new Map<string, number>();
  for (const invoice of invoices) {
    const due = amountDue(invoice);
    if (due <= 0) continue;
    const key = !invoice.dueOn
      ? 'z'
      : invoice.dueOn < today
        ? '!'
        : invoice.dueOn >= iso(limit)
          ? 'x'
          : invoice.dueOn.slice(0, 7);
    sums.set(key, (sums.get(key) ?? 0) + due);
  }
  return [...sums]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, amount]) => ({
      key,
      amount,
      label:
        key === '!'
          ? 'En retard'
          : key === 'z'
            ? 'Sans date'
            : key === 'x'
              ? 'Plus tard'
              : new Date(key + '-01T12:00:00').toLocaleDateString('fr-FR', {
                  month: 'long',
                  year: 'numeric',
                }),
    }));
}

type Props = { invoices: Invoice[]; quotes: Quote[]; pending: number; ready: number };

export function InvoiceForecast({ invoices, quotes, pending, ready }: Props) {
  const [period, setPeriod] = useState<Period>('year');
  const [open, setOpen] = useState(false);
  const now = new Date();
  const today = iso(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())));
  const buckets = collectionSeries(invoices, today, period);
  const total = buckets.reduce((sum, [, amount]) => sum + amount, 0);
  const rows = deadlines(invoices, today);
  const max = Math.max(1, ...rows.map((row) => row.amount));

  return (
    <div className="mt-4 grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <Card className="min-w-0 max-sm:p-4">
        <div data-tour="collections" className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium text-slate-600">Encaissements</h2>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 tabular-nums sm:text-3xl">
              {formatCurrency(total)}
            </p>
          </div>
          <div
            role="group"
            aria-label="Période des encaissements"
            className="rounded-card flex bg-slate-100 p-1 max-sm:w-full"
          >
            {periods.map(([id, text]) => (
              <button
                type="button"
                key={id}
                aria-pressed={period === id}
                onClick={() => setPeriod(id)}
                className={`min-h-9 flex-1 cursor-pointer rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-colors ${period === id ? 'text-slate-900 bg-white shadow-sm' : 'hover:text-slate-900 text-slate-600'}`}
              >
                {text}
              </button>
            ))}
          </div>
        </div>
        {total > 0 ? (
          <StatsChart
            key={period}
            chart="barres"
            unit="currency"
            label="Encaissements"
            segments={[]}
            buckets={buckets}
          />
        ) : (
          <div className="grid min-h-40 place-items-center rounded-lg border border-dashed border-slate-200 bg-slate-50/60 p-4 text-center text-sm text-slate-500 sm:min-h-[245px]">
            Aucun encaissement sur cette période
          </div>
        )}
        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <span className="text-xs text-slate-500">
            Par {period === '30' ? 'jour' : 'mois'} · TTC
          </span>
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-haspopup="dialog"
            className="text-slate-900 hover:bg-brand-50 flex min-h-9 cursor-pointer items-center gap-2 rounded-lg px-2 text-sm font-medium"
          >
            Voir le détail <Maximize2 className="size-3.5" aria-hidden />
          </button>
        </div>
      </Card>
      <Card
        padded={false}
        className="grid min-w-0 divide-y divide-slate-100 md:grid-cols-2 md:divide-x md:divide-y-0 xl:flex xl:flex-col xl:divide-x-0 xl:divide-y"
      >
        <section className="p-4 sm:p-5">
          <h2 className="mb-2 text-base font-semibold text-slate-900">À traiter</h2>
          {[
            {
              status: 'pret',
              label: 'Devis à valider',
              count: ready,
              Icon: FileCheck2,
              tone: 'text-slate-900 bg-brand-50',
            },
            {
              status: 'en_attente',
              label: 'Demandes en attente',
              count: pending,
              Icon: Inbox,
              tone: 'text-amber-700 bg-amber-50',
            },
          ].map(({ status, label, count, Icon, tone }) => (
            <Link
              key={status}
              to={`/dashboard/quotes?status=${status}`}
              className="-mx-2 flex items-center gap-2.5 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              <span className={`rounded-card grid size-8 shrink-0 place-items-center ${tone}`}>
                <Icon className="size-4" aria-hidden />
              </span>
              {label}
              <strong className="ml-auto font-semibold text-slate-950 tabular-nums">{count}</strong>
              <ChevronRight className="size-4 text-slate-400" aria-hidden />
            </Link>
          ))}
        </section>
        <section className="flex min-w-0 flex-1 flex-col p-4 sm:p-5">
          <h2 className="text-base font-semibold text-slate-900">Échéances de paiement</h2>
          {rows.length ? (
            <ul className="my-4 max-h-36 space-y-3 overflow-auto">
              {rows.map((row) => (
                <li key={row.key}>
                  <div className="mb-1.5 flex flex-wrap justify-between gap-1 text-sm">
                    <span
                      className={
                        row.key === '!'
                          ? 'font-medium text-amber-800'
                          : 'text-slate-600 first-letter:uppercase'
                      }
                    >
                      {row.label}
                    </span>
                    <span className="font-medium tabular-nums">{formatCurrency(row.amount)}</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${row.key === '!' ? 'bg-amber-500' : 'bg-teal-600'}`}
                      style={{ width: (row.amount / max) * 100 + '%' }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="my-auto flex items-center gap-2 py-4 text-sm text-slate-500">
              <CircleCheck className="size-4 text-teal-600" />
              Aucune facture à encaisser
            </p>
          )}
          <Link
            to="/dashboard/invoices"
            className="text-slate-900 hover:text-slate-900 mt-auto flex min-h-9 items-center gap-1 text-sm font-medium"
          >
            Voir les factures <ArrowRight className="size-4" aria-hidden />
          </Link>
        </section>
      </Card>
      <ModalPresence>
        {open && (
          <DocumentStats
            kind="invoices"
            invoices={invoices}
            quotes={quotes}
            initialMetric={4}
            initialPeriod={period}
            open
            onClose={() => setOpen(false)}
          />
        )}
      </ModalPresence>
    </div>
  );
}
