import { useEffect, useRef, useState } from 'react';
import { api, userMessage } from '@/lib/api';
import { Search, Pencil, Trash2, X, MessageSquarePlus } from '@/lib/icons';

export type ThreadSummary = { id: string; title: string; updatedAt: string };
export const threadsPath = '/api/v1/assistant/threads';

type Props = {
  active?: ThreadSummary;
  mobile: boolean;
  busy: boolean;
  setPending: (pending: boolean) => void;
  close: () => void;
  reset: () => void;
  resume: (id: string) => Promise<void>;
  rename: (thread: ThreadSummary) => void;
};

export function AssistantHistory({
  active,
  mobile,
  busy: locked,
  setPending,
  close,
  reset,
  resume,
  rename,
}: Props) {
  const drawer = useRef<HTMLDialogElement>(null);
  const [threads, setThreads] = useState<ThreadSummary[]>();
  const [filter, setFilter] = useState('');
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);

  const [edit, setEdit] = useState<{ id: string; action: 'rename' | 'delete'; title: string }>();
  useEffect(() => {
    const el = drawer.current;
    if (!el) return;
    el.showModal();
    return () => el.close();
  }, [mobile]);
  useEffect(() => {
    let stale = false;
    api
      .get<ThreadSummary[]>(threadsPath)
      .then((items) => {
        if (!stale) setThreads(items);
      })
      .catch((e) => {
        if (!stale) setError(userMessage(e));
      });
    return () => {
      stale = true;
    };
  }, [refresh, active]);

  async function run(task: () => Promise<void>) {
    if (locked) return;
    setPending(true);
    setError('');
    try {
      await task();
      setEdit(undefined);
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setPending(false);
    }
  }
  async function save() {
    if (!edit) return;
    const path = threadsPath + '/' + edit.id;
    if (edit.action === 'delete') {
      await api.delete(path);
      setThreads((old) => old?.filter((t) => t.id !== edit.id));
      if (active?.id === edit.id) reset();
    } else {
      const changed = await api.patch<ThreadSummary>(path, { title: edit.title.trim() });
      setThreads((old) => old?.map((t) => (t.id === changed.id ? changed : t)));
      if (active?.id === changed.id) rename(changed);
    }
  }
  const filtered = threads?.filter((t) =>
    t.title.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const panel = (
    <aside
      aria-label="Historique des conversations"
      className="flex h-full w-full flex-col gap-3 bg-white p-3 text-sm text-slate-800 lg:rounded-2xl lg:border lg:border-slate-200"
    >
      <header className="flex items-center justify-between pl-2">
        <h2 className="font-semibold">Historique</h2>
        <button
          onClick={close}
          aria-label="Fermer l’historique"
          className="rounded-lg p-2 hover:bg-slate-100"
        >
          <X size={17} />
        </button>
      </header>
      {mobile && (
        <button
          disabled={locked}
          onClick={reset}
          className="bg-brand-50 text-slate-900 flex items-center gap-2 rounded-xl p-3 font-medium"
        >
          <MessageSquarePlus size={18} /> Nouvelle conversation
        </button>
      )}
      <label className="focus-within:border-brand-500 flex items-center gap-2 rounded-xl border border-slate-200 px-3 text-slate-500">
        <Search size={16} />
        <input
          aria-label="Rechercher une conversation"
          type="search"
          className="min-w-0 flex-1 py-2.5 text-base text-slate-900 outline-none lg:text-sm"
          placeholder="Rechercher un titre"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            setEdit(undefined);
          }}
        />
      </label>
      {error && (
        <div role="alert" className="text-rose-700">
          {error}{' '}
          <button
            className="underline"
            onClick={() => {
              setError('');
              setRefresh((n) => n + 1);
            }}
          >
            Actualiser
          </button>
        </div>
      )}
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto">
        {!threads && !error && (
          <p role="status" className="p-2 text-slate-500">
            Chargement…
          </p>
        )}
        {filtered?.length === 0 && (
          <p className="p-2 text-slate-500">
            {filter ? 'Aucun titre trouvé.' : 'Vos conversations apparaîtront ici.'}
          </p>
        )}
        {filtered?.map((t) =>
          edit?.id === t.id ? (
            <form
              key={t.id}
              onSubmit={(e) => {
                e.preventDefault();
                void run(save);
              }}
              className="space-y-3 rounded-xl bg-slate-50 p-3"
            >
              {edit.action === 'rename' ? (
                <input
                  autoFocus
                  aria-label="Titre de la conversation"
                  className="w-full rounded-lg border border-slate-300 bg-white p-2"
                  maxLength={80}
                  required
                  value={edit.title}
                  onChange={(e) => setEdit({ ...edit, title: e.target.value })}
                />
              ) : (
                <p className="break-words">
                  Supprimer définitivement « {t.title} » et tous ses messages ?
                </p>
              )}
              <div className="flex items-center justify-between">
                <button
                  type="button"
                  disabled={locked}
                  className="py-2"
                  onClick={() => setEdit(undefined)}
                >
                  Annuler
                </button>
                <button
                  disabled={locked || !edit.title.trim()}
                  className={
                    edit.action === 'delete'
                      ? 'font-medium text-rose-700'
                      : 'text-slate-900 font-medium'
                  }
                >
                  {edit.action === 'delete' ? 'Supprimer' : 'Enregistrer'}
                </button>
              </div>
            </form>
          ) : (
            <div
              key={t.id}
              className={`group flex items-center rounded-xl px-1 ${active?.id === t.id ? 'bg-brand-50 text-slate-900' : 'hover:bg-slate-50'}`}
            >
              <button
                disabled={locked}
                aria-current={active?.id === t.id ? 'true' : undefined}
                aria-label={t.title}
                title={t.title}
                onClick={() => void run(() => resume(t.id))}
                className="min-w-0 flex-1 p-2 text-left"
              >
                <span className="block truncate font-medium">{t.title}</span>
                <time className="text-xs text-slate-500" dateTime={t.updatedAt}>
                  {new Date(t.updatedAt).toLocaleDateString('fr-FR', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </time>
              </button>
              <div className="flex text-slate-500 group-focus-within:opacity-100 group-hover:opacity-100 pointer-fine:lg:opacity-0">
                <button
                  disabled={locked}
                  aria-label={'Renommer ' + t.title}
                  onClick={() => setEdit({ ...t, action: 'rename' })}
                  className="hover:text-slate-900 p-2.5 lg:p-1.5"
                >
                  <Pencil size={16} />
                </button>
                <button
                  disabled={locked}
                  aria-label={'Supprimer ' + t.title}
                  onClick={() => setEdit({ ...t, action: 'delete' })}
                  className="p-2.5 hover:text-rose-700 lg:p-1.5"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            </div>
          ),
        )}
      </div>
      <p className="px-2 text-xs text-slate-500">Historique privé pour cette entreprise.</p>
    </aside>
  );
  return mobile ? (
    <dialog
      ref={drawer}
      aria-label="Historique"
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
      className="fixed inset-y-0 left-0 m-0 h-dvh max-h-dvh w-80 max-w-[90vw] backdrop:bg-slate-950/30"
    >
      {panel}
    </dialog>
  ) : (
    <div className="w-64 shrink-0 xl:w-72">{panel}</div>
  );
}
