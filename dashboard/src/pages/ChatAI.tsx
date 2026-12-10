import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BookOpen,
  Bot,
  Bug,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Layers,
  MessageCircleQuestion,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Play,
  Share2,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { PageHeader } from '@/components/PageHeader';
import { Tabs, type Tab } from '@/components/Tabs';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SearchInput } from '@/components/SearchInput';
import { useAuth } from '@/hooks/useAuth';
import { api, BASE_URL } from '@/lib/api';
import { ChatThread } from '@/components/chat/ChatThread';
import { accentStyle } from '@/components/chat/accent';
import { starterSuggestions, uid, useChatConversation } from '@/lib/chat-engine';
import { DEFAULT_QAS } from '@/lib/chat-defaults';
import { type MatchSource, type MessageBloc, type QA, type TarifM2 } from '@/lib/chat-match';
import { widgetScriptUrl } from '@/lib/widget';

// ─── Constantes ──────────────────────────────────────────────────────────────

const PAGE_TABS: Tab[] = [
  { id: 'knowledge', label: 'Base de connaissances', icon: BookOpen },
  { id: 'preview', label: 'Tester le chat', icon: MessageSquare },
  { id: 'share', label: 'Partager & intégrer', icon: Share2 },
];

// Réponse de GET/PUT /api/v1/widget/settings.
type WidgetSettings = {
  primary_color: string;
  greeting_message: string | null;
  avatar_url: string | null;
  qas: { question: string; answer: string }[];
  blocs: { trigger: string; label?: string | null; text: string; buttons: string[] }[];
  prix_m2: string | null;
  tarifs_m2?: { categorie: string; zone: string; prix: string }[];
};

