import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  Bot,
  Building2,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  Download,
  FileText,
  Info,
  Lock,
  Maximize2,
  MessageSquare,
  MousePointer2,
  PanelLeftClose,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import { accentStyle } from '@/components/chat/accent';
import { Logo } from '@/components/Logo';
import { PageHeader } from '@/components/PageHeader';
import { PipelinePanel, STATUS_DOT } from '@/components/PipelinePanel';
import { StatCard } from '@/components/StatCard';
import { Card } from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/button-variants';
import { cn } from '@/lib/cn';
import { formatCurrency, formatDate, formatPercent } from '@/lib/format';
import { NAV_ITEMS } from '@/lib/nav';
import { computeQuoteTotals } from '@/lib/quote-math';
import { STATUS_META } from '@/lib/quote-status';
import type { Quote, QuoteStatus } from '@/types';

// Démo animée du parcours complet, rejouée avec les vrais composants du tableau de bord
// (logo, menu, cartes, panneau « Par statut ») et le balisage exact du chat et de la fiche devis.
// La scène est dessinée en 1280×800, comme l'app sur un écran de portable, puis mise à l'échelle.
// Données fictives : aucun appel à l'API.

const W = 1280;
const H = 800;
const DURATION = 23500;

// ─── Chronologie (ms) ─────────────────────────────────────────────────────────

const T = {
  widgetOpen: 1300,
  type1: [1700, 3300],
  send1: 3500,
  bot1: [3700, 4500],
  type2: [4900, 5400],
  send2: 5600,
  bot2: [5800, 6500],
  generate: 7300,
  bot3: [7400, 8300],
  toDashboard: 10000,
  newRequest: 10600,
  openQuote: 12500,
  lines: [12750, 12950, 13150],
  convTab: 14400,
  validate: 16600,
  toDashboard2: 16800,
  accepted: 19500,
} as const;

const CHAPTERS = [
  { at: 0, label: 'Le visiteur demande un devis' },
  { at: T.toDashboard, label: 'La demande arrive' },
  { at: T.openQuote, label: 'Vous relisez et envoyez' },
  { at: T.toDashboard2, label: 'Le client accepte' },
] as const;

// Curseur : position tenue jusqu'au point suivant (le déplacement est une transition CSS).
const CURSOR: readonly { at: number; x: number; y: number; click?: boolean }[] = [
  { at: 0, x: 760, y: 420 },
  { at: 500, x: 1214, y: 734 },
  { at: T.widgetOpen - 300, x: 1214, y: 734, click: true },
  { at: T.widgetOpen + 200, x: 1010, y: 770 },
  { at: 6600, x: 1036, y: 658 },
  { at: T.generate - 300, x: 1036, y: 658, click: true },
  { at: T.generate + 400, x: 760, y: 560 },
  { at: T.toDashboard, x: 700, y: 520 },
  { at: T.openQuote - 1100, x: 380, y: 434 },
  { at: T.openQuote - 500, x: 380, y: 434, click: true },
  { at: T.openQuote + 300, x: 760, y: 560 },
  { at: T.convTab - 700, x: 955, y: 141 },
  { at: T.convTab - 300, x: 955, y: 141, click: true },
  { at: T.convTab + 300, x: 820, y: 420 },
  { at: T.validate - 1100, x: 330, y: 743 },
  { at: T.validate - 400, x: 330, y: 743, click: true },
  { at: T.toDashboard2 + 200, x: 760, y: 600 },
];

// ─── Outils ───────────────────────────────────────────────────────────────────

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const progress = (t: number, [a, b]: readonly [number, number]) => clamp01((t - a) / (b - a));
const typed = (t: number, range: readonly [number, number], text: string) =>
  text.slice(0, Math.round(text.length * progress(t, range)));

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

