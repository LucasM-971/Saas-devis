import { AssistantHistory, threadsPath, type ThreadSummary } from '@/components/AssistantHistory';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { PageHeader } from '@/components/PageHeader';
import { QuoteByIdModal } from '@/components/QuoteByIdModal';
import { useApi } from '@/hooks/useApi';
import type { PlanInfo } from '@/types';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { formatCurrency } from '@/lib/format';
import {
  ChevronDown,
  X,
  PanelLeftOpen,
  Sparkles,
  ArrowRight,
  ChartColumn,
  Mail,
  FileText,
  Plus,
  RotateCcw,
} from '@/lib/icons';

type Allowance = { remaining: number; limit: number; nextAt: string | null };
type Usage = { session: Allowance; period: Allowance };

type Result = {
  answer: string;
  zoneChange?: { id: string; label: string; previous: { id: string; label: string }[] };
  summary?: string | null;
  generated?: boolean;
  calculation?: string;
  fallback?: boolean;
  count?: number;
  total?: number;

  rows: {
    id: string;
    reference: string;
    total: number;
    status: string;
    draft: string | null;
    email: string | null;
  }[];
};
type Turn = { id: number; message: string; result?: Result; error?: string };
const examples = [
  {
    icon: FileText,
    label: 'CA du mois',
    question: 'Quel est mon chiffre d’affaires HT ce mois-ci ?',
  },
  { icon: ChartColumn, label: 'Devis acceptés', question: 'Total des devis acceptés' },
  {
    icon: Mail,
    label: 'Impayés',
    question: 'Quels clients ont des factures en retard ?',
  },
];

export default function Assistant() {
  const { activeMembership } = useAuth();
  if (activeMembership?.role === 'viewer')
    return (
      <>
        <PageHeader title="Assistant interne" />
        <p>Cette fonctionnalité est réservée aux membres qui peuvent modifier les devis.</p>
      </>
    );
  return <ProAssistant key={activeMembership?.company.id} />;
}

function ProAssistant() {
  const { data, loading, error, refetch } = useApi<PlanInfo>('/api/v1/billing/plan');
  if (loading) return <p role="status">Vérification de l’abonnement…</p>;
  if (error) return <button onClick={refetch}>{error} Réessayer</button>;
  if (!data?.features.internal_assistant)
    return (
      <>
        <PageHeader title="Assistant interne" />
        <section className="mx-auto mt-12 max-w-lg rounded-2xl border border-slate-200 bg-white p-7 text-center">
          <Sparkles className="text-brand-600 mx-auto mb-4" size={32} />
          <h2 className="text-xl font-semibold">Disponible avec l’abonnement Pro</h2>
          <p className="my-4 text-sm leading-6 text-slate-600">
            Analysez vos devis, factures et encaissements avec Claude Haiku 5.5. Les noms et les
            montants restent dans Quottra.
          </p>
          <a className="text-brand-700 font-medium hover:underline" href="/dashboard/subscription">
            Voir les abonnements
          </a>
        </section>
      </>
    );
  return <Conversation />;
}

function recoveryDelay(nextAt: string, now: number) {
  const seconds = Math.ceil((Date.parse(nextAt) - now) / 1000);
  if (!Number.isFinite(seconds)) return null;
  if (seconds <= 0) return 'Actualisation…';
  const minutes = Math.ceil(seconds / 60);
  const duration = [
    Math.floor(minutes / 1440) + ' j',
    (Math.floor(minutes / 60) % 24) + ' h',
    (minutes % 60) + ' min',
  ]
    .filter((part) => !part.startsWith('0 '))
    .join(' ');
  return `+1 message dans ${seconds < 60 ? seconds + ' s' : duration}`;
}

