import type { Quote, QuoteLine } from '@/types';

// Arrondi monétaire au centime (évite les erreurs de virgule flottante).
function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function lineTotal(line: QuoteLine): number {
  return round2(line.quantity * line.unitPrice);
}

export type QuoteTotals = {
  subtotal: number; // HT brut (somme des lignes)
  discount: number; // remise en euros (0 si aucune)
  netSubtotal: number; // HT après remise (assiette de la TVA)
  vat: number;
  total: number;
  vatBreakdown: VatBucket[]; // TVA ventilée par taux (une entrée si taux unique)
};

export type VatBucket = { rate: number; base: number; amount: number };

// Remise bornée à [0, subtotal] (comme pricing_engine).
export function computeDiscount(
  subtotal: number,
  discountType: Quote['discountType'],
  discountValue: number,
): number {
  if (!discountType || discountValue <= 0) return 0;
  const amount =
    discountType === 'percent' ? round2((subtotal * discountValue) / 100) : round2(discountValue);
  return Math.min(amount, subtotal);
}

// Calcule HT, remise, TVA et TTC d'un devis à partir de ses lignes.
export function computeQuoteTotals(
  quote: Pick<Quote, 'lines' | 'vatRate' | 'discountType' | 'discountValue'>,
): QuoteTotals {
  const subtotal = round2(quote.lines.reduce((sum, line) => sum + lineTotal(line), 0));
  const discount = computeDiscount(subtotal, quote.discountType, quote.discountValue ?? 0);
  const netSubtotal = round2(subtotal - discount);
  const vatBreakdown = computeVatBreakdown(quote.lines, quote.vatRate, subtotal, discount);
  const vat = round2(vatBreakdown.reduce((sum, b) => sum + b.amount, 0));
  return { subtotal, discount, netSubtotal, vat, total: round2(netSubtotal + vat), vatBreakdown };
}

// Même règle que pricing_engine.compute_vat_breakdown : remise répartie au prorata
// du HT de chaque taux, le dernier taux (le plus bas) absorbe l'écart d'arrondi.
export function computeVatBreakdown(
  lines: QuoteLine[],
  defaultRate: number,
  subtotal: number,
  discount: number,
): VatBucket[] {
  const gross = new Map<number, number>();
  for (const line of lines) {
    const rate = line.vatRate ?? defaultRate;
    gross.set(rate, (gross.get(rate) ?? 0) + lineTotal(line));
  }
  if (gross.size === 0) gross.set(defaultRate, 0);
  const rates = [...gross.keys()].sort((a, b) => b - a);
  let remaining = discount;
  return rates.map((rate, i) => {
    let share: number;
    if (i === rates.length - 1) share = remaining;
    else {
      share = subtotal ? round2((discount * (gross.get(rate) ?? 0)) / subtotal) : 0;
      remaining = round2(remaining - share);
    }
    const base = round2((gross.get(rate) ?? 0) - share);
    return { rate, base, amount: round2(base * rate) };
  });
}

export const OFFER_LABELS = { economy: 'Économique', standard: 'Standard', premium: 'Premium' };