// Valeur qui glisse vers sa cible en 700 ms (compteurs du tableau de bord).
function useTween(target: number) {
  const [value, setValue] = useState(target);
  const fromRef = useRef(target);
  useEffect(() => {
    const from = fromRef.current;
    if (from === target) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const k = clamp01((now - start) / 700);
      const v = from + (target - from) * (1 - (1 - k) ** 3);
      fromRef.current = v;
      setValue(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);
  return value;
}

// ─── Données fictives ─────────────────────────────────────────────────────────

const quote = (
  n: number,
  clientName: string,
  status: QuoteStatus,
  day: string,
  label: string,
  quantity: number,
  unitPrice: number,
  unit = 'm2',
  vatRate = 0.1,
): Quote => ({
  id: String(n),
  reference: `DEV-2026-00${n}`,
  clientName,
  status,
  vatRate,
  createdAt: `2026-11-${day}T09:00:00`,
  lines: [{ id: '1', label, quantity, unitPrice, unit }],
});

const BASE_QUOTES: readonly Quote[] = [
  quote(46, 'Camille Fontaine', 'en_attente', '26', 'Isolation murs intérieurs', 50, 31.4),
  quote(45, 'Julien Robert', 'pret', '25', 'Isolation rampants', 60, 39),
  quote(44, 'Marc Antoine', 'envoye', '24', 'Isolation combles perdus', 192, 30),
  quote(43, 'Lucie Girard', 'accepte', '21', 'Isolation plancher bas', 76, 30),
  quote(42, 'Restaurant Le Comptoir', 'refuse', '19', 'Faux plafond isolé', 70, 30),
  quote(41, 'Hugo Petit', 'brouillon', '18', 'Isolation garage', 91, 30),
];

const NEW_LINES = [
  {
    id: '1',
    label: 'Isolation combles perdus, laine soufflée',
    quantity: 80,
    unitPrice: 25,
    unit: 'm2',
  },
  {
    id: '2',
    label: 'Rehausse de trappe et repérage des spots',
    quantity: 1,
    unitPrice: 0,
    unit: 'flat',
  },
  { id: '3', label: 'Déplacement', quantity: 1, unitPrice: 40, unit: 'flat' },
];
const NEW_QUOTE: Quote = {
  id: '47',
  reference: 'DEV-2026-0047',
  clientName: 'Sophie Leroy',
  clientEmail: 'sophie.leroy@example.com',
  clientAddress: '12 rue Paul Bert, 69003 Lyon',
  status: 'pret',
  vatRate: 0.055,
  createdAt: '2026-11-27T22:04:00',
  lines: NEW_LINES,
};
const NEW_TOTALS = computeQuoteTotals(NEW_QUOTE);

function quotesAt(t: number): Quote[] {
  if (t < T.newRequest) return [...BASE_QUOTES];
  const status: QuoteStatus = t >= T.accepted ? 'accepte' : t >= T.validate ? 'envoye' : 'pret';
  return [{ ...NEW_QUOTE, status }, ...BASE_QUOTES];
}

// ─── Chat du site (balisage de ChatThread et HostedChat) ─────────────────────

const REQUEST = 'Bonjour, je voudrais isoler mes combles, environ 80 m².';
const POSTCODE = '69003';

type Msg = { role: 'bot' | 'user'; text: string; at: number; quote?: boolean };
const MESSAGES: readonly Msg[] = [
  {
    role: 'bot',
    at: 0,
    text: 'Bonjour ! Décrivez vos travaux, je vous prépare un devis estimatif.',
  },
  { role: 'user', at: T.send1, text: REQUEST },
  { role: 'bot', at: T.bot1[1], text: 'Très bien. Quel est le code postal du chantier ?' },
  { role: 'user', at: T.send2, text: POSTCODE },
  {
    role: 'bot',
    at: T.bot2[1],
    text: "Merci ! J'ai tout ce qu'il faut pour chiffrer vos travaux.",
  },
  {
    role: 'bot',
    at: T.bot3[1],
    text: 'Voici votre devis estimatif, calculé avec les tarifs de **Dupont Isolation**.',
    quote: true,
  },
];

function TypingDots() {
  return (
    <div className="flex items-center gap-1 px-1 py-0.5">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-1.5 animate-bounce rounded-full bg-slate-400"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </div>
  );
}

function BotText({ content }: { content: string }) {
  return (
    <p className="text-sm leading-relaxed text-slate-800">
      {content
        .split(/(\*\*[^*]+\*\*)/g)
        .map((part, i) =>
          part.startsWith('**') ? (
            <strong key={i}>{part.slice(2, -2)}</strong>
          ) : (
            <span key={i}>{part}</span>
          ),
        )}
    </p>
  );
}

function ChatQuoteCard() {
  return (
    <div className="lp-dash-pop ml-9 overflow-hidden rounded-xl border border-[var(--chat-accent-border)] bg-white shadow-sm">
      <div className="flex items-center justify-between bg-[var(--chat-accent-soft)] px-3.5 py-2">
        <span className="text-xs font-semibold whitespace-nowrap text-[var(--chat-accent)]">
          Devis estimatif D-2026-0047
        </span>
        <span className="text-sm font-bold text-slate-900">
          {formatCurrency(NEW_TOTALS.total)} TTC
        </span>
      </div>
      <ul className="divide-y divide-slate-100">
        {[
          { label: 'Isolation combles perdus · 80 m²', amount: 2000 },
          { label: 'Déplacement · 1 forfait', amount: 40 },
        ].map((l) => (
          <li key={l.label} className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs">
            <span className="min-w-0 flex-1 truncate text-slate-700">{l.label}</span>
            <span className="shrink-0 font-medium text-slate-900">{formatCurrency(l.amount)}</span>
          </li>
        ))}
      </ul>
      <div className="flex items-center justify-between px-3.5 py-2 text-xs text-slate-500">
        <span>Total HT {formatCurrency(NEW_TOTALS.subtotal)} · TVA 5,5%</span>
      </div>
    </div>
  );
}

function ChatBubbles({ t, transcript = false }: { t: number; transcript?: boolean }) {
  const visible = MESSAGES.filter((m) => t >= m.at);
  const loading = !transcript && [T.bot1, T.bot2, T.bot3].some(([a, b]) => t >= a && t < b);

  return (
    <div className="flex flex-1 flex-col justify-end gap-4 overflow-hidden p-4">
      {visible.map((msg) => (
        <div
          key={msg.at}
          className={cn(
            'flex',
            msg.role === 'user' ? 'justify-end' : 'justify-start',
            !transcript && 'lp-dash-pop',
          )}
        >
          <div className={cn('max-w-[85%]', msg.role === 'bot' && 'flex flex-col gap-2')}>
            {msg.role === 'bot' ? (
              <div className="flex items-end gap-2">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--chat-accent-soft)] text-[var(--chat-accent)]">
                  <Bot className="size-3.5" />
                </span>
                <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
                  <BotText content={msg.text} />
                </div>
              </div>
            ) : (
              <div className="rounded-2xl rounded-br-sm bg-[var(--chat-accent)] px-3.5 py-2.5 text-sm text-white">
                {msg.text}
              </div>
            )}
            {msg.quote && <ChatQuoteCard />}
          </div>
        </div>
      ))}
      {loading && (
        <div className="flex items-end gap-2">
          <span className="grid size-7 shrink-0 place-items-center rounded-full bg-[var(--chat-accent-soft)] text-[var(--chat-accent)]">
            <Bot className="size-3.5" />
          </span>
          <div className="rounded-2xl rounded-bl-sm border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
            <TypingDots />
          </div>
        </div>
      )}
    </div>
  );
}

