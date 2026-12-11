import { computeQuoteTotals } from '@/lib/quote-math';
import type { Invoice, Quote } from '@/types';

const round2 = (n: number) => Math.round(n * 100) / 100;

// Suivi d'un devis accepté : ce qui est facturé, encaissé et ce qui reste à facturer.
export type QuoteBilling = {
  quote: Quote;
  total: number; // TTC du devis
  invoiced: number; // hors factures annulées
  paid: number;
  remaining: number; // reste à facturer
  invoices: Invoice[];
};

export type BillingSummary = {
  signed: number; // CA signé (devis acceptés)
  invoiced: number;
  paid: number;
  outstanding: number; // facturé non encaissé
  overdue: number; // dont échu
  toInvoice: number; // reste à facturer
};

export function isOverdue(invoice: Invoice, today = new Date().toISOString().slice(0, 10)): boolean {
  return invoice.status === 'emise' && !!invoice.dueOn && invoice.dueOn < today;
}

// Rapproche devis acceptés et factures.
export function billingByQuote(quotes: Quote[], invoices: Invoice[]): QuoteBilling[] {
  return quotes
    .filter((q) => q.status === 'accepte')
    .map((quote) => {
      const own = invoices.filter((i) => i.quoteId === quote.id);
      const active = own.filter((i) => i.status !== 'annulee');
      const total = computeQuoteTotals(quote).total;
      const invoiced = round2(active.reduce((s, i) => s + i.amount, 0));
      const paid = round2(active.filter((i) => i.status === 'payee').reduce((s, i) => s + i.amount, 0));
      return { quote, total, invoiced, paid, remaining: round2(Math.max(0, total - invoiced)), invoices: own };
    });
}

export function summarize(rows: QuoteBilling[], invoices: Invoice[], today?: string): BillingSummary {
  const sum = (f: (r: QuoteBilling) => number) => round2(rows.reduce((s, r) => s + f(r), 0));
  const invoiced = round2(
    invoices.filter((i) => i.status !== 'annulee').reduce((s, i) => s + i.amount, 0),
  );
  const paid = round2(invoices.filter((i) => i.status === 'payee').reduce((s, i) => s + i.amount, 0));
  const overdue = round2(
    invoices.filter((i) => isOverdue(i, today)).reduce((s, i) => s + i.amount, 0),
  );
  return {
    signed: sum((r) => r.total),
    invoiced,
    paid,
    outstanding: round2(invoiced - paid),
    overdue,
    toInvoice: sum((r) => r.remaining),
  };
}