// Sérialise la base de connaissances pour l'API (mêmes champs que WidgetSettingsIn).
function toSettingsBody(qas: QA[], blocs: MessageBloc[], prixM2: string, tarifs: TarifM2[], primaryColor: string) {
  return {
    primary_color: primaryColor,
    qas: qas.map(({ question, answer }) => ({ question, answer })),
    blocs: blocs.map(({ trigger, label, text, buttons }) => ({ trigger, label, text, buttons })),
    prix_m2: prixM2 || null,
    tarifs_m2: tarifs
      .filter((t) => t.categorie.trim() && t.prix.trim())
      .map(({ categorie, zone, prix }) => ({ categorie: categorie.trim(), zone: zone.trim(), prix: prix.trim() })),
  };
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ChatAI() {
  const { activeMembership } = useAuth();
  // Onglet piloté par l'URL (?tab=) : liens profonds depuis la checklist de démarrage.
  const [params, setParams] = useSearchParams();
  const requested = params.get('tab');
  const tab = PAGE_TABS.some((t) => t.id === requested) ? (requested as string) : 'knowledge';
  const setTab = (id: string) =>
    setParams(id === 'knowledge' ? {} : { tab: id }, { replace: true });

  // Base de connaissances chargée depuis l'API (persistée dans widget_settings).
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [qas, setQas] = useState<QA[]>([]);
  const [blocs, setBlocs] = useState<MessageBloc[]>([]);
  const [prixM2, setPrixM2] = useState('');
  const [tarifs, setTarifs] = useState<TarifM2[]>([]);
  const [primaryColor, setPrimaryColor] = useState('#EA580C');
  const [dirty, setDirty] = useState(false);

  const companyId = activeMembership?.company.id;

  useEffect(() => {
    let cancelled = false;
    setLoadState('loading');
    api
      .get<WidgetSettings>('/api/v1/widget/settings')
      .then((s) => {
        if (cancelled) return;
        setQas(s.qas.map((q) => ({ id: uid(), ...q })));
        setBlocs(s.blocs.map((b) => ({ id: uid(), trigger: b.trigger, label: b.label ?? undefined, text: b.text, buttons: b.buttons })));
        setPrixM2(s.prix_m2 ?? '');
        setTarifs((s.tarifs_m2 ?? []).map((t) => ({ id: uid(), ...t })));
        setPrimaryColor(s.primary_color || '#EA580C');
        setDirty(false);
        setLoadState('ready');
      })
      .catch(() => !cancelled && setLoadState('error'));
    return () => {
      cancelled = true;
    };
  }, [companyId]);

  // Toute édition marque la base « à publier ».
  const markDirty = <T,>(setter: React.Dispatch<React.SetStateAction<T>>): React.Dispatch<React.SetStateAction<T>> =>
    ((action) => {
      setDirty(true);
      setter(action);
    }) as React.Dispatch<React.SetStateAction<T>>;

  const save = async () => {
    await api.put('/api/v1/widget/settings', toSettingsBody(qas, blocs, prixM2, tarifs, primaryColor));
    setDirty(false);
  };

  const companyName = activeMembership?.company.name ?? 'votre entreprise';
  const publicId = activeMembership?.company.publicId;

  return (
    <>
      <PageHeader
        title="Chat AI"
        subtitle="Ce que votre assistant répond à vos clients."
        action={
          <Button variant="secondary" onClick={() => setTab('share')}>
            <Share2 className="size-4" /> Partager & intégrer
          </Button>
        }
      />
      <Tabs tabs={PAGE_TABS} active={tab} onChange={setTab} className="mb-6" />
      {loadState === 'loading' && (
        <p className="py-12 text-center text-sm text-slate-400">Chargement de votre assistant…</p>
      )}
      {loadState === 'error' && (
        <p className="py-12 text-center text-sm text-danger">
          Impossible de charger la configuration de l'assistant. Vérifiez que l'API est démarrée puis rechargez la page.
        </p>
      )}
      {loadState === 'ready' && tab === 'knowledge' && (
        <KnowledgeTab
          qas={qas} setQas={markDirty(setQas)}
          blocs={blocs} setBlocs={markDirty(setBlocs)}
          prixM2={prixM2} setPrixM2={markDirty(setPrixM2)}
          tarifs={tarifs} setTarifs={markDirty(setTarifs)}
          dirty={dirty} onSave={save} companyName={companyName}
        />
      )}
      {loadState === 'ready' && tab === 'preview' && (
        <PreviewTab qas={qas} blocs={blocs} companyName={companyName} prixM2={prixM2} tarifs={tarifs} />
      )}
      {loadState === 'ready' && tab === 'share' && (
        <ShareTab qas={qas} blocs={blocs} prixM2={prixM2} tarifs={tarifs} primaryColor={primaryColor} publicId={publicId} onSaved={() => setDirty(false)} />
      )}
    </>
  );
}

// ─── Onglet Base de connaissances ─────────────────────────────────────────────

function KnowledgeTab({
  qas, setQas, blocs, setBlocs, prixM2, setPrixM2, tarifs, setTarifs, dirty, onSave, companyName,
}: {
  companyName: string;
  qas: QA[];
  setQas: React.Dispatch<React.SetStateAction<QA[]>>;
  blocs: MessageBloc[];
  setBlocs: React.Dispatch<React.SetStateAction<MessageBloc[]>>;
  prixM2: string;
  setPrixM2: React.Dispatch<React.SetStateAction<string>>;
  tarifs: TarifM2[];
  setTarifs: React.Dispatch<React.SetStateAction<TarifM2[]>>;
  dirty: boolean;
  onSave: () => Promise<void>;
}) {
  const isEmpty = qas.length === 0 && blocs.length === 0 && !prixM2 && tarifs.length === 0;

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
      {/* Colonne gauche : test du chat, toujours visible pendant l'édition */}
      <Card padded={false} className="flex flex-col overflow-hidden lg:sticky lg:top-6 lg:h-[calc(100vh-14rem)] lg:min-h-[32rem]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-center gap-3">
            <SectionIcon icon={MessageSquare} size="lg" />
            <div>
              <h2 className="text-lg font-semibold text-slate-900">Tester le chat</h2>
              <p className="mt-0.5 text-sm text-slate-500">Essayez votre assistant.</p>
            </div>
          </div>
          <KnowledgeToolbar qas={qas} setQas={setQas} blocs={blocs} setBlocs={setBlocs} prixM2={prixM2} setPrixM2={setPrixM2} tarifs={tarifs} setTarifs={setTarifs} dirty={dirty} onSave={onSave} />
        </div>
        <ChatPanel qas={qas} blocs={blocs} companyName={companyName} prixM2={prixM2} tarifs={tarifs} />
      </Card>

      {/* Colonne droite : contenu de la base */}
      <div className="flex flex-col gap-6">
        {isEmpty && (
          <Card>
            <div className="flex items-start gap-3">
              <SectionIcon icon={Layers} />
              <div className="flex flex-1 flex-col gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Base de connaissances</h2>
                  <p className="mt-0.5 text-sm text-slate-500">
                    Vide pour l'instant. Partez d'un modèle.
                  </p>
                </div>
                <Button
                  className="self-center"
                  onClick={() => {
                    setQas(DEFAULT_QAS.map((q) => ({ ...q, id: uid() })));
                  }}
                >
                  <Sparkles className="size-4" /> Charger le modèle de départ
                </Button>
              </div>
            </div>
          </Card>
        )}
        <QASection qas={qas} setQas={setQas} />
      </div>
    </div>
  );
}

