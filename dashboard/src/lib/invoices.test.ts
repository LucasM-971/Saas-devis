import { describe, expect, it } from 'vitest';
import { billingByQuote, isOverdue, summarize } from '@/lib/invoices';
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
