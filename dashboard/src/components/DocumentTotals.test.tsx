import { expect, it } from 'vitest';
import { formatCurrency } from '@/lib/format';
import type { Quote } from '@/types';
import { documentTotals } from './DocumentTotals';

it('compte chaque client une fois et recalcule le total après filtrage', () => {
  const rows = ['Jean Martin', ' jean  MARTIN ', 'Léa'].map((clientName) => ({
    quote: { clientName } as Quote,
    total: 10.25,
  }));
  expect(documentTotals({ rows })).toEqual({
    count: 3,
    clients: '2 clients',
    amount: formatCurrency(30.75),
  });
  expect(documentTotals({ rows: rows.slice(0, 1) })).toEqual({
    count: 1,
    clients: '1 client',
    amount: formatCurrency(10.25),
  });
});