function SiteScene({ t }: { t: number }) {
  const open = t >= T.widgetOpen;
  const draft =
    t < T.send1 ? typed(t, T.type1, REQUEST) : t < T.send2 ? typed(t, T.type2, POSTCODE) : '';
  const showGenerate = t >= T.bot2[1] && t < T.generate + 200;

  return (
    <div className="flex h-full flex-col bg-white">
      {/* Navigateur */}
      <div className="flex h-10 shrink-0 items-center gap-3 border-b border-slate-200 bg-slate-100 px-4">
        <span className="flex gap-1.5">
          <span className="size-3 rounded-full bg-rose-300" />
          <span className="size-3 rounded-full bg-amber-300" />
          <span className="size-3 rounded-full bg-emerald-300" />
        </span>
        <span className="ml-4 flex h-7 flex-1 items-center gap-1.5 rounded-md bg-white px-3 text-xs text-slate-500">
          <Lock className="size-3" strokeWidth={2} />
          dupont-isolation.fr
        </span>
      </div>

      {/* Site de l'artisan */}
      <div className="relative flex-1 overflow-hidden">
        <div className="flex items-center justify-between px-14 py-5 text-sm text-slate-600">
          <span className="text-lg font-semibold text-slate-900">Dupont Isolation</span>
          <span className="flex gap-8">
            <span>Prestations</span>
            <span>Réalisations</span>
            <span>Contact</span>
          </span>
        </div>
        {/* Visuel du site : une photo de chantier stylisée */}
        <div className="absolute top-[92px] right-14 h-[420px] w-[520px] overflow-hidden rounded-2xl bg-gradient-to-br from-amber-200 via-orange-200 to-stone-300">
          <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-stone-500/40 to-transparent" />
          <div className="absolute top-16 left-1/2 h-40 w-[26rem] -translate-x-1/2 bg-stone-100/70 [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
          <div className="absolute bottom-6 left-6 rounded-xl bg-white/90 px-4 py-3 text-sm shadow-lg">
            <p className="font-medium text-slate-900">« Devis reçu le soir même »</p>
            <p className="text-xs text-slate-500">Claire M., Villeurbanne · ★★★★★</p>
          </div>
        </div>
        <div className="px-14 pt-12">
          <p className="text-xs font-medium tracking-wide text-slate-500">
            ISOLATION · LYON ET ALENTOURS
          </p>
          <h4 className="mt-4 max-w-[34rem] text-5xl leading-[1.08] font-medium tracking-tight text-slate-900">
            Isolation de combles, votre devis en 2 minutes
          </h4>
          <p className="mt-5 max-w-[30rem] text-base leading-relaxed text-slate-600">
            Décrivez vos travaux à notre assistant : il vous répond tout de suite avec une
            estimation chiffrée à nos tarifs.
          </p>
          <div className="mt-8 flex gap-3">
            <span className="rounded-lg bg-slate-900 px-5 py-2.5 text-sm text-white">
              Nos prestations
            </span>
            <span className="rounded-lg border border-slate-300 px-5 py-2.5 text-sm text-slate-700">
              04 78 00 00 00
            </span>
          </div>
          <div className="mt-12 flex gap-10 text-sm text-slate-500">
            <span>
              <strong className="block text-2xl font-medium text-slate-900">1 200+</strong>chantiers
            </span>
            <span>
              <strong className="block text-2xl font-medium text-slate-900">4,9/5</strong>avis
              clients
            </span>
            <span>
              <strong className="block text-2xl font-medium text-slate-900">RGE</strong>certifié
            </span>
          </div>
        </div>

        {/* Widget : balisage de HostedChat + ChatThread */}
        {open ? (
          <div
            style={accentStyle('var(--color-brand-600)')}
            className="lp-dash-widget absolute right-6 bottom-5 flex h-[640px] w-[440px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between bg-[var(--chat-accent)] px-4 py-3 text-white">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-full bg-white/20">
                  <Bot className="size-5" />
                </span>
                <div>
                  <p className="text-sm leading-none font-semibold">Dupont Isolation</p>
                  <p className="mt-0.5 text-xs text-white/70">
                    Assistant IA · répond instantanément
                  </p>
                </div>
              </div>
              <X className="size-4 text-white/70" />
            </div>

            <ChatBubbles t={t} />

            {showGenerate && (
              <div className="lp-dash-pop border-t border-slate-100 px-3 pt-3">
                <span className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--chat-accent)] px-4 py-2.5 text-sm font-semibold text-white">
                  <FileText className="size-4" /> Générer mon devis estimatif
                </span>
              </div>
            )}

            <div className="border-t border-slate-200 p-3">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    'flex-1 truncate rounded-full border bg-slate-50 px-4 py-2 text-sm',
                    draft
                      ? 'border-[var(--chat-accent)] bg-white text-slate-800'
                      : 'border-slate-300 text-slate-400',
                  )}
                >
                  {draft || 'Écrivez votre question…'}
                  {draft && (
                    <span className="lp-dash-caret ml-px inline-block h-4 w-px translate-y-0.5 bg-slate-800" />
                  )}
                </span>
                <span
                  className={cn(
                    'grid size-9 shrink-0 place-items-center rounded-full bg-[var(--chat-accent)] text-white',
                    !draft && 'opacity-40',
                  )}
                >
                  <Send className="size-4" />
                </span>
              </div>
            </div>
            <p className="bg-slate-50 px-4 py-2 text-center text-[11px] text-slate-400">
              Propulsé par <span className="font-semibold text-slate-500">Quottra</span>
            </p>
          </div>
        ) : (
          <span
            style={accentStyle('var(--color-brand-600)')}
            className="lp-dash-pulse absolute right-8 bottom-8 grid size-16 place-items-center rounded-full bg-[var(--chat-accent)] text-white shadow-xl"
          >
            <MessageSquare className="size-7" strokeWidth={2} />
          </span>
        )}
      </div>
    </div>
  );
}