function UsageDetails({ usage }: { usage: Usage }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <dl className="my-3 space-y-4">
      {(['session', 'period'] as const).map((key) => {
        const { remaining, limit, nextAt } = usage[key];
        return (
          <div key={key} className="grid grid-cols-[1fr_auto]">
            <dt id={`quota-${key}`}>{key === 'session' ? 'Sur 5 heures' : 'Sur 30 jours'}</dt>
            <dd>
              {remaining} / {limit}
            </dd>
            <dd className="col-span-2 my-1.5">
              <div
                role="meter"
                aria-labelledby={`quota-${key}`}
                aria-valuetext={`${remaining} sur ${limit}`}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={remaining}
                className="h-1.5 overflow-hidden rounded-full bg-slate-200"
              >
                <div
                  className="bg-brand-600 h-full rounded-full"
                  style={{ width: `${(remaining / limit) * 100}%` }}
                />
              </div>
            </dd>
            {nextAt && (
              <dd className="text-brand-600 col-span-2 text-xs leading-5">
                {recoveryDelay(nextAt, now)}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

function Conversation() {
  const [infoOpen, setInfoOpen] = useState(false);
  const { data: usage, refetch } = useApi<Usage>('/api/v1/assistant/usage');
  const limits = usage ? [usage.session, usage.period] : [];
  const remaining = usage ? Math.min(usage.session.remaining, usage.period.remaining) : undefined;
  const blocked = remaining === 0;
  const releases = limits.map((item) => Date.parse(item.nextAt ?? ''));
  const refreshAt = Math.min(...releases.filter(Number.isFinite));
  const next = Math.max(...releases.filter((_, i) => limits[i].remaining === 0));
  useEffect(() => {
    if (!Number.isFinite(refreshAt)) return;
    const timer = window.setTimeout(
      refetch,
      Math.max(1000, Math.min(86400000, refreshAt - Date.now() + 500)),
    );
    return () => window.clearTimeout(timer);
  }, [refreshAt, refetch, usage]);
  useEffect(() => {
    window.addEventListener('focus', refetch);
    return () => window.removeEventListener('focus', refetch);
  }, [refetch]);
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 1023px)').matches);
  const [showHistory, setShowHistory] = useState(false);
  const [active, setActive] = useState<ThreadSummary>();
  const [pending, setPending] = useState(false);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    function change() {
      setMobile(mq.matches);
      setShowHistory(false);
    }
    mq.addEventListener('change', change);
    return () => mq.removeEventListener('change', change);
  }, []);
  const [question, setQuestion] = useState('');
  const [history, setHistory] = useState<Turn[]>([]);
  const [quote, setQuote] = useState<string | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const serial = useRef(0);
  const followReply = useRef(true);
  const reply = useRef<HTMLDivElement>(null);
  const last = history.at(-1);
  const [savingZone, setSavingZone] = useState(false);
  const busy = savingZone || pending || loading || (!!last && !last.error && !last.result);

  function reset() {
    setHistory([]);
    setQuestion('');
    setActive(undefined);
    if (mobile) setShowHistory(false);
    input.current?.focus();
  }
  async function resume(id: string) {
    setLoading(true);
    try {
      const { turns, ...summary } = await api.get<ThreadSummary & { turns: Turn[] }>(
        threadsPath + '/' + id,
      );
      setHistory(turns);
      setActive(summary);
      setQuestion('');
      if (mobile) setShowHistory(false);
    } finally {
      setLoading(false);
    }
  }

  useLayoutEffect(() => {
    const area = input.current;
    if (area) {
      area.style.height = 'auto';
      area.style.height = area.scrollHeight + 'px';
    }
  }, [question, last?.id]);

  useLayoutEffect(() => {
    if (serial.current) input.current?.focus({ preventScroll: true });
    followReply.current = true;
  }, [last?.id]);

  useLayoutEffect(() => {
    const list = thread.current;
    const start = reply.current;
    if (!list || !start || !followReply.current) return;
    // Sur une réponse longue, garder le début du texte et la signature à l’écran.
    const top =
      list.scrollTop + start.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.scrollTop = Math.min(list.scrollHeight - list.clientHeight, Math.max(0, top - 48));
  }, [last]);

  async function ask(message: string, retry = false) {
    if (busy || blocked || !message.trim()) return;
    const turn = { id: --serial.current, message: message.trim() };
    setHistory((old) => [...(retry ? old.slice(0, -1) : old), turn]);
    if (!retry) setQuestion('');
    function finish(answer: Partial<Turn>) {
      setHistory((old) => old.map((item) => (item.id === turn.id ? { ...turn, ...answer } : item)));
    }
    try {
      const { thread, ...result } = await api.post<Result & { thread: ThreadSummary }>(
        '/api/v1/assistant',
        { message: turn.message, ...(active ? { threadId: active.id } : {}) },
      );
      setActive(thread);
      finish({ result });
    } catch (e) {
      finish({ error: userMessage(e) });
    } finally {
      refetch();
    }
  }

  return (
    <div className="flex h-full min-h-80 gap-5 text-sm">
      {showHistory && (
        <AssistantHistory
          mobile={mobile}
          active={active}
          busy={busy}
          setPending={setPending}
          resume={resume}
          reset={reset}
          rename={setActive}
          close={() => setShowHistory(false)}
        />
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-1">
          {!showHistory && (
            <button
              aria-label="Historique"
              title="Historique"
              className="hover:text-brand-700 hover:border-brand-300 flex min-h-10 shrink-0 items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 transition sm:gap-2 sm:px-4 sm:text-sm"
              onClick={() => setShowHistory(true)}
            >
              <PanelLeftOpen size={17} /> Historique
            </button>
          )}
          <h1
            className={`min-w-0 truncate text-center text-sm font-semibold tracking-tight text-slate-900 sm:flex-1 ${active ? 'max-sm:order-last max-sm:w-full max-sm:pt-2' : 'max-sm:sr-only'}`}
          >
            {active?.title ?? 'Assistant interne'}
          </h1>
          <button
            disabled={busy}
            onClick={reset}
            className="bg-brand-600 enabled:hover:bg-brand-700 ml-auto flex min-h-10 shrink-0 items-center gap-1 rounded-xl px-2 text-xs font-medium text-white transition disabled:opacity-50 sm:gap-2 sm:px-4 sm:text-sm"
          >
            <Plus size={17} /> Nouveau chat
          </button>
        </header>
        {loading && <p role="status">Ouverture de la conversation…</p>}
        {last && (
          <div
            ref={thread}
            onScroll={(event) => {
              const list = event.currentTarget;
              followReply.current = list.scrollHeight - list.clientHeight - list.scrollTop < 48;
            }}
            role="log"
            aria-label="Conversation"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
          >
            <div className="mx-auto max-w-[704px] space-y-10 px-1 pt-6 pb-8">
              {history.map((turn) => (
                <article key={turn.id}>
                  <p className="ml-auto w-fit max-w-[88%] rounded-3xl bg-slate-200/65 px-5 py-3 text-[15px] leading-6 break-words whitespace-pre-wrap text-slate-900">
                    {turn.message}
                  </p>
                  <div className="mt-6 flex items-center gap-2 font-semibold text-slate-900">
                    <Sparkles size={21} className="text-brand-600" />
                    Quottra
                  </div>
                  <div ref={turn === last ? reply : undefined} className="mt-2 sm:pl-7">
                    {turn.result ? (
                      <>
                        <Answer result={turn.result} open={setQuote} />
                        {turn === last && active && turn.result.zoneChange && (
                          <ZoneProposal
                            key={turn.result.zoneChange.id}
                            proposal={turn.result.zoneChange}
                            busy={busy}
                            apply={async () => {
                              setSavingZone(true);
                              try {
                                const result = await api.post<Result>(
                                  threadsPath +
                                    '/' +
                                    active.id +
                                    '/zone/' +
                                    turn.result!.zoneChange!.id,
                                );
                                setHistory((old) =>
                                  old.map((t) =>
                                    t.result?.zoneChange?.id === turn.result!.zoneChange!.id
                                      ? { ...t, result }
                                      : t,
                                  ),
                                );
                              } finally {
                                setSavingZone(false);
                              }
                            }}
                          />
                        )}
                      </>
                    ) : turn.error ? (
                      <div role="alert" className="text-rose-800">
                        {turn.error}
                        {turn === last && (
                          <button
                            onClick={() => void ask(turn.message, true)}
                            className="text-brand-700 mt-2 flex items-center gap-2 py-2 font-medium hover:underline"
                          >
                            <RotateCcw size={16} />
                            Réessayer
                          </button>
                        )}
                      </div>
                    ) : (
                      <p role="status" className="text-slate-600 motion-safe:animate-pulse">
                        Recherche en cours…
                      </p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}
        <div className={last ? 'shrink-0 pt-3' : 'flex min-h-0 flex-1 flex-col overflow-y-auto'}>
          <div
            className={`mx-auto w-full max-w-[704px] px-1 ${last ? '' : 'my-auto pt-6 pb-10 sm:pb-[13vh]'}`}
          >
            {!last && (
              <div className="mb-7 text-center">
                <Sparkles size={38} className="text-brand-600 fill-brand-600 mx-auto mb-4" />
                <h2 className="text-[1.65rem] leading-tight font-semibold tracking-[-0.04em] text-balance text-slate-900 sm:text-[2rem]">
                  Comment vous aider ?
                </h2>
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void ask(question);
              }}
              className="focus-within:border-brand-400 focus-within:ring-brand-100 flex items-end gap-2 rounded-[30px] border border-slate-200 bg-white p-2 pl-5 shadow-[0_3px_14px_rgba(27,52,84,.06),0_1px_3px_rgba(27,52,84,.04)] transition focus-within:ring-2"
            >
              <textarea
                disabled={loading || pending}
                ref={input}
                rows={1}
                aria-label="Question sur votre entreprise"
                maxLength={500}
                className="block max-h-[max(44px,20dvh)] min-h-11 min-w-0 flex-1 resize-none border-0 bg-transparent py-2.5 text-base leading-6 outline-none placeholder:text-slate-500"
                placeholder="Posez une question…"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void ask(question);
                  }
                }}
              />
              <button
                aria-label="Envoyer"
                disabled={busy || blocked || !question.trim()}
                className="bg-brand-600 enabled:hover:bg-brand-700 flex size-11 shrink-0 items-center justify-center rounded-full text-white transition disabled:bg-slate-200 disabled:text-slate-500"
              >
                <ArrowRight className="-rotate-90" size={22} />
              </button>
            </form>
            <button
              popoverTarget="assistant-info"
              title="Limites et confidentialité"
              className="hover:text-brand-700 mx-auto mt-1 flex min-h-9 items-center gap-1 rounded-xl px-3 text-xs font-medium text-slate-600 tabular-nums transition hover:bg-white"
            >
              {remaining === undefined
                ? 'Mes limites'
                : remaining === 1
                  ? '1 message restant'
                  : `${remaining} messages restants`}
              <ChevronDown size={14} />
            </button>
            <div
              id="assistant-info"
              popover="auto"
              onToggle={(event) => {
                const open = event.currentTarget.matches(':popover-open');
                setInfoOpen(open);
                if (open) refetch();
              }}
              className="fixed inset-0 m-auto w-[min(22rem,90vw)] rounded-2xl bg-white p-5 text-sm leading-6 text-slate-600 shadow-xl backdrop:bg-slate-900/20"
            >
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-semibold text-slate-900">Limites et confidentialité</h2>
                <button
                  popoverTarget="assistant-info"
                  popoverTargetAction="hide"
                  aria-label="Fermer"
                  className="-m-2 grid size-10 place-items-center rounded-xl hover:bg-slate-100"
                >
                  <X size={18} />
                </button>
              </div>
              {usage && (
                <div className="mb-4 border-b border-slate-200 pb-4 tabular-nums">
                  <p className="font-medium text-slate-800">Messages restants</p>
                  {infoOpen && <UsageDetails usage={usage} />}
                  <p className="mt-1 text-xs leading-5">
                    Quota partagé par l’équipe, renouvelé progressivement.
                  </p>
                </div>
              )}
              <p>
                Haiku reçoit votre question masquée et jusqu’à trois questions précédentes masquées.
                Quottra calcule les résultats localement.
              </p>
            </div>

            {blocked && (
              <p role="status" className="mt-2 text-center text-xs text-amber-800">
                Limite atteinte
                {Number.isFinite(next) &&
                  ' · Reprise le ' +
                    new Date(next).toLocaleString('fr-FR', {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
              </p>
            )}
            {!last && (
              <div className="mt-1 flex flex-wrap justify-center gap-1 sm:gap-2">
                {examples.map(({ icon: Icon, label, question }) => (
                  <button
                    key={label}
                    disabled={blocked || busy}
                    onClick={() => void ask(question)}
                    className="hover:text-brand-700 flex min-h-11 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-slate-600 transition hover:bg-white disabled:opacity-50 sm:px-4 sm:text-[13px]"
                  >
                    <Icon size={17} className="text-brand-600" />
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
      <QuoteByIdModal quoteId={quote} onClose={() => setQuote(null)} />
    </div>
  );
}

function Answer({ result: r, open }: { result: Result; open: (id: string) => void }) {
  return (
    <>
      {r.summary && <p className="mb-1 leading-6 font-medium">{r.summary}</p>}
      {r.fallback && (
        <p className="mb-1 text-xs text-amber-800">
          Réponse IA indisponible ou non vérifiable. Mode local.
        </p>
      )}
      {!r.generated && !r.summary && r.count !== undefined && (
        <h3 className="mb-1 text-xl font-semibold tracking-tight text-slate-950">
          {r.count} devis · {formatCurrency(r.total ?? 0)} TTC
        </h3>
      )}
      <p className="leading-6 break-words whitespace-pre-line text-slate-700">{r.answer}</p>
      {r.calculation && (
        <details className="mt-2 text-sm text-slate-500">
          <summary className="hover:text-brand-700 cursor-pointer">
            Vérifier les données du calcul
          </summary>
          <p className="mt-2 break-words whitespace-pre-line">{r.calculation}</p>
        </details>
      )}
      {(r.count ?? 0) > 10 && <p className="mt-4 font-medium">Les 10 plus récents</p>}
      {r.rows.length > 0 && (
        <div className="mt-3 divide-y divide-slate-200 border-y border-slate-200">
          {r.rows.map((row) => (
            <div key={row.id}>
              <button
                className="group flex w-full flex-wrap items-baseline justify-between gap-2 py-3 text-left"
                onClick={() => open(row.id)}
              >
                <span className="flex flex-wrap items-center gap-x-3 break-all">
                  <strong className="text-brand-600 group-hover:underline">{row.reference}</strong>
                  <span className="text-xs text-slate-600">{row.status}</span>
                </span>
                <span className="font-semibold tabular-nums">{formatCurrency(row.total)}</span>
              </button>
              {row.draft && (
                <details className="pb-3">
                  <summary className="text-brand-700 cursor-pointer">Vérifier la relance</summary>
                  <p className="my-3 whitespace-pre-line">{row.draft}</p>
                  {row.email && (
                    <a
                      className="text-brand-700 underline"
                      href={`mailto:${encodeURIComponent(row.email)}?subject=${encodeURIComponent('Suivi du devis ' + row.reference)}&body=${encodeURIComponent(row.draft)}`}
                    >
                      Modifier dans ma messagerie
                    </a>
                  )}
                </details>
              )}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function ZoneProposal({
  proposal,
  busy,
  apply,
}: {
  proposal: NonNullable<Result['zoneChange']>;
  busy: boolean;
  apply: () => Promise<void>;
}) {
  const [error, setError] = useState('');
  return (
    <section className="mt-3 rounded-xl border border-slate-200 bg-white p-4">
      <strong className="text-slate-900">Nouvelle zone unique · {proposal.label}</strong>
      <p className="mt-1 text-slate-600">
        {proposal.previous.length
          ? 'Zones qui seront désactivées : ' + proposal.previous.map((z) => z.label).join(', ')
          : 'Aucune zone actuellement définie.'}
      </p>
      <button
        type="button"
        className="bg-brand-600 hover:bg-brand-700 mt-3 rounded-lg px-4 py-2 font-medium text-white disabled:opacity-50"
        disabled={busy}
        onClick={async () => {
          setError('');
          try {
            await apply();
          } catch (e) {
            setError(userMessage(e) + ' Renouvelez votre demande si les zones ont changé.');
          }
        }}
      >
        Confirmer le remplacement
      </button>
      {error && (
        <p role="alert" className="mt-2 text-rose-700">
          {error}
        </p>
      )}
    </section>
  );
}