// Pastille d'icône orange des en-têtes de cartes.
function SectionIcon({ icon: Icon, size = 'md' }: { icon: React.ComponentType<{ className?: string }>; size?: 'md' | 'lg' }) {
  return (
    <span className={`grid shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-600 ${size === 'lg' ? 'size-11' : 'size-9'}`}>
      <Icon className={size === 'lg' ? 'size-5' : 'size-[1.125rem]'} />
    </span>
  );
}

// ── Barre d'actions : export / import / réinitialisation de la base ───────────

type KnowledgeBackup = { version: number; prixM2: string; tarifs?: TarifM2[]; qas: QA[]; blocs: MessageBloc[] };

function KnowledgeToolbar({
  qas, setQas, blocs, setBlocs, prixM2, setPrixM2, tarifs, setTarifs, dirty, onSave,
}: {
  qas: QA[];
  setQas: React.Dispatch<React.SetStateAction<QA[]>>;
  blocs: MessageBloc[];
  setBlocs: React.Dispatch<React.SetStateAction<MessageBloc[]>>;
  prixM2: string;
  setPrixM2: React.Dispatch<React.SetStateAction<string>>;
  tarifs: TarifM2[];
  setTarifs: React.Dispatch<React.SetStateAction<TarifM2[]>>;
  dirty: boolean;
  onSave: () => Promise<void>;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [notice, setNotice] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const flash = (tone: 'ok' | 'error', text: string) => {
    setNotice({ tone, text });
    setTimeout(() => setNotice(null), 3000);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave();
      flash('ok', 'Publié.');
    } catch {
      flash('error', "Échec de l'enregistrement. Vérifiez votre connexion puis réessayez.");
    } finally {
      setSaving(false);
    }
  };

  const handleExport = () => {
    const backup: KnowledgeBackup = { version: 1, prixM2, tarifs, qas, blocs };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'base-connaissances-chat.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // permet de réimporter le même fichier
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as Partial<KnowledgeBackup>;
      if (!Array.isArray(data.qas) || !Array.isArray(data.blocs)) {
        throw new Error('format');
      }
      // Réattribue des ids pour éviter les collisions avec l'existant.
      setQas(data.qas.map((q) => ({ id: uid(), question: String(q.question ?? ''), answer: String(q.answer ?? '') })));
      setBlocs(data.blocs.map((b) => ({ id: uid(), trigger: String(b.trigger ?? ''), label: b.label != null ? String(b.label) : undefined, text: String(b.text ?? ''), buttons: Array.isArray(b.buttons) ? b.buttons.map(String) : [] })));
      setPrixM2(typeof data.prixM2 === 'string' ? data.prixM2 : '');
      setTarifs(Array.isArray(data.tarifs) ? data.tarifs.map((t) => ({ id: uid(), categorie: String(t.categorie ?? ''), zone: String(t.zone ?? ''), prix: String(t.prix ?? '') })) : []);
      flash('ok', 'Copie restaurée. Publiez pour l\'appliquer.');
    } catch {
      flash('error', 'Ce fichier n\'est pas une copie téléchargée depuis cette page.');
    }
  };

  const handleReset = () => {
    if (!window.confirm('Repartir du modèle de départ ? Vos questions, messages et tarifs actuels seront remplacés.')) return;
    setQas(DEFAULT_QAS);
    setBlocs([]);
    setPrixM2('');
    setTarifs([]);
    flash('ok', 'Modèle de départ chargé. Publiez pour l\'appliquer.');
  };

  return (
    <div className="relative flex flex-col items-end gap-1.5">
      <div className="flex items-center gap-2">
        <details className="group relative">
          <summary className="inline-flex h-9 cursor-pointer select-none list-none items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
            <Play className="size-3.5 fill-current" /> Sauvegarde
          </summary>
          <div className="absolute right-0 z-20 mt-2 flex w-64 flex-col gap-1 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg">
            <Button size="sm" variant="ghost" className="justify-start" onClick={handleExport}>
              <Download className="size-4" /> Télécharger une copie
            </Button>
            <Button size="sm" variant="ghost" className="justify-start" onClick={() => fileRef.current?.click()}>
              <Upload className="size-4" /> Restaurer une copie
            </Button>
            <Button size="sm" variant="ghost" onClick={handleReset} className="justify-start text-slate-500 hover:text-red-600">
              <RotateCcw className="size-4" /> Repartir du modèle de départ
            </Button>
          </div>
        </details>
        <input ref={fileRef} type="file" accept="application/json" className="hidden" onChange={handleImport} />
        <Button onClick={handleSave} loading={saving} disabled={!dirty && !saving} title={dirty ? 'Changements pas encore en ligne' : 'En ligne et à jour'}>
          <Check className="size-4" /> {dirty ? 'Publier' : 'Publié'}
        </Button>
      </div>
      {notice && (
        <p role="status" className={`text-xs font-medium ${notice.tone === 'ok' ? 'text-emerald-600' : 'text-red-600'}`}>
          {notice.text}
        </p>
      )}
    </div>
  );
}

