import { describe, expect, it } from 'vitest';
import {
  aging,
  amountDue,
  averagePaymentDelay,
  billingByQuote,
  isOverdue,
  monthlyCollections,
  netAmount,
  paidAmount,
  summarize,
} from '@/lib/invoices';
import type { Invoice, Quote } from '@/types';

const quote = (id: string, status: Quote['status']): Quote => ({
  id,
  reference: `DEV-${id}`,
  clientName: 'Client',
  status,
  vatRate: 0.2,
  lines: [{ id: 'l', label: 'x', quantity: 10, unitPrice: 100, unit: 'm2' }],
  createdAt: '2026-01-01',
} as Quote);

const inv = (p: Partial<Invoice>): Invoice => ({
  id: 'i',
  reference: 'FAC',
  clientName: 'Client',
  kind: 'acompte',
  status: 'emise',
  amount: 0,
  issuedOn: '2026-01-02',
  ...p,
});

describe('facturation', () => {
  const quotes = [quote('1', 'accepte'), quote('2', 'envoye')];
  const invoices = [
    inv({ quoteId: '1', amount: 360, status: 'payee' }),
    inv({ quoteId: '1', amount: 400, dueOn: '2026-01-10' }),
    inv({ quoteId: '1', amount: 100, status: 'annulee' }),
  ];

  it('ne garde que les devis acceptés et ignore les factures annulées', () => {
    const rows = billingByQuote(quotes, invoices);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ total: 1200, invoiced: 760, paid: 360, remaining: 440 });
  });

  it('calcule le résumé et les retards', () => {
    const s = summarize(billingByQuote(quotes, invoices), invoices, '2026-02-01');
    expect(s).toEqual({ signed: 1200, invoiced: 760, paid: 360, outstanding: 400, overdue: 400, toInvoice: 440 });
    expect(isOverdue(invoices[1], '2026-01-05')).toBe(false);
  });

  it("isOverdue : seules les factures émises avec échéance passée", () => {
    const today = '2026-02-01';
    expect(isOverdue(inv({ dueOn: '2026-01-31' }), today)).toBe(true);
    expect(isOverdue(inv({ dueOn: '2026-02-01' }), today)).toBe(false);
    expect(isOverdue(inv({}), today)).toBe(false);
    expect(isOverdue(inv({ dueOn: '2026-01-01', status: 'payee' }), today)).toBe(false);
    expect(isOverdue(inv({ dueOn: '2026-01-01', status: 'annulee' }), today)).toBe(false);
  });

  it("le reste à facturer ne devient jamais négatif", () => {
    const [row] = billingByQuote([quote('1', 'accepte')], [inv({ quoteId: '1', amount: 1500 })]);
    expect(row.remaining).toBe(0);
    expect(row.invoiced).toBe(1500);
  });

  it("un devis accepté sans facture reste entièrement à facturer", () => {
    const rows = billingByQuote([quote('1', 'accepte')], []);
    expect(rows[0]).toMatchObject({ total: 1200, invoiced: 0, paid: 0, remaining: 1200, invoices: [] });
    expect(summarize(rows, [], '2026-02-01')).toEqual({
      signed: 1200, invoiced: 0, paid: 0, outstanding: 0, overdue: 0, toInvoice: 1200,
    });
  });

  it("garde les factures annulées dans la liste du devis", () => {
    const [row] = billingByQuote(quotes, invoices);
    expect(row.invoices).toHaveLength(3);
  });

  it("arrondit les sommes au centime", () => {
    const list = [inv({ quoteId: '1', amount: 0.1 }), inv({ quoteId: '1', amount: 0.2 })];
    const [row] = billingByQuote([quote('1', 'accepte')], list);
    expect(row.invoiced).toBe(0.3);
    expect(row.remaining).toBe(1199.7);
  });
});

