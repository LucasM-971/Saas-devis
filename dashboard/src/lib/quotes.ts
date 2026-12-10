import { GROUP_ORDER, groupOf, type QuoteGroup } from '@/lib/quote-status';
import type { Quote, QuoteStatus } from '@/types';

export type QuoteFilter = QuoteGroup | 'tous';

// Filtre les devis par groupe de statuts puis par recherche (référence ou nom du client).
export function filterQuotes(quotes: Quote[], filter: QuoteFilter, search: string): Quote[] {
  const needle = search.trim().toLowerCase();
  return quotes.filter((quote) => {
    if (filter !== 'tous' && groupOf(quote.status) !== filter) return false;
    if (!needle) return true;
    return (
      quote.reference.toLowerCase().includes(needle) ||
      quote.clientName.toLowerCase().includes(needle)
    );
  });
}

// Compte le nombre de devis par statut (alimente les compteurs de filtres).
export function countByStatus(quotes: Quote[]): Record<QuoteStatus, number> {
  const counts = {
    brouillon: 0,
    en_attente: 0,
    pret: 0,
    envoye: 0,
    accepte: 0,
    refuse: 0,
    expire: 0,
  } as Record<QuoteStatus, number>;
  for (const quote of quotes) counts[quote.status]++;
  return counts;
}

// Compte le nombre de devis par groupe de statuts (alimente les compteurs de filtres).
export function countByGroup(quotes: Quote[]): Record<QuoteGroup, number> {
  const counts = Object.fromEntries(GROUP_ORDER.map((group) => [group, 0])) as Record<QuoteGroup, number>;
  for (const quote of quotes) counts[groupOf(quote.status)]++;
  return counts;
}
