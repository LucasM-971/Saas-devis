import { ModalPresence } from '@/components/ui/ModalPresence';
import { useEffect, useState } from 'react';
import { api, BASE_URL } from '@/lib/api';
import { Bell } from '@/lib/icons';
import { toast } from '@/lib/toast';
import { REPLIES_READ } from '@/lib/reply-notifications';
import { QuoteReplies } from './QuoteReplies';
import { Dropdown } from './ui/Dropdown';
import { Modal } from './ui/Modal';

type Thread = {
  quoteId: string;
  clientName: string;
  clientEmail: string;
  reference: string;
  preview: string;
  receivedAt: string;
  unreadCount: number;
  lastReplyId: string;
};
type Feed = { unreadCount: number; items: Thread[] };
const formatter = new Intl.DateTimeFormat('fr-FR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

type Selection = Pick<Thread, 'quoteId' | 'reference' | 'clientEmail'>;
export function ReplyNotifications({
  canWrite,
  companyId,
  replyId,
  onHandled,
}: {
  canWrite: boolean;
  companyId?: string;
  replyId?: string;
  onHandled?: () => void;
}) {
  const [feed, setFeed] = useState<Feed>();
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<Selection>();
  useEffect(() => {
    if (!replyId || !canWrite) return;
    let cancelled = false;
    api
      .get<{ id: string; reference: string; clientEmail?: string }[]>('/api/v1/quotes')
      .then((quotes) => {
        if (cancelled) return;
        const quote = quotes.find((q) => q.id === replyId);
        if (quote)
          setSelected({
            quoteId: quote.id,
            reference: quote.reference,
            clientEmail: quote.clientEmail || '',
          });
        else toast.error('Cette conversation est indisponible.');
        onHandled?.();
      })
      .catch(() => {
        if (!cancelled) {
          toast.error('Impossible de charger la conversation.');
          onHandled?.();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [replyId, canWrite, onHandled]);
  useEffect(() => {
    let sequence = 0;
    let newest: bigint | undefined;
    async function refresh() {
      if (document.hidden) return;
      const request = ++sequence;
      try {
        const result = await api.get<Feed>('/api/v1/quotes/reply-notifications');
        if (request !== sequence) return;
        const previous = newest;
        const incoming = result.items.find(
          (item) =>
            item.unreadCount && previous !== undefined && BigInt(item.lastReplyId) > previous,
        );
        newest = result.items.reduce(
          (max, item) => (BigInt(item.lastReplyId) > max ? BigInt(item.lastReplyId) : max),
          previous ?? 0n,
        );
        setFeed(result);
        setFailed(false);
        if (incoming) toast.info('Nouvelle réponse au devis ' + incoming.reference);
      } catch {
        if (request === sequence) setFailed(true);
      }
    }
    void refresh();
    const events =
      companyId && canWrite && typeof EventSource !== 'undefined'
        ? new EventSource(
            BASE_URL + '/api/v1/push/events?companyId=' + encodeURIComponent(companyId),
            { withCredentials: true },
          )
        : null;
    if (events) events.onmessage = refresh;
    function pushed(event: MessageEvent) {
      if (event.data?.type === 'reply' && String(event.data.companyId) === companyId)
        void refresh();
    }
    navigator.serviceWorker?.addEventListener('message', pushed);
    const timer = window.setInterval(refresh, 30000);
    window.addEventListener('focus', refresh);
    window.addEventListener(REPLIES_READ, refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      events?.close();
      navigator.serviceWorker?.removeEventListener('message', pushed);
      sequence++;
      window.clearInterval(timer);
      window.removeEventListener('focus', refresh);
      window.removeEventListener(REPLIES_READ, refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [companyId, canWrite]);
  const count = feed?.unreadCount ?? 0;
  return (
    <>
      <Dropdown
        className="w-96 max-lg:fixed max-lg:inset-x-3 max-lg:top-14 max-lg:w-auto"
        trigger={
          <span className="relative grid size-9 place-items-center rounded-lg text-slate-600 hover:bg-slate-100">
            <Bell className="size-5" aria-hidden />
            <span className="sr-only">
              Notifications · {count} {count === 1 ? 'réponse non lue' : 'réponses non lues'}
            </span>
            {count > 0 && (
              <span
                aria-hidden
                className="bg-brand-600 absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 text-center text-[10px] leading-4 font-semibold text-white ring-2 ring-white"
              >
                {count > 99 ? '99+' : count}
              </span>
            )}
          </span>
        }
      >
        {(close) => (
          <>
            <h2 className="px-3 py-2 text-sm font-semibold text-slate-900">Réponses aux devis</h2>
            {failed && (
              <p role="status" className="p-3 text-sm text-slate-600">
                Actualisation impossible. Nouvelle tentative automatique.
              </p>
            )}
            {!failed && !feed?.items.length && (
              <p className="p-3 text-sm text-slate-600">
                {feed ? 'Aucune réponse reçue.' : 'Chargement…'}
              </p>
            )}
            {feed?.items.map((item) => (
              <button
                type="button"
                key={item.quoteId}
                className={
                  'mb-1 block w-full space-y-1 rounded-xl p-3 text-left hover:bg-slate-100 ' +
                  (item.unreadCount ? 'bg-brand-50' : '')
                }
                onClick={() => {
                  close();
                  setSelected(item);
                }}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-semibold text-slate-900">
                    {item.clientName || item.clientEmail}
                  </span>
                  {item.unreadCount > 0 && (
                    <span className="bg-brand-600 rounded-full px-2 text-xs leading-5 font-semibold text-white">
                      {item.unreadCount}
                      <span className="sr-only"> non lu</span>
                    </span>
                  )}
                </span>
                <span className="flex flex-wrap justify-between gap-1 text-xs text-slate-600">
                  <span>{item.reference}</span>
                  <time dateTime={item.receivedAt}>
                    {formatter.format(new Date(item.receivedAt))}
                  </time>
                </span>
                <span className="line-clamp-2 text-sm wrap-anywhere text-slate-700">
                  {item.preview}
                </span>
              </button>
            ))}
          </>
        )}
      </Dropdown>
      <ModalPresence>
        {selected && (
          <Modal
            open
            onClose={() => setSelected(undefined)}
            title={'Échanges · ' + selected.reference}
          >
            <div className="select-text">
              <QuoteReplies
                id={selected.quoteId}
                reference={selected.reference}
                recipient={canWrite ? selected.clientEmail : undefined}
              />
            </div>
          </Modal>
        )}
      </ModalPresence>
    </>
  );
}