describe('avoirs', () => {
  const quotes = [quote('1', 'accepte')];
  const invoices = [
    inv({ id: 'a', quoteId: '1', kind: 'solde', amount: 1200, creditedAmount: 200 }),
    inv({ id: 'b', quoteId: '1', kind: 'avoir', amount: 200, creditedInvoiceId: 'a' }),
    inv({ id: 'c', quoteId: '1', kind: 'acompte', amount: 300, status: 'annulee', creditedAmount: 300 }),
    inv({ id: 'd', quoteId: '1', kind: 'avoir', amount: 300, creditedInvoiceId: 'c', dueOn: '2020-01-01' }),
  ];

  it('déduit les avoirs du facturé et du reste à facturer', () => {
    const [row] = billingByQuote(quotes, invoices);
    expect(row.invoiced).toBe(1000);
    expect(row.remaining).toBe(200);
    expect(summarize([row], invoices).invoiced).toBe(1000);
  });

  it("un avoir n'est jamais en retard ni compensable", () => {
    expect(isOverdue(invoices[3], '2026-01-01')).toBe(false);
    expect(netAmount(invoices[1])).toBe(0);
    expect(netAmount(invoices[2])).toBe(0);
  });
});

describe('encaissements partiels', () => {
  const quotes = [quote('1', 'accepte')];
  const partial = inv({ quoteId: '1', kind: 'solde', amount: 1200, creditedAmount: 200, paidAmount: 300, dueOn: '2026-01-10' });
  const legacy = inv({ quoteId: '1', kind: 'acompte', amount: 100, status: 'payee' });

  it('calcule encaissé et reste dû', () => {
    expect(paidAmount(partial)).toBe(300);
    expect(amountDue(partial)).toBe(700);
    expect(paidAmount(legacy)).toBe(100);
    expect(amountDue(legacy)).toBe(0);
  });

  it('le retard et le restant portent sur le reste dû', () => {
    const [row] = billingByQuote(quotes, [partial, legacy]);
    const s = summarize([row], [partial, legacy], '2026-02-01');
    expect(s.paid).toBe(400);
    expect(s.outstanding).toBe(700);
    expect(s.overdue).toBe(700);
  });
});

describe('trésorerie', () => {
  const today = '2026-06-30';

  it('ventile le reste dû par ancienneté du retard', () => {
    const result = aging(
      [
        inv({ amount: 100, dueOn: '2026-07-10' }),
        inv({ amount: 200, dueOn: '2026-06-20' }),
        inv({ amount: 300, dueOn: '2026-05-15', paidAmount: 100 }),
        inv({ amount: 400, dueOn: '2026-01-01' }),
        inv({ amount: 999, status: 'payee', dueOn: '2026-01-01' }),
        inv({ amount: 50 }),
      ],
      today,
    );
    expect(result).toEqual({ notDue: 150, d0_30: 200, d31_60: 200, d60plus: 400 });
  });

  it('calcule le délai moyen de paiement pondéré', () => {
    expect(averagePaymentDelay([])).toBeNull();
    expect(
      averagePaymentDelay([
        inv({ amount: 100, status: 'payee', issuedOn: '2026-01-01', paidOn: '2026-01-11' }),
        inv({ amount: 300, status: 'payee', issuedOn: '2026-01-01', paidOn: '2026-01-31' }),
      ]),
    ).toBe(25);
  });

  it('reprend les règlements anciens sans compter deux fois les paiements détaillés', () => {
    const months = monthlyCollections([
      inv({ status: 'payee', amount: 120, paidOn: '2026-06-02' }),
      inv({ status: 'payee', amount: 90, paidOn: '2026-06-12', payments: [
        { id: 'a', amount: 30, paidOn: '2026-05-01', method: 'carte' },
        { id: 'b', amount: 60, paidOn: '2026-06-12', method: 'carte' },
      ] }),
    ], today);
    expect(months.slice(-2).map(m => m.amount)).toEqual([30, 180]);
  });

  it('cumule les encaissements par mois', () => {
    const months = monthlyCollections(
      [
        inv({
          payments: [
            { id: 'a', amount: 100, paidOn: '2026-06-02', method: 'virement' },
            { id: 'b', amount: 50, paidOn: '2026-06-20', method: 'cheque' },
            { id: 'c', amount: 70, paidOn: '2025-01-01', method: 'cheque' },
          ],
        }),
      ],
      today,
    );
    expect(months).toHaveLength(12);
    expect(months[11]).toEqual({ month: '2026-06', amount: 150 });
    expect(months[0].month).toBe('2025-07');
  });
});
