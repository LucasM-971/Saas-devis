import { computeQuoteTotals } from '@/lib/quote-math';
import type { Invoice, Quote } from '@/types';

const round2 = (n: number) => Math.round(n * 100) / 100;

// Suivi d'un devis accepté : ce qui est facturé, encaissé et ce qui reste à facturer.
export type QuoteBilling = {
  quote: Quote;
  total: number; // TTC du devis
  invoiced: number; // net des avoirs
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

// Montant d'une facture net des avoirs émis sur elle : c'est aussi ce qu'un nouvel avoir peut
// encore compenser. 0 pour un avoir (compté via sa facture) et pour une facture annulée.
export function netAmount(invoice: Invoice): number {
  if (invoice.kind === 'avoir' || invoice.status === 'annulee') return 0;
  return round2(invoice.amount - (invoice.creditedAmount ?? 0));
}

// Encaissé sur une facture (paiements partiels compris). Une facture payée sans détail
// d'encaissement (données anciennes) compte pour son montant net.
export function paidAmount(invoice: Invoice): number {
  if (invoice.kind === 'avoir') return 0;
  if (invoice.paidAmount != null) return round2(invoice.paidAmount);
  return invoice.status === 'payee' ? netAmount(invoice) : 0;
}

// Reste dû : net des avoirs, moins les encaissements.
export function amountDue(invoice: Invoice): number {
  if (invoice.status !== 'emise') return 0;
  return round2(Math.max(0, netAmount(invoice) - paidAmount(invoice)));
}

export function isOverdue(invoice: Invoice, today = new Date().toISOString().slice(0, 10)): boolean {
  return (
    invoice.kind !== 'avoir' && invoice.status === 'emise' && !!invoice.dueOn && invoice.dueOn < today
  );
}

// Rapproche devis acceptés et factures.
export function billingByQuote(quotes: Quote[], invoices: Invoice[]): QuoteBilling[] {
  return quotes
    .filter((q) => q.status === 'accepte')
    .map((quote) => {
      const own = invoices.filter((i) => i.quoteId === quote.id);
      const total = computeQuoteTotals(quote).total;
      const invoiced = round2(own.reduce((s, i) => s + netAmount(i), 0));
      const paid = round2(own.reduce((s, i) => s + paidAmount(i), 0));
      return { quote, total, invoiced, paid, remaining: round2(Math.max(0, total - invoiced)), invoices: own };
    });
}

export function summarize(rows: QuoteBilling[], invoices: Invoice[], today?: string): BillingSummary {
  const sum = (f: (r: QuoteBilling) => number) => round2(rows.reduce((s, r) => s + f(r), 0));
  const invoiced = round2(invoices.reduce((s, i) => s + netAmount(i), 0));
  const paid = round2(invoices.reduce((s, i) => s + paidAmount(i), 0));
  const overdue = round2(
    invoices.filter((i) => isOverdue(i, today)).reduce((s, i) => s + amountDue(i), 0),
  );
  return {
    signed: sum((r) => r.total),
    invoiced,
    paid,
    outstanding: round2(invoices.reduce((s, i) => s + amountDue(i), 0)),
    overdue,
    toInvoice: sum((r) => r.remaining),
  };
}