// ─── Tableau de bord (vrais composants) ──────────────────────────────────────

function AppShell({ active, children }: { active: string; children: ReactNode }) {
  return (
    <div className="flex h-full bg-slate-50 text-slate-900">
      {/* Balisage de Sidebar */}
      <aside className="bg-surface flex w-60 shrink-0 flex-col border-r border-slate-200">
        <div className="flex h-16 shrink-0 items-center px-5">
          <Logo />
        </div>
        <nav className="flex flex-1 flex-col gap-1 px-3 py-4">
          {NAV_ITEMS.map(({ label, icon: Icon }) => (
            <span
              key={label}
              className={cn(
                'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium',
                'before:bg-brand-600 before:absolute before:inset-y-1.5 before:-left-1 before:w-[3px] before:rounded-full',
                label === active
                  ? 'bg-slate-100 text-slate-900 before:opacity-100'
                  : 'text-slate-600 before:opacity-0',
              )}
            >
              <Icon className="size-[18px] shrink-0" />
              <span className="truncate">{label}</span>
            </span>
          ))}
        </nav>
        <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-400">
          <span>Quottra · v0.1</span>
          <PanelLeftClose className="size-4 text-slate-500" />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Balisage de Topbar */}
        <header className="bg-surface flex h-16 shrink-0 items-center gap-3 border-b border-slate-200 px-6">
          <span className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700">
            <Building2 className="size-4 text-slate-400" />
            Atelier Dupont
            <ChevronDown className="size-4 text-slate-400" />
          </span>
          <div className="flex-1" />
          <span className={buttonClasses('primary', 'sm')}>
            <Plus className="size-4" />
            Nouveau devis
          </span>
          <span className="flex items-center gap-1.5 px-1.5 py-1">
            <span className="bg-brand-100 text-brand-700 grid size-8 place-items-center rounded-full text-xs font-semibold">
              PD
            </span>
            <ChevronDown className="size-4 text-slate-400" />
          </span>
        </header>
        <main className="flex-1 overflow-hidden px-8 py-6">{children}</main>
      </div>
    </div>
  );
}

