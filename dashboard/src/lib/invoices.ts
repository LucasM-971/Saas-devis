import { computeQuoteTotals } from '@/lib/quote-math';
import type { Invoice, InvoicePaymentMethod, Quote } from '@/types';

export const METHOD_LABEL: Record<InvoicePaymentMethod, string> = {
  virement: 'Virement',
  cheque: 'Chèque',
  especes: 'Espèces',
  carte: 'Carte',
  autre: 'Autre',
};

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

const DAY = 86_400_000;
const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to.slice(0, 10)) - Date.parse(from.slice(0, 10))) / DAY);

// Balance âgée : reste dû des factures échues, par ancienneté du retard.
export type Aging = { notDue: number; d0_30: number; d31_60: number; d60plus: number };

export function aging(invoices: Invoice[], today = new Date().toISOString().slice(0, 10)): Aging {
  const result: Aging = { notDue: 0, d0_30: 0, d31_60: 0, d60plus: 0 };
  for (const invoice of invoices) {
    const due = amountDue(invoice);
    if (due <= 0 || invoice.kind === 'avoir') continue;
    const late = invoice.dueOn ? daysBetween(invoice.dueOn, today) : 0;
    const bucket: keyof Aging =
      late <= 0 ? 'notDue' : late <= 30 ? 'd0_30' : late <= 60 ? 'd31_60' : 'd60plus';
    result[bucket] = round2(result[bucket] + due);
  }
  return result;
}

// Délai moyen de paiement (jours entre émission et dernier encaissement), pondéré par
// le montant, sur les factures soldées. null sans facture payée avec date d'encaissement.
export function averagePaymentDelay(invoices: Invoice[]): number | null {
  let weighted = 0;
  let total = 0;
  for (const invoice of invoices) {
    if (invoice.kind === 'avoir' || invoice.status !== 'payee' || !invoice.paidOn) continue;
    const amount = paidAmount(invoice);
    weighted += Math.max(0, daysBetween(invoice.issuedOn, invoice.paidOn)) * amount;
    total += amount;
  }
  return total > 0 ? Math.round(weighted / total) : null;
}

// Les anciennes factures soldées peuvent n’avoir qu’une date de règlement.
export function collectionEntries(invoice: Invoice) {
  if (invoice.kind === 'avoir') return [];
  if (invoice.payments?.length) return invoice.payments;
  const amount = paidAmount(invoice);
  return invoice.paidOn && amount > 0
    ? [{ id: invoice.id, paidOn: invoice.paidOn, amount, method: undefined }]
    : [];
}

// Encaissements des 12 derniers mois (clé AAAA-MM), du plus ancien au plus récent.
export function monthlyCollections(
  invoices: Invoice[], today = new Date().toISOString().slice(0, 10),
): { month: string; amount: number }[] {
  const [y, m] = today.split('-').map(Number);
  const months = Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 12 + i, 1));
    return d.toISOString().slice(0, 7);
  });
  const sums = new Map(months.map((k) => [k, 0]));
  for (const invoice of invoices) {
    for (const p of collectionEntries(invoice)) {
      if (p.paidOn.slice(0, 10) > today) continue;
      const key = p.paidOn.slice(0, 7);
      if (sums.has(key)) sums.set(key, round2(sums.get(key)! + p.amount));
    }
  }
  return months.map((month) => ({ month, amount: sums.get(month)! }));
}
