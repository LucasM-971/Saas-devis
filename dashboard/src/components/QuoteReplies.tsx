import { useEffect, useRef, useState } from 'react';
import { REPLIES_READ } from '@/lib/reply-notifications';
import { api, ApiError, userMessage } from '@/lib/api';
import { Mail, RefreshCw, Send } from '@/lib/icons';
import { ErrorState, LoadingState } from './AsyncStates';
import { Button } from './ui/Button';
import { Input } from './ui/Input';

const labels = {
  client: 'Message reçu',
  reply: 'Réponse envoyée',
  quote: 'Devis envoyé',
  reminder: 'Relance automatique',
};
type Reply = {
  id: string;
  kind: keyof typeof labels;
  sender: string;
  subject: string;
  body: string;
  receivedAt: string;
};
const formatter = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
type Props = { id: string; recipient?: string; reference: string };

export function QuoteReplies({ id, recipient, reference }: Props) {
  const path = '/api/v1/quotes/' + id + '/replies';
  const [attempt, setAttempt] = useState(0);
  const [replies, setReplies] = useState<Reply[]>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const last = useRef<{ subject: string; body: string; requestId: string } | null>(null);
  const inFlight = useRef(false);
  const [composing, setComposing] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .get<Reply[]>(path)
      .then((rows) => {
        if (active) setReplies(rows);
      })
      .catch((reason) => {
        if (active) setError(reason);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path, attempt]);

  // Le serveur ne doit pas marquer comme lu un message reçu après le chargement.
  const lastReplyId = replies?.reduce(
    (latest, row) =>
      row.kind === 'client' && /^\d+$/.test(row.id) && BigInt(row.id) > BigInt(latest)
        ? row.id
        : latest,
    '0',
  );
  useEffect(() => {
    if (!lastReplyId || lastReplyId === '0') return;
    let pending = false;
    function markRead() {
      if (document.hidden || pending) return;
      pending = true;
      api
        .post(path + '/read', { lastReplyId })
        .then(() => window.dispatchEvent(new Event(REPLIES_READ)))
        .catch(() => {
          pending = false;
        });
    }
    markRead();
    document.addEventListener('visibilitychange', markRead);
    return () => document.removeEventListener('visibilitychange', markRead);
  }, [path, lastReplyId]);

  function refresh() {
    setError(undefined);
    setLoading(true);
    setAttempt((a) => a + 1);
  }
  function compose() {
    const topic = replies?.find((row) => row.kind === 'client')?.subject || 'Devis ' + reference;
    setSubject(
      (old) =>
        old ||
        ('Re: ' + topic.replace(/^(?:re\s*:\s*)+/i, '').replace(/[\r\n]/g, ' ')).slice(0, 150),
    );
    setComposing(true);
    setNotice('');
  }
  async function send() {
    if (!recipient || loading || inFlight.current || !body.trim() || !subject.trim()) return;
    inFlight.current = true;
    setSending(true);
    setFailure('');
    const content = { subject: subject.trim(), body: body.trim() };
    try {
      if (last.current?.subject !== content.subject || last.current.body !== content.body) {
        last.current = { ...content, requestId: crypto.randomUUID() };
      }
      const sent = await api.post<Reply>(path, last.current);
      setReplies((rows) => [sent, ...(rows ?? []).filter((row) => row.id !== sent.id)]);
      setNotice('E-mail envoyé à ' + recipient);
      setBody('');
      setSubject('');
      setComposing(false);
      last.current = null;
    } catch (reason) {
      setFailure(userMessage(reason));
    } finally {
      setSending(false);
      inFlight.current = false;
    }
  }

  if (error instanceof ApiError && error.status === 403)
    return (
      <p role="status" className="rounded-lg bg-slate-50 p-4 text-sm text-slate-700">
        Les réponses par e-mail sont réservées au propriétaire et aux personnes autorisées à
        consulter les documents de l’entreprise.
      </p>
    );
  if (error && !replies) return <ErrorState message={userMessage(error)} onRetry={refresh} />;
  if (!replies) return <LoadingState label="Chargement des échanges…" />;
  const inbound = replies.some((reply) => reply.kind === 'client');
  return (
    <section aria-label="Échanges par e-mail" className="space-y-3 text-sm text-slate-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={sending}
          loading={loading}
          onClick={refresh}
        >
          {!loading && <RefreshCw className="size-4" aria-hidden />} Actualiser
        </Button>
        {recipient && !composing && (
          <Button type="button" size="sm" onClick={compose}>
            <Send className="size-4" aria-hidden />
            {body ? 'Reprendre' : inbound ? 'Répondre' : 'Écrire au client'}
          </Button>
        )}
      </div>
      {!!error && (
        <p role="alert" className="text-rose-700">
          Actualisation impossible. {userMessage(error)}
        </p>
      )}
      {notice && (
        <p role="status" className="wrap-anywhere text-emerald-700">
          {notice}
        </p>
      )}
      {recipient && composing && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <fieldset
            disabled={sending}
            className="border-brand-200 min-w-0 space-y-3 rounded-xl border p-3 sm:p-4"
          >
            <p className="wrap-anywhere">
              À <strong className="font-medium text-slate-900">{recipient}</strong>
            </p>
            <label className="block font-medium">
              Objet
              <Input
                className="mt-1 font-normal"
                required
                maxLength={150}
                value={subject}
                onChange={(event) => setSubject(event.target.value)}
              />
            </label>
            <label className="block font-medium">
              Message
              <textarea
                className="focus:border-brand-500 focus:ring-brand-100 mt-1 block w-full rounded-xl border border-slate-300 p-3 font-normal focus:ring-2 focus:outline-none"
                autoFocus
                required
                rows={5}
                maxLength={10000}
                value={body}
                onChange={(event) => setBody(event.target.value)}
              />
            </label>
            {failure && (
              <p role="alert" className="text-rose-700">
                {failure}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" onClick={() => setComposing(false)}>
                Réduire
              </Button>
              <Button
                type="submit"
                disabled={loading || !subject.trim() || !body.trim()}
                loading={sending}
              >
                Envoyer l’e-mail
              </Button>
            </div>
          </fieldset>
        </form>
      )}
      {inbound && (
        <p className="rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
          Relances automatiques arrêtées. Une réponse par e-mail ne modifie pas le statut du devis.
        </p>
      )}
      {!replies.length && <p>Aucun échange à afficher.</p>}
      <ol className="space-y-3">
        {replies.map((reply) => {
          const received = reply.kind === 'client';
          const Icon = received ? Mail : Send;
          return (
            <li key={reply.id} className={received ? 'sm:mr-10' : 'sm:ml-10'}>
              <article
                className={
                  'space-y-2 rounded-xl border p-3 wrap-anywhere sm:p-4 ' +
                  (received ? 'border-slate-200 bg-white' : 'bg-brand-50 border-brand-100')
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                  <span className="text-brand-700 flex items-center gap-1.5 font-semibold">
                    <Icon className="size-4" aria-hidden />
                    {labels[reply.kind]}
                  </span>
                  <time className="text-slate-600" dateTime={reply.receivedAt}>
                    {formatter.format(new Date(reply.receivedAt))}
                  </time>
                </div>
                <h3 className="font-semibold text-slate-900">{reply.subject || 'Sans objet'}</h3>
                <p className="text-xs text-slate-600">{reply.sender}</p>
                <p dir="auto" className="leading-relaxed whitespace-pre-wrap">
                  {reply.body}
                </p>
              </article>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
