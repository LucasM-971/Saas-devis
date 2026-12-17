import { formatCurrency } from '@/lib/format';
import { computeQuoteTotals } from '@/lib/quote-math';
import type { Quote } from '@/types';

type Props =
  { quotes: Quote[]; rows?: never } | { rows: { quote: Quote; total: number }[]; quotes?: never };

export function documentTotals({ quotes, rows }: Props) {
  const documents =
    rows ?? quotes.map((quote) => ({ quote, total: computeQuoteTotals(quote).total }));
  const clients = new Set<string>();
  let cents = 0;
  for (const { quote, total } of documents) {
    const name = quote.clientName.trim().replace(/\s+/g, ' ').toLowerCase();
    if (name) clients.add(name);
    cents += Math.round(total * 100);
  }

  return {
    count: documents.length,
    clients: clients.size + (clients.size > 1 ? ' clients' : ' client'),
    amount: formatCurrency(cents / 100),
  };
}

export function HeaderTotal({ children }: { children: React.ReactNode }) {
  return (
    <span className="mt-0.5 block text-sm font-semibold text-slate-900 tabular-nums">
      {children}
    </span>
  );
}
