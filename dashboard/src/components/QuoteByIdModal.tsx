import { useEffect, useState } from 'react';
import { QuoteFormModal } from '@/components/QuoteFormModal';
import { api } from '@/lib/api';
import type { Quote } from '@/types';

// Ouvre la popup d'un devis à partir de son id, sur la page qui l'appelle.
export function QuoteByIdModal({
  quoteId,
  onClose,
  onSaved,
}: {
  quoteId: string | null;
  onClose: () => void;
  onSaved?: () => void;
}) {
  const [quote, setQuote] = useState<Quote | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!quoteId) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    api
      .get<Quote>(`/api/v1/quotes/${encodeURIComponent(quoteId)}`)
      .then((record) => {
        if (!cancelled) setQuote(record);
      })
      .catch(() => {
        if (!cancelled) onClose();
      });
    return () => {
      cancelled = true;
    };
  }, [quoteId, onClose, revision]);

  return (
    <QuoteFormModal
      open={quoteId !== null && quote?.id === quoteId}
      quote={quote}
      onClose={onClose}
      onSaved={() => {
        setRevision((value) => value + 1);
        onSaved?.();
      }}
    />
  );
}
