import type { Quote } from '@/types';
import { GROUP_META } from './quote-status';

export const worklistFilters = ['Tous', 'À traiter', 'À suivre', 'Réponses'] as const;
export type WorklistFilter = (typeof worklistFilters)[number];

function normalize(text: string) {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

export function quoteWorklist(quotes: Quote[], filter: WorklistFilter, search: string) {
  const query = normalize(search);
  const items = quotes.filter((q) => {
    if (filter === 'Réponses' && !q.emailReplyCount) return false;
    if (filter === 'À traiter' && !GROUP_META.a_traiter.statuses.includes(q.status)) return false;
    if (
      filter === 'À suivre' &&
      (q.status !== 'envoye' ||
        q.emailReplyCount ||
        q.customerDecisionAt ||
        q.emailStatus === 'failed')
    )
      return false;
    return (
      !query || normalize(q.clientName).includes(query) || normalize(q.reference).includes(query)
    );
  });
  if (filter === 'À suivre') {
    items.sort((a, b) =>
      (a.validUntil || '9999-12-31').localeCompare(b.validUntil || '9999-12-31'),
    );
  }
  return items;
}