function Hot({ on, children }: { on: boolean; children: ReactNode }) {
  return (
    <div
      className={cn('rounded-card transition-shadow duration-500', on && 'ring-brand-200 ring-4')}
    >
      {children}
    </div>
  );
}

function DashboardScene({ t, frozen }: { t: number; frozen: number }) {
  const at = Math.min(t, frozen);
  const quotes = quotesAt(at);
  const totals = (s: QuoteStatus[]) =>
    quotes
      .filter((q) => s.includes(q.status))
      .reduce((sum, q) => sum + computeQuoteTotals(q).total, 0);
  const n = (s: QuoteStatus) => quotes.filter((q) => q.status === s).length;

  const pending = n('en_attente');
  const toValidate = n('pret');
  const inProgress = useTween(totals(['brouillon', 'en_attente', 'pret', 'envoye']));
  const rate = useTween(n('accepte') / (n('accepte') + n('refuse')));
  const recent = quotes.slice(0, 5);
  const fresh = (from: number) => at >= from && at < from + 2200;

  return (
    <AppShell active="Accueil">
      <PageHeader
        title="Atelier Dupont"
        action={
          (toValidate > 0 || pending > 0) && (
            <span
              key={toValidate > 0 ? 'valider' : 'traiter'}
              className="lp-dash-pop bg-brand-600 flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium text-white"
            >
              {toValidate > 0 ? `Valider ${toValidate} devis` : `Traiter ${pending} demandes`}
              <ArrowRight className="size-4" />
            </span>
          )
        }
      />

      <div className="grid grid-cols-4 gap-4">
        <StatCard label="Demandes en attente" value={String(pending)} />
        <Hot on={fresh(T.newRequest)}>
          <StatCard key={toValidate} label="À valider" value={String(toValidate)} />
        </Hot>
        <Hot on={fresh(T.validate)}>
          <StatCard label="En cours TTC" value={formatCurrency(inProgress)} />
        </Hot>
        <Hot on={fresh(T.accepted)}>
          <StatCard label="Acceptés" value={formatPercent(rate)} />
        </Hot>
      </div>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)_18rem] gap-4">
        <Card className="min-w-0" padded={false}>
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <h2 className="text-base font-medium text-slate-900">Derniers devis</h2>
            <span className="text-brand-600 flex items-center gap-1 text-sm font-medium">
              Voir tout
              <ArrowRight className="size-4" />
            </span>
          </div>
          <table className="w-full text-sm whitespace-nowrap">
            <thead>
              <tr className="bg-slate-50/60 text-left text-xs font-medium text-slate-500">
                <th className="px-4 py-2.5 font-medium">Client</th>
                <th className="px-4 py-2.5 font-medium">Date</th>
                <th className="px-4 py-2.5 font-medium">Statut</th>
                <th className="px-4 py-2.5 text-right font-medium">Montant TTC</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((q) => {
                const isNew = q.id === NEW_QUOTE.id;
                return (
                  <tr
                    key={q.id}
                    className={cn(
                      'border-t border-slate-100 transition-colors duration-500',
                      isNew && 'lp-dash-row',
                      isNew && at < T.openQuote && 'bg-brand-50/70',
                      isNew && fresh(T.accepted) && 'bg-emerald-50',
                    )}
                  >
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <span className="flex items-center gap-2">
                        {q.clientName}
                        {isNew && (
                          <span className="inline-flex items-center gap-1 text-xs font-normal text-slate-400">
                            <MessageSquare className="size-3.5" /> Chat
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(q.createdAt)}</td>
                    <td className="px-4 py-3">
                      <span
                        key={q.status}
                        className="lp-dash-pop flex items-center gap-2 text-slate-600"
                      >
                        <span className={cn('size-2 rounded-full', STATUS_DOT[q.status])} />
                        {STATUS_META[q.status].label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-base font-medium text-slate-900 tabular-nums">
                      {formatCurrency(computeQuoteTotals(q).total)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
        <div className="lp-dash-pipeline">
          <PipelinePanel quotes={quotes} />
        </div>
      </div>
    </AppShell>
  );
}

// ─── Fiche devis (balisage de QuoteFormModal) ────────────────────────────────

const inputCls =
  'flex h-10 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-900';

function FieldBox({
  label,
  value,
  className,
  required,
}: {
  label: string;
  value: string;
  className?: string;
  required?: boolean;
}) {
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <span className="text-sm font-medium text-slate-700">
        {label}
        {required && <span className="ml-0.5 text-rose-500">*</span>}
      </span>
      <span className={inputCls}>{value}</span>
    </div>
  );
}

const UNIT_LABEL: Record<string, string> = { m2: 'm²', flat: 'forfait' };

function QuoteModal({ t }: { t: number }) {
  const tab = t >= T.convTab ? 'Conversation' : 'Modifier';
  const shown = T.lines.filter((at) => t >= at).length;
  const sending = t >= T.validate - 400;

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center p-4">
      <div className="lp-dash-fade absolute inset-0 bg-slate-900/40" />
      <div className="lp-dash-modal rounded-card bg-surface shadow-pop relative flex h-[calc(100%-2rem)] w-full max-w-4xl flex-col">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-base font-semibold text-slate-900">Devis {NEW_QUOTE.reference}</h2>
          <X className="size-5 text-slate-400" />
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 py-4">
          <div className="mb-3 flex gap-1 rounded-lg bg-slate-100 p-1">
            {['Modifier', 'Aperçu PDF', 'Conversation'].map((label) => (
              <span
                key={label}
                className={cn(
                  'flex-1 rounded-md px-3 py-1.5 text-center text-sm font-medium transition-colors',
                  label === tab ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500',
                )}
              >
                {label}
              </span>
            ))}
          </div>

          {tab === 'Modifier' ? (
            <div className="grid grid-cols-2 items-start gap-x-4 gap-y-2.5">
              <div className="col-span-2 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600">
                <Bot className="text-brand-600 size-4 shrink-0" />
                Demande reçue par le chat du site le 27 nov. à 22:04 · chiffrée par l&rsquo;IA avec
                vos tarifs.
              </div>
              <FieldBox
                label="Client"
                value={NEW_QUOTE.clientName}
                required
                className="col-span-2"
              />
              <FieldBox label="Email du client" value={NEW_QUOTE.clientEmail ?? ''} />
              <FieldBox label="Valable jusqu'au" value="27/12/2026" />
              <FieldBox
                label="Adresse du client"
                value={NEW_QUOTE.clientAddress ?? ''}
                className="col-span-2"
              />

              <div className="col-span-2 mt-1">
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <p className="text-xs font-medium tracking-wide text-slate-400 uppercase">
                    Postes
                  </p>
                  <span className={cn(inputCls, 'h-8 w-56 justify-between text-slate-700')}>
                    + Depuis la grille… <ChevronDown className="size-4 text-slate-400" />
                  </span>
                </div>
                <div className="space-y-1.5">
                  {NEW_LINES.slice(0, shown).map((l) => (
                    <div key={l.id} className="lp-dash-row flex items-center gap-2">
                      <span className={cn(inputCls, 'min-w-0 flex-1 truncate')}>{l.label}</span>
                      <span className={cn(inputCls, 'w-24 justify-between')}>
                        {UNIT_LABEL[l.unit]} <ChevronDown className="size-4 text-slate-400" />
                      </span>
                      <span className={cn(inputCls, 'w-16')}>{l.quantity}</span>
                      <span className={cn(inputCls, 'w-24')}>{l.unitPrice}</span>
                      <span className={cn(inputCls, 'w-24 justify-between')}>
                        5,5 % <ChevronDown className="size-4 text-slate-400" />
                      </span>
                      <span className="flex shrink-0 flex-col text-slate-300">
                        <ChevronUp className="size-3.5" />
                        <ChevronDown className="size-3.5" />
                      </span>
                      <span className="grid size-9 shrink-0 place-items-center text-slate-400">
                        <Trash2 className="size-4" />
                      </span>
                    </div>
                  ))}
                </div>
                <span className="text-brand-600 mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium">
                  <Plus className="size-4" /> Ajouter une ligne
                </span>
              </div>

              <div className="col-span-2 space-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <div className="flex justify-between text-slate-500">
                  <span>Total HT</span>
                  <span className="font-medium text-slate-700 tabular-nums">
                    {formatCurrency(shown === 3 ? NEW_TOTALS.subtotal : 2000)}
                  </span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>TVA (5,5 %)</span>
                  <span className="font-medium text-slate-700 tabular-nums">
                    {formatCurrency(shown === 3 ? NEW_TOTALS.vat : 110)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-900">
                  <span>Total TTC</span>
                  <span className="tabular-nums">
                    {formatCurrency(shown === 3 ? NEW_TOTALS.total : 2110)}
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div
              style={accentStyle('var(--color-brand-600)')}
              className="lp-dash-pop flex min-h-0 flex-1 flex-col rounded-lg border border-slate-200 bg-slate-50/60"
            >
              <ChatBubbles t={DURATION} transcript />
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 px-5 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex gap-2">
              <span className={buttonClasses('secondary', 'sm')}>
                <Download className="size-4" />
                PDF
              </span>
              <span
                className={cn(
                  buttonClasses('primary', 'sm'),
                  sending && 'bg-brand-700 ring-brand-200 ring-4',
                )}
              >
                Valider et envoyer
              </span>
              <span className={buttonClasses('primary', 'sm')}>
                <Send className="size-4" />
                Envoyer par e-mail
              </span>
            </div>
            <div className="flex gap-2">
              <span className={buttonClasses('ghost', 'sm')}>Annuler</span>
              <span className={buttonClasses('primary', 'sm')}>Enregistrer</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Notifications (balisage de Toaster) ─────────────────────────────────────

const TOASTS: readonly {
  from: number;
  to: number;
  tone: 'success' | 'info';
  title: string;
  description?: string;
}[] = [
  {
    from: T.newRequest,
    to: T.openQuote - 600,
    tone: 'info',
    title: 'Nouvelle demande de devis',
    description: 'Sophie Leroy, via le chat de votre site',
  },
  {
    from: T.toDashboard2,
    to: T.toDashboard2 + 2600,
    tone: 'success',
    title: 'Devis envoyé',
    description: NEW_QUOTE.clientEmail,
  },
  {
    from: T.accepted,
    to: DURATION,
    tone: 'success',
    title: `Devis ${NEW_QUOTE.reference} : accepté`,
    description: 'Sophie Leroy a accepté votre devis',
  },
];

function Toast({ t }: { t: number }) {
  const toast = TOASTS.find((x) => t >= x.from && t < x.to);
  if (!toast) return null;
  const Icon = toast.tone === 'success' ? CircleCheck : Info;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 flex flex-col items-end p-6">
      <div
        key={toast.title}
        className="toast-enter rounded-card bg-surface shadow-pop flex w-full max-w-sm items-start gap-3 border border-slate-200 px-4 py-3"
      >
        <Icon
          className={cn(
            'mt-0.5 size-4 shrink-0',
            toast.tone === 'success' ? 'text-emerald-600' : 'text-brand-600',
          )}
        />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-slate-900">{toast.title}</p>
          {toast.description && (
            <p className="mt-0.5 text-sm text-slate-500">{toast.description}</p>
          )}
        </div>
        <X className="size-4 text-slate-400" />
      </div>
    </div>
  );
}

// ─── Scène ────────────────────────────────────────────────────────────────────

function Stage({ t, showCursor }: { t: number; showCursor: boolean }) {
  const onSite = t < T.toDashboard;
  const modalOpen = t >= T.openQuote && t < T.toDashboard2;
  const cur = [...CURSOR].reverse().find((c) => t >= c.at) ?? CURSOR[0];

  return (
    <div
      aria-hidden="true"
      inert
      className="lp-dash-app relative overflow-hidden bg-slate-50 text-left select-none"
      style={{ width: W, height: H }}
    >
      <div className={cn('lp-dash-scene absolute inset-0', onSite && 'is-active')}>
        <SiteScene t={onSite ? t : T.toDashboard - 1} />
      </div>
      <div className={cn('lp-dash-scene absolute inset-0', !onSite && 'is-active')}>
        <DashboardScene t={t} frozen={onSite ? 0 : DURATION} />
        {modalOpen && <QuoteModal t={t} />}
      </div>

      <Toast t={t} />

      {showCursor && (
        <span
          className="lp-dash-cursor pointer-events-none absolute top-0 left-0 z-30"
          style={{ transform: `translate(${cur.x}px, ${cur.y}px)` }}
        >
          {cur.click && t < cur.at + 700 && (
            <span
              key={cur.at}
              className="lp-dash-click absolute -top-3.5 -left-3.5 size-7 rounded-full"
            />
          )}
          <MousePointer2
            className="size-6 fill-slate-900 text-white drop-shadow"
            strokeWidth={1.5}
          />
        </span>
      )}
    </div>
  );
}

// ─── Lecteur ──────────────────────────────────────────────────────────────────

function Player({
  large = false,
  suspended = false,
  onExpand,
  onClose,
}: {
  large?: boolean;
  suspended?: boolean;
  onExpand?: () => void;
  onClose?: () => void;
}) {
  const rootRef = useRef<HTMLElement | null>(null);
  const reduced = usePrefersReducedMotion();
  const [scale, setScale] = useState(1);
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false);
  const [t, setT] = useState(0);

  // Mouvement réduit : pas de lecture automatique, on montre la fin du parcours.
  useEffect(() => {
    if (reduced) {
      setPaused(true);
      setT(DURATION - 1);
    }
  }, [reduced]);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const update = () => setScale(el.clientWidth / W || 1);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (el === null || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      {
        threshold: 0.3,
      },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const running = inView && !paused && !suspended;

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(now - last, 100);
      last = now;
      setT((v) => (v + dt) % DURATION);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [running]);

  const chapter = CHAPTERS.reduce((last, c, i) => (t >= c.at ? i : last), -1);
  const btn =
    'flex h-9 items-center justify-center gap-1.5 rounded-lg bg-slate-800 px-2.5 text-[13px] text-white transition-colors hover:bg-slate-700 active:bg-slate-900';

  return (
    <figure
      ref={rootRef as never}
      className={cn('w-full min-w-0', large && 'rounded-card overflow-hidden bg-slate-900')}
    >
      <figcaption className="sr-only">
        Démonstration animée : un visiteur demande un devis dans le chat du site de l&rsquo;artisan
        et reçoit une estimation chiffrée ; la demande arrive dans le tableau de bord,
        l&rsquo;artisan relit le devis et la conversation puis l&rsquo;envoie, et le client
        l&rsquo;accepte.
      </figcaption>

      <div
        className={cn(
          'relative overflow-hidden bg-slate-950',
          !large && 'rounded-card border border-slate-700',
        )}
        style={{ height: H * scale }}
      >
        <div
          className="absolute top-0 left-0 origin-top-left"
          style={{ transform: `scale(${scale})` }}
        >
          <Stage t={t} showCursor={!reduced} />
        </div>
      </div>

      {/* Commandes : lecture, chapitres, agrandissement */}
      <div className={cn('mt-3 flex items-center gap-2', large && 'mt-0 px-3 py-3')}>
        <button
          type="button"
          onClick={() => setPaused((v) => !v)}
          aria-label={paused ? 'Lire la démonstration' : 'Mettre la démonstration en pause'}
          className={cn(btn, 'w-9 shrink-0 px-0')}
        >
          {paused ? (
            <Play className="size-4" strokeWidth={2} />
          ) : (
            <Pause className="size-4" strokeWidth={2} />
          )}
        </button>

        <ol className="flex min-w-0 flex-1 gap-1.5" aria-label="Étapes de la démonstration">
          {CHAPTERS.map((c, i) => {
            const end = CHAPTERS[i + 1]?.at ?? DURATION;
            const fill = i < chapter ? 1 : i === chapter ? clamp01((t - c.at) / (end - c.at)) : 0;
            return (
              <li key={c.label} className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setT(c.at)}
                  aria-current={i === chapter ? 'step' : undefined}
                  className="group block w-full cursor-pointer py-1 text-left"
                >
                  <span className="block h-1 overflow-hidden rounded-full bg-slate-700">
                    <span
                      className="block h-full rounded-full bg-white"
                      style={{ width: `${fill * 100}%` }}
                    />
                  </span>
                  <span
                    className={cn(
                      'mt-1.5 hidden truncate text-[12px] transition-colors sm:block',
                      i === chapter ? 'text-white' : 'text-slate-400 group-hover:text-slate-200',
                    )}
                  >
                    {i + 1}. {c.label}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        {onExpand && (
          <button
            type="button"
            onClick={onExpand}
            aria-label="Agrandir la démonstration"
            className={cn(btn, 'shrink-0')}
          >
            <Maximize2 className="size-4" strokeWidth={1.75} />
            <span className="hidden sm:inline">Agrandir</span>
          </button>
        )}
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer la démonstration"
            className={cn(btn, 'w-9 shrink-0 px-0')}
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        )}
        {large && reduced && (
          <button
            type="button"
            onClick={() => setT(0)}
            aria-label="Revenir au début"
            className={cn(btn, 'w-9 px-0')}
          >
            <RotateCcw className="size-4" strokeWidth={2} />
          </button>
        )}
      </div>
    </figure>
  );
}

export default function DashboardDemo() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    document.documentElement.style.overflow = 'hidden';
    setOpen(true);
    dialogRef.current?.showModal();
  };
  const close = () => dialogRef.current?.close();

  useEffect(() => {
    const dialog = dialogRef.current;
    const onClose = () => {
      document.documentElement.style.overflow = '';
      setOpen(false);
    };
    dialog?.addEventListener('close', onClose);
    return () => {
      dialog?.removeEventListener('close', onClose);
      document.documentElement.style.overflow = '';
    };
  }, []);

  return (
    <>
      <Player suspended={open} onExpand={show} />

      <dialog
        ref={dialogRef}
        aria-label="Démonstration agrandie"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        className="m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-slate-950/90"
      >
        <div className="relative w-[min(94vw,calc((92dvh-3.75rem)*1.6))]">
          {open && <Player large onClose={close} />}
        </div>
      </dialog>
    </>
  );
}
