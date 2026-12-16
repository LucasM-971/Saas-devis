import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/Button';

// Découpe une liste en pages ; revient à la page 1 quand `resetKey` change (filtre, recherche).
export function usePagination<T>(items: readonly T[], pageSize: number, resetKey?: unknown) {
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));

  useEffect(() => setPage(1), [resetKey]);
  useEffect(() => {
    if (page > pageCount) setPage(pageCount);
  }, [page, pageCount]);

  const pageItems = useMemo(
    () => items.slice((page - 1) * pageSize, page * pageSize),
    [items, page, pageSize],
  );
  return { page, setPage, pageCount, pageItems, total: items.length, pageSize };
}

type Props = {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  noun: string;
};

// Pied de tableau : « 1–10 sur 148 devis » + Précédent / Suivant. Masqué s'il n'y a qu'une page.
export function Pagination({ page, pageCount, total, pageSize, onPageChange, noun }: Props) {
  if (pageCount <= 1) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <nav
      aria-label="Pagination"
      className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 px-4 py-3 text-xs text-slate-600 sm:text-sm"
    >
      <span aria-live="polite" className="tabular-nums">
        {from}–{to} sur {total} {noun}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="size-4" />
          <span className="max-sm:sr-only">Précédent</span>
        </Button>
        <span className="font-medium tabular-nums">
          {page} / {pageCount}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          <span className="max-sm:sr-only">Suivant</span>
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </nav>
  );
}
