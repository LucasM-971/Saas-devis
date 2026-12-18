import { formatCurrency } from '@/lib/format';
import type { Offer } from '@/types';

import { OFFER_LABELS } from '@/lib/quote-math';

export function OfferPicker({
  value,
  prices,
  onChange,
  disabled,
}: {
  value: Offer;
  prices: Record<Offer, number>;
  onChange: (choice: Offer) => void;
  disabled?: boolean;
}) {
  return (
    <div role="group" aria-label="Formules TTC" className="mt-2 grid gap-2 sm:grid-cols-3">
      {(['economy', 'standard', 'premium'] as const).map((key) => (
        <button
          key={key}
          type="button"
          aria-pressed={key === value}
          disabled={disabled}
          onClick={() => onChange(key)}
          className="aria-pressed:border-brand-600 aria-pressed:bg-brand-50 aria-pressed:text-slate-900 flex flex-wrap items-baseline justify-between gap-1 rounded-xl border border-slate-200 px-3 py-2 text-left text-sm text-slate-600 hover:bg-slate-50 sm:flex-col"
        >
          <span>{OFFER_LABELS[key]}</span>
          <strong className="font-semibold tabular-nums">{formatCurrency(prices[key])} TTC</strong>
        </button>
      ))}
    </div>
  );
}