// ── Section Q&R ──────────────────────────────────────────────────────────────

type QAModalState = { mode: 'closed' } | { mode: 'add' } | { mode: 'edit'; qa: QA };

function QASection({
  qas, setQas,
}: {
  qas: QA[];
  setQas: React.Dispatch<React.SetStateAction<QA[]>>;
}) {
  const [modal, setModal] = useState<QAModalState>({ mode: 'closed' });
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');

  const toggleExpanded = (id: string) =>
    setExpanded((p) => {
      const s = new Set(p);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });

  const save = (question: string, answer: string) => {
    if (modal.mode === 'add') setQas((p) => [...p, { id: uid(), question, answer }]);
    else if (modal.mode === 'edit') setQas((p) => p.map((q) => q.id === modal.qa.id ? { ...q, question, answer } : q));
    setModal({ mode: 'closed' });
  };

  const remove = (id: string) => {
    setQas((p) => p.filter((q) => q.id !== id));
    setExpanded((p) => { const s = new Set(p); s.delete(id); return s; });
  };

  // Insère une copie juste après l'entrée d'origine.
  const duplicate = (id: string) =>
    setQas((p) => {
      const idx = p.findIndex((q) => q.id === id);
      if (idx < 0) return p;
      const copy = { ...p[idx], id: uid(), question: `${p[idx].question} (copie)` };
      return [...p.slice(0, idx + 1), copy, ...p.slice(idx + 1)];
    });

  const move = (id: string, dir: -1 | 1) =>
    setQas((p) => {
      const idx = p.findIndex((q) => q.id === id);
      const next = [...p];
      const t = idx + dir;
      if (t < 0 || t >= next.length) return p;
      [next[idx], next[t]] = [next[t], next[idx]];
      return next;
    });

  const q = query.trim().toLowerCase();
  const filtered = q
    ? qas.filter((qa) => qa.question.toLowerCase().includes(q) || qa.answer.toLowerCase().includes(q))
    : qas;
  const searching = q.length > 0;

  return (
    <>
      <Card padded={false}>
        <div className="flex items-center justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-3">
            <SectionIcon icon={MessageCircleQuestion} />
            <div>
              <h2 className="text-base font-semibold text-slate-900">Questions fréquentes</h2>
              <p className="mt-0.5 text-sm text-slate-500">Une question, une réponse.</p>
            </div>
          </div>
          <Button size="sm" onClick={() => setModal({ mode: 'add' })}>
            <Plus className="size-4" /> Ajouter
          </Button>
        </div>

        {qas.length > 3 && (
          <div className="border-b border-slate-100 px-4 py-3">
            <SearchInput value={query} onChange={setQuery} placeholder="Rechercher une question…" />
          </div>
        )}

        {qas.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-12 text-slate-400">
            <MessageSquarePlus className="size-8" />
            <p className="text-sm">Aucune question pour l'instant. Ajoutez la première.</p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-10 text-slate-400">
            <p className="text-sm">Aucune question ne correspond à « {query} ».</p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((qa, idx) => {
              const open = expanded.has(qa.id);
              return (
                <li key={qa.id} className="group flex items-start gap-2 px-4 py-3.5">
                  {!searching && (
                    <div className="mt-1 hidden shrink-0 flex-col gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 sm:flex">
                      <button onClick={() => move(qa.id, -1)} disabled={idx === 0} aria-label="Monter" className="text-slate-400 hover:text-slate-600 disabled:opacity-30"><ChevronUp className="size-3.5" /></button>
                      <button onClick={() => move(qa.id, 1)} disabled={idx === filtered.length - 1} aria-label="Descendre" className="text-slate-400 hover:text-slate-600 disabled:opacity-30"><ChevronDown className="size-3.5" /></button>
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <button onClick={() => toggleExpanded(qa.id)} aria-expanded={open} className="block w-full text-left">
                      <span className="block truncate text-sm font-medium text-slate-800">{qa.question}</span>
                      <span className={`mt-1 block text-sm leading-relaxed text-slate-500 ${open ? 'whitespace-pre-wrap' : 'truncate'}`}>{qa.answer}</span>
                    </button>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
                    <button onClick={() => duplicate(qa.id)} className="p-1.5 rounded text-slate-400 hover:text-brand-600 hover:bg-brand-50" aria-label="Dupliquer"><Copy className="size-3.5" /></button>
                    <button onClick={() => setModal({ mode: 'edit', qa })} className="p-1.5 rounded text-slate-400 hover:text-brand-600 hover:bg-brand-50" aria-label="Modifier"><Pencil className="size-3.5" /></button>
                    <button onClick={() => remove(qa.id)} className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50" aria-label="Supprimer"><Trash2 className="size-3.5" /></button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      {modal.mode !== 'closed' && (
        <QAModal
          initial={modal.mode === 'edit' ? modal.qa : undefined}
          onSave={save}
          onClose={() => setModal({ mode: 'closed' })}
        />
      )}
    </>
  );
}

// Chat de test intégré à l'onglet Base de connaissances.
function ChatPanel({
  qas, blocs, companyName, prixM2, tarifs,
}: {
  qas: QA[];
  blocs: MessageBloc[];
  companyName: string;
  prixM2: string;
  tarifs: TarifM2[];
}) {
  const cfg = useMemo(
    () => ({ companyName, qas, blocs, prixM2: prixM2 || undefined, tarifs }),
    [companyName, qas, blocs, prixM2, tarifs],
  );
  const { messages, busy, send } = useChatConversation(cfg);
  const [input, setInput] = useState('');
  const starters = useMemo(() => starterSuggestions(qas, blocs, prixM2 || undefined, tarifs), [qas, blocs, prixM2, tarifs]);

  return (
    <div className="mx-4 mb-4 flex min-h-[26rem] flex-1 flex-col overflow-hidden rounded-xl border border-slate-200 bg-white" style={accentStyle('#EA580C')}>
      <ChatThread
        messages={messages}
        busy={busy}
        input={input}
        onInput={setInput}
        onSend={(text) => { setInput(''); send(text); }}
        starters={starters}
        placeholder="Tapez votre question…"
        emptyState={
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 py-10 text-center">
            <MessageSquare className="size-10 text-slate-400" strokeWidth={1.5} />
            <p className="text-base font-semibold text-slate-900">Démarrez une conversation</p>
            <p className="text-sm text-slate-500">
              Posez une question pour tester.
            </p>
          </div>
        }
      />
    </div>
  );
}

// ─── Onglet Aperçu chat ───────────────────────────────────────────────────────

function PreviewTab({
  qas, blocs, companyName, prixM2, tarifs,
}: {
  qas: QA[];
  blocs: MessageBloc[];
  companyName: string;
  prixM2: string;
  tarifs: TarifM2[];
}) {
  // Sans companyPublicId : aperçu sur la BDC non sauvegardée
  const cfg = useMemo(
    () => ({ companyName, qas, blocs, prixM2: prixM2 || undefined, tarifs }),
    [companyName, qas, blocs, prixM2, tarifs],
  );
  const { messages, busy, send, reset } = useChatConversation(cfg);
  const [input, setInput] = useState('');
  const [debug, setDebug] = useState(false);
  const starters = useMemo(() => starterSuggestions(qas, blocs, prixM2 || undefined, tarifs), [qas, blocs, prixM2, tarifs]);

  const handleSend = (text: string) => {
    setInput('');
    send(text);
  };

  return (
    <div className="flex max-w-5xl flex-col gap-6 lg:flex-row">
      <div className="flex flex-1 flex-col">
        <Card padded={false} className="flex flex-col overflow-hidden" style={{ ...accentStyle('#EA580C'), height: 560 }}>
          {/* Header */}
          <div className="flex items-center justify-between bg-[var(--chat-accent)] px-4 py-3 text-white">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-full bg-white/20">
                <Bot className="size-4" />
              </span>
              <div>
                <p className="text-sm font-semibold leading-none">Assistant</p>
                <p className="mt-0.5 text-xs text-white/70">Répond instantanément</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setDebug((d) => !d)}
                title="Voir d'où vient chaque réponse" aria-label="Voir d'où vient chaque réponse" aria-pressed={debug}
                className={`grid size-7 place-items-center rounded-md transition-colors ${debug ? 'bg-white/25 text-white' : 'text-white/70 hover:bg-white/15 hover:text-white'}`}
              >
                <Bug className="size-4" />
              </button>
              <button onClick={() => { reset(); setInput(''); }} title="Recommencer la conversation" aria-label="Recommencer la conversation" className="grid size-7 place-items-center rounded-md text-white/70 transition-colors hover:bg-white/15 hover:text-white">
                <RefreshCw className="size-4" />
              </button>
            </div>
          </div>

          <ChatThread
            messages={messages}
            busy={busy}
            input={input}
            onInput={setInput}
            onSend={handleSend}
            starters={starters}
            renderAfterBot={(msg) =>
              debug && msg.source ? (
                <div className="ml-9">
                  <DebugBadge via={msg.via} source={msg.source} score={msg.score} />
                </div>
              ) : null
            }
          />
        </Card>
      </div>

      {/* Panneau latéral — horizontal sur mobile/tablette, vertical sur desktop */}
      <div className="flex shrink-0 flex-row flex-wrap gap-4 lg:w-60 lg:flex-col">
        <Card>
          <p className="text-sm text-slate-600">Écrivez comme un client. Une réponse fausse ? Corrigez-la dans Base de connaissances.</p>
        </Card>
      </div>
    </div>
  );
}

// ─── Composants utilitaires ───────────────────────────────────────────────────

// Libellés lisibles des sources de matching (mode debug).
const SOURCE_LABELS: Record<MatchSource, string> = {
  greeting: 'Réponse de politesse',
  thanks: 'Réponse de politesse',
  price: 'Vos prix au m²',
  bloc: 'Un message avec boutons',
  qa: 'Une question fréquente',
  fallback: 'Rien trouvé : à ajouter dans la base',
};

// Petit badge affichant l'origine de la réponse + le score local (mode debug).
function DebugBadge({ via, source, score }: { via?: 'api' | 'local'; source: MatchSource; score?: number }) {
  const tone = source === 'fallback' ? 'bg-red-50 text-red-600 border-red-200' : 'bg-slate-100 text-slate-600 border-slate-200';
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium ${tone}`}>
        Source : {SOURCE_LABELS[source]}
      </span>
      {via === 'local' && typeof score === 'number' && (source === 'qa' || source === 'bloc') && (
        <span className="text-slate-500">
          {score >= 0.75 ? 'Correspondance sûre' : score >= 0.5 ? 'Correspondance probable' : 'Correspondance faible'}
        </span>
      )}
    </div>
  );
}

// ─── Onglet Partager & intégrer ───────────────────────────────────────────────

// API sur la même origine (BASE_URL vide) : le snippet embarqué a besoin d'une URL absolue.
const API_BASE = BASE_URL || window.location.origin;
const WIDGET_SRC = widgetScriptUrl(API_BASE, import.meta.env.VITE_WIDGET_URL as string | undefined);

// Champ en lecture seule + bouton copier (lien ou snippet).
function CopyRow({ value, mono }: { value: string; mono?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* presse-papiers indisponible */
    }
  };
  return (
    <div className="flex items-stretch gap-2">
      <pre className={`flex-1 overflow-x-auto rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-slate-700 ${mono ? 'text-xs whitespace-pre' : 'text-sm whitespace-pre-wrap break-all'}`}>
        {value}
      </pre>
      <Button size="sm" variant="secondary" onClick={copy} className="shrink-0">
        {copied ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
        {copied ? 'Copié' : 'Copier'}
      </Button>
    </div>
  );
}

function ShareTab({
  qas, blocs, prixM2, tarifs, primaryColor, publicId, onSaved,
}: {
  qas: QA[];
  blocs: MessageBloc[];
  prixM2: string;
  tarifs: TarifM2[];
  primaryColor: string;
  publicId?: string;
  onSaved: () => void;
}) {
  const canPublish = Boolean(publicId);
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const link = `${origin}/c/${publicId ?? 'VOTRE_ID'}`;
  const snippet =
    `<script type="module" src="${WIDGET_SRC}"\n` +
    `        data-company="${publicId ?? 'VOTRE_ID'}"\n` +
    `        data-api="${API_BASE}"></script>`;

  const [status, setStatus] = useState<'idle' | 'saving' | 'ok' | 'error'>('idle');

  const publish = async () => {
    if (!canPublish) return;
    setStatus('saving');
    try {
      await api.put('/api/v1/widget/settings', toSettingsBody(qas, blocs, prixM2, tarifs, primaryColor));
      onSaved();
      setStatus('ok');
    } catch {
      setStatus('error');
    }
  };

  return (
    <div className="grid max-w-6xl grid-cols-1 gap-4 lg:grid-cols-2 [&>*]:min-w-0">
      {/* Étape 1 — publier */}
      <Card padded={false} className="lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 font-mono text-sm text-slate-400 tabular-nums">1</span>
          <div>
            <h2 className="text-base font-medium text-slate-900">Publier votre assistant</h2>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={publish} disabled={!canPublish || status === 'saving'}>
            {status === 'saving' ? 'Publication…' : 'Publier maintenant'}
          </Button>
          {status === 'ok' && <span className="text-sm font-medium text-emerald-600">Assistant publié</span>}
          {status === 'error' && <span className="text-sm font-medium text-red-600">Échec de la publication</span>}
        </div>
        </div>
      </Card>

      {/* Étape 2 — lien partageable (sans site web) */}
      <Card padded={false}>
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <span className="mt-0.5 font-mono text-sm text-slate-400 tabular-nums">2</span>
          <div>
            <h2 className="text-base font-medium text-slate-900">Lien à donner à vos clients</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              À envoyer par SMS, e-mail ou réseaux.
            </p>
          </div>
        </div>
        <div className="flex flex-col gap-3 px-5 py-4">
          <CopyRow value={link} />
          <a href={link} target="_blank" rel="noreferrer" className="text-sm font-medium text-brand-600 hover:text-brand-800">
            Ouvrir le chat
          </a>
        </div>
      </Card>

      {/* Étape 3 — widget embarqué (site web) */}
      <Card padded={false}>
        <div className="flex items-start gap-3 border-b border-slate-100 px-5 py-4">
          <span className="mt-0.5 font-mono text-sm text-slate-400 tabular-nums">3</span>
          <div>
            <h2 className="text-base font-medium text-slate-900">Widget sur votre site</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              À coller sur votre site, avant <code className="rounded bg-slate-100 px-1 py-0.5 text-xs">&lt;/body&gt;</code>.
            </p>
          </div>
        </div>
        <div className="px-5 py-4">
          <CopyRow value={snippet} mono />
        </div>
      </Card>
    </div>
  );
}

// ─── Modale Q&R ──────────────────────────────────────────────────────────────

function QAModal({ initial, onSave, onClose }: { initial?: QA; onSave: (q: string, a: string) => void; onClose: () => void }) {
  const [question, setQuestion] = useState(initial?.question ?? '');
  const [answer, setAnswer] = useState(initial?.answer ?? '');
  const [errors, setErrors] = useState<{ question?: string; answer?: string }>({});

  const validate = () => {
    const e: typeof errors = {};
    if (!question.trim()) e.question = 'La question est requise.';
    if (!answer.trim()) e.answer = 'La réponse est requise.';
    setErrors(e);
    return !Object.keys(e).length;
  };

  const handleSubmit = (ev: React.FormEvent) => {
    ev.preventDefault();
    if (validate()) onSave(question.trim(), answer.trim());
  };

  return (
    <Modal open onClose={onClose} title={initial ? 'Modifier la question' : 'Nouvelle question'} size="md"
      footer={
        <div className="flex justify-end gap-3">
          <Button type="button" variant="secondary" onClick={onClose}>Annuler</Button>
          <Button type="submit" form="qa-form">{initial ? 'Enregistrer' : 'Ajouter'}</Button>
        </div>
      }
    >
      <form id="qa-form" onSubmit={handleSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Question" htmlFor="qa-q" required error={errors.question}>
          <Input id="qa-q" placeholder="Ex. Comment obtenir un devis ?" value={question} onChange={(e) => setQuestion(e.target.value)} invalid={!!errors.question} autoFocus />
        </Field>
        <Field label="Réponse" htmlFor="qa-a" required error={errors.answer}>
          <textarea id="qa-a" rows={5} placeholder="Rédigez la réponse que l'assistant donnera…" value={answer} onChange={(e) => setAnswer(e.target.value)}
            className={`w-full resize-y rounded-lg border px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 ${errors.answer ? 'border-red-400' : 'border-slate-300'}`}
          />
          {errors.answer && <p className="mt-1 text-xs text-red-500">{errors.answer}</p>}
        </Field>
      </form>
    </Modal>
  );
}
