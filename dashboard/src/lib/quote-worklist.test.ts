import { describe, expect, it } from 'vitest';
import type { Quote } from '@/types';
import { quoteWorklist } from './quote-worklist';

const quote: Quote = {
  id: '1',
  clientName: 'Élodie',
  reference: 'DEV-123',
  status: 'envoye',
  createdAt: '2026-01-01',
  lines: [],
  vatRate: 0.2,
};
describe('quoteWorklist', () => {
  it('recherche aussi au-delà des cinq derniers devis, sans accents ni casse', () => {
    const list = [...Array(5).fill({ ...quote, clientName: 'Autre', reference: 'Autre' }), quote];
    for (const search of [' elodie ', 'dev-12'])
      expect(quoteWorklist(list, 'Tous', search)).toEqual([quote]);
  });
  it('isole les réponses reçues par e-mail et les retire du suivi', () => {
    const answered = { ...quote, emailReplyCount: 2 };
    expect(quoteWorklist([quote, answered], 'Réponses', '')).toEqual([answered]);
    expect(quoteWorklist([quote, answered], 'À suivre', '')).toEqual([quote]);
  });
  it('classe les envois sans réponse par fin de validité, sans modifier la source', () => {
    const first = { ...quote, validUntil: '2026-02-01' };
    const next = { ...quote, validUntil: '2026-02-15' };
    const list: Quote[] = [
      quote,
      next,
      first,
      { ...quote, emailStatus: 'failed' },
      { ...quote, customerDecisionAt: '2026-01-20' },
      { ...quote, status: 'pret' },
    ];
    expect(quoteWorklist(list, 'À suivre', '')).toEqual([first, next, quote]);
    expect(list[0]).toBe(quote);
    expect(quoteWorklist(list, 'À traiter', '')).toEqual([list[5]]);
  });
});
