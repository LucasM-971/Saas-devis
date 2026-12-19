import {
  useState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useReducer,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { Bot, Check, MessageSquare, Send, X, BatteryFull, Calculator, Menu, Pause, Play, Signal, Wifi } from '@/lib/icons';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/cn';
import type { PlatformStats, PublicPlan } from '@/types';
import './landing.css';
import { accentStyle } from '@/components/chat/accent';
import {
  ChatBotMessage,
  ChatChips,
  ChatComposer,
  ChatEstimate,
  ChatGenerate,
  ChatPoweredBy,
  ChatTyping,
  ChatUserMessage,
  type ChatEstimateData,
} from './landing/ChatDemo';
import DashboardDemo from './landing/DashboardDemo';

// Espace insécable entre un montant et son unité.
const NBSP = String.fromCharCode(160);

// Rang dans une animation en escalier (lu par landing.css via --i).
const step = (i: number) => ({ '--i': i }) as CSSProperties;

// ─── Révélation au scroll (légère, désactivée si reduced-motion) ──────────────

function Reveal({
  children,
  className,
  i = 0,
  as: Tag = 'div',
}: {
  children: ReactNode;
  className?: string;
  i?: number;
  as?: 'div' | 'section' | 'article' | 'li';
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (el === null) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setVisible(true);
            observer.disconnect();
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -40px 0px' },
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <Tag
      ref={ref as never}
      style={step(i)}
      className={cn('lp-reveal', visible && 'is-visible', className)}
    >
      {children}
    </Tag>
  );
}

// ─── Logo : wordmark seul ──────────────────────────────────────────────────────

function QuottraLogo({ inverted = false }: { inverted?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-[15px] font-medium',
        inverted ? 'text-white' : 'text-slate-900',
      )}
    >
      <svg viewBox="0 0 24 24" className="text-slate-900 size-5" fill="none" aria-hidden="true">
        <path
          d="M6 7h11M6 12h13M6 17h8"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
      Quottra
    </span>
  );
}

// ─── Data ────────────────────────────────────────────────────────────────────

const STEPS = [
  {
    title: 'Votre client décrit son projet',
    desc: 'Sur votre site, à toute heure.',
    icon: MessageSquare,
  },
  {
    title: 'Votre grille calcule le prix',
    desc: "Au centime près. L'IA ne fixe aucun montant.",
    icon: Calculator,
  },
  { title: 'Vous relisez et envoyez', desc: 'Un clic, et votre client a son devis.', icon: Send },
] as const;

const PROMISES = [
  { title: 'Aucun prix inventé', desc: 'Mêmes informations, même devis, au centime près.' },
  { title: 'Aucune demande perdue', desc: 'Hors zone ou incomplète, elle devient un prospect.' },
  { title: 'Vous gardez votre logiciel', desc: 'Votre outil de facturation ne change pas.' },
] as const;

const METIERS = [
  {
    title: 'Rénovation énergétique',
    unit: 'm²',
    image:
      'https://images.pexels.com/photos/8853536/pexels-photo-8853536.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Deux techniciens installant des panneaux solaires sur un toit',
  },
  {
    title: 'Plomberie, chauffage, sanitaire',
    unit: 'prestation',
    image:
      'https://images.pexels.com/photos/6419128/pexels-photo-6419128.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Plombier installant des raccords de tuyauterie',
  },
  {
    title: 'Électricité',
    unit: 'point',
    image:
      'https://images.pexels.com/photos/257736/pexels-photo-257736.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Électricien intervenant sur un tableau électrique ouvert',
  },
  {
    title: 'Menuiserie, fenêtres, portes',
    unit: 'unité',
    image:
      'https://images.pexels.com/photos/28513061/pexels-photo-28513061.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Menuisier travaillant le bois dans son atelier',
  },
  {
    title: 'Peinture, revêtements sols et murs',
    unit: 'm²',
    image:
      'https://images.pexels.com/photos/6474471/pexels-photo-6474471.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Peintre appliquant de la peinture au rouleau sur un mur',
  },
  {
    title: 'Serrurerie, dépannage',
    unit: 'forfait',
    image:
      'https://images.pexels.com/photos/3276079/pexels-photo-3276079.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Gros plan sur une poignée et une serrure de porte',
  },
] as const;

const NAV_LINKS = [
  { label: 'Fonctionnement', href: '#fonctionnement' },
  { label: 'Métiers', href: '#metiers' },
  { label: 'Démo', href: '#demo' },
  { label: 'Tarifs', href: '#tarifs' },
] as const;

// Défilement animé vers une section ; respecte « mouvements réduits ».
function scrollToSection(e: React.MouseEvent<HTMLAnchorElement>, href: string) {
  const target = document.querySelector(href);
  if (!target) return;
  e.preventDefault();
  history.pushState(null, '', href);
  const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
  const startY = window.scrollY;
  const endY = target.getBoundingClientRect().top + startY - margin;
  const distance = endY - startY;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    window.scrollTo(0, endY);
    return;
  }
  // Durée proportionnelle à la distance (entre 0,7 et 1,4 s), courbe douce au départ et à l'arrivée.
  const duration = Math.min(1400, Math.max(700, Math.abs(distance) * 0.5));
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const start = performance.now();
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    window.scrollTo(0, startY + distance * ease(t));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// Hauteurs : 48px sur mobile, ~50px quand la racine passe à 18 puis 20px.
const btnBase =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,transform] duration-150 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100';
const btnPrimary = cn(btnBase, 'bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900');
const btnSecondary = cn(
  btnBase,
  'border border-slate-200 bg-surface text-slate-700 hover:bg-slate-50 active:bg-slate-100',
);
const btnDark = cn(btnBase, 'bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-800');
const btnSize = 'h-12 px-6 text-base md:h-11 xl:h-10';

const container = 'mx-auto w-full max-w-6xl px-5 sm:px-6';
const h2Cls =
  'text-balance text-3xl font-medium leading-[1.1] tracking-tight text-slate-900 [overflow-wrap:break-word] min-w-0 sm:text-4xl';

// ─── Sections ─────────────────────────────────────────────────────────────────

function Header() {
  const { isAuthenticated } = useAuth();
  const [scrolled, setScrolled] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const lastScrollY = useRef(0);
  const menuButton = useRef<HTMLButtonElement>(null);
  const [section, setSection] = useState('');

  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setMenuOpen(false);
      menuButton.current?.focus();
    };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [menuOpen]);

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      const current = NAV_LINKS.find(({ href }) => {
        const bounds = document.querySelector(href)?.getBoundingClientRect();
        return bounds && bounds.top <= 90 && bounds.bottom > 90;
      });
      setSection(current?.href ?? '');
      const goingDown = y > lastScrollY.current;
      setHidden(goingDown && y > 80);
      lastScrollY.current = y;
    };

    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isHidden = hidden && !menuOpen;

  return (
    <div className="sticky top-0 z-40">
      <header
        className={cn(
          'bg-white border-b focus-within:translate-y-0 transition-[border-color,translate] duration-300 ease-out motion-reduce:transition-none',
          scrolled ? 'border-slate-200' : 'border-transparent',
          isHidden && '-translate-y-full',
        )}
      >
        <div
          className={cn(
            container,
            'grid h-16 grid-cols-[1fr_auto] items-center md:grid-cols-[1fr_auto_1fr]',
          )}
        >
          <Link
            to="/"
            className="shrink-0 justify-self-start rounded-md"
            aria-label="Quottra, accueil"
          >
            <QuottraLogo />
          </Link>

          <nav className="hidden items-center gap-1 md:flex" aria-label="Sections">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(e) => scrollToSection(e, link.href)}
                aria-current={section === link.href ? 'location' : undefined}
                className="rounded-lg px-3 py-2 text-sm text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 aria-[current=location]:bg-brand-50 aria-[current=location]:text-slate-900"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center justify-end gap-6 md:flex">
            {isAuthenticated ? (
              <Link to="/dashboard" className={cn(btnDark, 'h-9 px-4 text-sm')}>
                Mon espace
              </Link>
            ) : (
              <>
                <Link
                  to="/login"
                  className="rounded-md text-sm text-slate-600 transition-colors hover:text-slate-900"
                >
                  Se connecter
                </Link>
                <Link to="/register" className={cn(btnDark, 'h-9 px-4 text-sm')}>
                  Essai gratuit
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="flex size-11 items-center justify-center justify-self-end rounded-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 active:bg-slate-200 disabled:opacity-50 md:hidden"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
            ref={menuButton}
            aria-controls="landing-menu"
            aria-expanded={menuOpen}
          >
            {menuOpen ? (
              <X className="size-5" strokeWidth={1.5} />
            ) : (
              <Menu className="size-5" strokeWidth={1.5} />
            )}
          </button>
        </div>

        <div id="landing-menu" inert={!menuOpen} className="menu-panel absolute inset-x-0 top-full shadow-lg max-h-[calc(100dvh-4rem)] overflow-auto border-t border-slate-200 bg-white md:hidden">
          <nav className="flex flex-col px-5 pt-2 pb-5" aria-label="Sections">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                onClick={(e) => {
                  setMenuOpen(false);
                  scrollToSection(e, link.href);
                }}
                aria-current={section === link.href ? 'location' : undefined}
                className="py-3 text-base text-slate-700 transition-colors hover:text-slate-900 aria-[current=location]:font-semibold aria-[current=location]:text-slate-900"
              >
                {link.label}
              </a>
            ))}
            <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200 pt-4">
              {isAuthenticated ? (
                <Link to="/dashboard" className={cn(btnDark, 'col-span-2 h-12 text-base')}>
                  Mon espace
                </Link>
              ) : (
                <>
                  <Link to="/login" className={cn(btnSecondary, 'h-12 text-base')}>
                    Se connecter
                  </Link>
                  <Link to="/register" className={cn(btnDark, 'h-12 text-base')}>
                    Essai gratuit
                  </Link>
                </>
              )}
            </div>
          </nav>
        </div>
      </header>
    </div>
  );
}

// ─── Hero : aperçu du widget de chat dans un iPhone en 3D ────────────────────

// Conversations d'exemple (données fictives), rendues avec les styles du vrai widget.
// wait : temps avant d'afficher l'étape (ms) ; typing : « en train d'écrire » avant le message.
type ChatStep =
  | {
      kind: 'bot';
      text: string;
      chips?: readonly string[];
      wait: number;
      typing?: boolean;
      quote?: boolean;
    }
  | { kind: 'user'; text: string; wait: number }
  | { kind: 'cta'; wait: number };

type ChatScript = { company: string; steps: readonly ChatStep[]; quote: ChatEstimateData };

const READ = 1600; // le visiteur lit avant de répondre
const THINK = 2600; // l'assistant « écrit »
// Durée de frappe du visiteur dans le champ de saisie.
const typeDuration = (text: string) => Math.min(1800, text.length * 45);
const userStep = (text: string): ChatStep => ({
  kind: 'user',
  text,
  wait: READ + typeDuration(text) + 400,
});

function script(
  company: string,
  request: string,
  question: string,
  postcode: string,
  quote: ChatEstimateData,
): ChatScript {
  return {
    company,
    quote,
    steps: [
      {
        kind: 'bot',
        text: `Bonjour ! Je suis l'assistant de ${company}. Comment puis-je vous aider ?`,
        chips: ['Obtenir un devis', 'Délais ?'],
        wait: 300,
      },
      userStep(request),
      { kind: 'bot', text: question, wait: THINK, typing: true },
      userStep(postcode),
      {
        kind: 'bot',
        text: 'Merci. Pour quand souhaitez-vous les travaux ?',
        wait: THINK,
        typing: true,
      },
      userStep('Le mois prochain, plutôt en semaine.'),
      {
        kind: 'bot',
        text: "Parfait, nous intervenons dans votre secteur à ces dates. J'ai tout ce qu'il faut pour chiffrer.",
        wait: THINK,
        typing: true,
      },
      { kind: 'cta', wait: 2000 },
      {
        kind: 'bot',
        text: `Voici votre devis estimatif, calculé avec les tarifs de **${company}**.`,
        wait: THINK + 400,
        typing: true,
        quote: true,
      },
    ],
  };
}

const CHAT_SCRIPTS: readonly ChatScript[] = [
  script(
    'Dupont Isolation',
    'Isoler mes combles, environ 80 m².',
    'Très bien. Quel est le code postal du chantier ?',
    '69003',
    {
      reference: 'D-2026-0142',
      total: `2${NBSP}152,20${NBSP}€ TTC`,
      footer: `Total HT 2${NBSP}040,00${NBSP}€ · TVA 5,5%`,
      lines: [
        { label: 'Isolation combles perdus · 80 m²', amount: `2${NBSP}000,00${NBSP}€` },
        { label: 'Déplacement · 1 forfait', amount: `40,00${NBSP}€` },
      ],
    },
  ),
  script(
    'Martin Plomberie',
    'Mon chauffe-eau de 200 L fuit, il faut le remplacer.',
    'Je comprends. Dans quelle commune se trouve le logement ?',
    '33000 Bordeaux',
    {
      reference: 'D-2026-0087',
      total: `1${NBSP}254,00${NBSP}€ TTC`,
      footer: `Total HT 1${NBSP}140,00${NBSP}€ · TVA 10%`,
      lines: [
        { label: 'Chauffe-eau électrique 200 L · 1 unité', amount: `890,00${NBSP}€` },
        { label: 'Pose et raccordement · 1 forfait', amount: `250,00${NBSP}€` },
      ],
    },
  ),
  script(
    'Morel Électricité',
    'Je voudrais ajouter 6 prises dans mon salon.',
    "C'est noté. Quel est votre code postal ?",
    '75011',
    {
      reference: 'D-2026-0213',
      total: `473,00${NBSP}€ TTC`,
      footer: `Total HT 430,00${NBSP}€ · TVA 10%`,
      lines: [
        { label: 'Création de prise · 6 points', amount: `390,00${NBSP}€` },
        { label: 'Déplacement · 1 forfait', amount: `40,00${NBSP}€` },
      ],
    },
  ),
];

const PAUSE_BETWEEN = 2500; // temps pour lire le devis avant la conversation suivante
const PHONE_LAYERS = Array.from({ length: 16 }, (_, i) => i + 1); // épaisseur du boîtier, 1,5px par couche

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

// Horloge du chat : conversation, message en cours et temps écoulé dans ce message.
type ChatClock = { idx: number; shown: number; elapsed: number };

function tickChat(c: ChatClock, dt: number): ChatClock {
  const steps = CHAT_SCRIPTS[c.idx].steps;
  const elapsed = c.elapsed + dt;
  if (c.shown >= steps.length) {
    return elapsed >= PAUSE_BETWEEN
      ? { idx: (c.idx + 1) % CHAT_SCRIPTS.length, shown: 0, elapsed: 0 }
      : { ...c, elapsed };
  }
  return elapsed >= steps[c.shown].wait
    ? { ...c, shown: c.shown + 1, elapsed: 0 }
    : { ...c, elapsed };
}

const CHAT_TICK = 50;

function PhoneChat() {
  const rootRef = useRef<HTMLElement | null>(null);
  const reduced = usePrefersReducedMotion();
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false); // bouton pause
  const [held, setHeld] = useState(false); // focus clavier dans la démo
  const [clock, tick] = useReducer(tickChat, { idx: 0, shown: 0, elapsed: 0 });

  // Ne joue que lorsque le téléphone est à l'écran.
  useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const observer = new IntersectionObserver(
      (entries) => setInView(entries.some((e) => e.isIntersecting)),
      { threshold: 0 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const running = inView && !paused && !held && !reduced;

  useEffect(() => {
    if (!running) return;
    // Temps réel écoulé (plafonné) : l'horloge reste juste même si le navigateur ralentit les minuteurs.
    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      tick(Math.min(now - last, 1000));
      last = now;
    }, CHAT_TICK);
    return () => window.clearInterval(id);
  }, [running]);

  const current = CHAT_SCRIPTS[clock.idx];
  // En mouvement réduit : la première conversation, terminée, sans boucle.
  const shown = reduced ? current.steps.length : clock.shown;
  const next = reduced ? undefined : current.steps[shown];
  const { elapsed } = clock;

  const dots = next?.kind === 'bot' && next.typing === true && elapsed >= 600;
  let draft = '';
  if (next?.kind === 'user') {
    const dur = typeDuration(next.text);
    const start = next.wait - dur - 400;
    draft = next.text.slice(
      0,
      Math.round(next.text.length * Math.min(1, Math.max(0, (elapsed - start) / dur))),
    );
  }
  // Le fil ne change qu'à chaque nouveau message : pas de re-rendu à chaque tic de l'horloge.
  const thread = useMemo(
    () => (
      <>
        {current.steps.slice(0, shown).map((s, i) => {
          if (s.kind === 'bot') {
            return (
              <ChatBotMessage key={i} compact text={s.text} className="lp-msg shrink-0">
                {s.chips && i === shown - 1 && <ChatChips compact chips={s.chips} />}
                {s.quote && <ChatEstimate compact quote={current.quote} className="lp-msg" />}
              </ChatBotMessage>
            );
          }
          if (s.kind === 'user') {
            return <ChatUserMessage key={i} compact text={s.text} className="lp-msg shrink-0" />;
          }
          return null;
        })}
      </>
    ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clock.idx, shown],
  );
  const cta = next?.kind === 'cta' && elapsed >= 250;
  const tapped = next?.kind === 'cta' && elapsed >= next.wait - 650;

  return (
    <figure
      ref={rootRef as never}
      data-slot="hero-demo"
      data-paused={running ? undefined : ''}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="lp-phone-stage relative mx-auto flex w-full min-w-0 flex-col items-center"
    >
      <figcaption className="sr-only">
        Exemples de conversations sur le site d&rsquo;un artisan : le visiteur décrit ses travaux à
        l&rsquo;assistant et reçoit un devis estimatif chiffré avec les tarifs de l&rsquo;artisan.
      </figcaption>

      <div className="lp-phone-in select-none" aria-hidden="true">
        <div className="lp-phone relative w-[18.5rem] sm:w-[19.5rem] lg:w-[16rem]">
          {/* Boîtier : couches empilées en profondeur pour une vraie tranche arrondie. */}
          {PHONE_LAYERS.map((z) => (
            <div
              key={z}
              className={cn(
                'absolute inset-0 rounded-[2.6rem]',
                z === PHONE_LAYERS.length
                  ? 'bg-slate-800'
                  : z <= 2 || z >= 14
                    ? 'bg-slate-500'
                    : 'bg-slate-400',
              )}
              style={{ transform: `translateZ(${-z * 1.5}px)` }}
            />
          ))}
          {/* Boutons latéraux, à mi-épaisseur. */}
          <span className="lp-phone-key absolute top-[17%] -left-[3px] h-[6%] w-[4px] rounded-l bg-slate-500" />
          <span className="lp-phone-key absolute top-[25%] -left-[3px] h-[9%] w-[4px] rounded-l bg-slate-500" />
          <span className="lp-phone-key absolute top-[36%] -left-[3px] h-[9%] w-[4px] rounded-l bg-slate-500" />
          <span className="lp-phone-key absolute top-[27%] -right-[3px] h-[13%] w-[4px] rounded-r bg-slate-500" />

          <div className="lp-phone-front relative rounded-[2.6rem] bg-slate-950 p-[0.55rem] ring-1 ring-slate-500">
            <div
              style={accentStyle('var(--color-brand-700)')}
              className="relative flex aspect-[9/19] flex-col overflow-hidden rounded-[2.1rem] bg-white"
            >
              {/* Barre d'état et Dynamic Island */}
              <div className="relative flex h-9 shrink-0 items-center justify-between bg-[var(--chat-accent)] px-6 pt-1 text-[0.6875rem] font-medium text-white">
                <span className="tabular-nums">22:04</span>
                <span className="absolute top-2 left-1/2 h-[1.15rem] w-[4.5rem] -translate-x-1/2 rounded-full bg-slate-950" />
                <span className="flex items-center gap-1">
                  <Signal className="size-3" strokeWidth={2.5} />
                  <Wifi className="size-3" strokeWidth={2.5} />
                  <BatteryFull className="size-3.5" strokeWidth={2} />
                </span>
              </div>

              {/* En-tête du widget (balisage de HostedChat) */}
              <div className="flex shrink-0 items-center gap-2.5 bg-[var(--chat-accent)] px-4 pt-1 pb-3 text-white">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/20">
                  <Bot className="size-4" strokeWidth={2} />
                </span>
                <span key={clock.idx} className="lp-msg min-w-0">
                  <span className="block truncate text-[0.8125rem] leading-tight font-semibold">
                    {current.company}
                  </span>
                  <span className="block truncate text-[0.6875rem] text-white/70">
                    Assistant IA · répond instantanément
                  </span>
                </span>
              </div>

              {/* Fil de discussion (balisage de ChatThread) : les derniers messages restent en bas. */}
              <div
                key={clock.idx}
                className="flex min-h-0 flex-1 flex-col justify-end gap-2.5 overflow-clip px-3 py-3"
              >
                {thread}
                {dots && <ChatTyping compact className="lp-msg shrink-0" />}
              </div>

              {cta && (
                <div className="lp-msg relative">
                  <ChatGenerate compact pressed={tapped} />
                  {tapped && (
                    <span className="lp-tap pointer-events-none absolute top-[calc(50%+0.25rem)] left-1/2 size-9 -translate-x-1/2 -translate-y-1/2 rounded-full" />
                  )}
                </div>
              )}

              <ChatComposer compact draft={draft} />
              <ChatPoweredBy compact />

              {/* Reflet sur la vitre */}
              <span className="lp-glass pointer-events-none absolute inset-0" />
            </div>
          </div>
        </div>
      </div>

      <span
        aria-hidden="true"
        className="lp-phone-floor -mt-3 h-6 w-44 rounded-[50%] bg-slate-950/45 blur-md lg:w-48"
      />

      {!reduced && (
        <button
          type="button"
          onClick={() => setPaused((p) => !p)}
          aria-pressed={paused}
          className="-mt-1 inline-flex h-11 items-center gap-2 rounded-lg px-3 text-sm text-white/85 transition-colors hover:text-white active:text-white/70 disabled:opacity-50 motion-reduce:transition-none"
        >
          {paused ? (
            <Play className="size-4" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Pause className="size-4" strokeWidth={1.75} aria-hidden="true" />
          )}
          {paused ? 'Reprendre la démo' : 'Mettre en pause'}
        </button>
      )}
    </figure>
  );
}

// Photo de chantier choisie par l'équipe, assombrie pour que le texte reste lisible.
const HERO_IMAGE =
  'https://images.unsplash.com/photo-1589939705384-5185137a7f0f?auto=format&fit=crop&w=1600&h=900&q=80';

function Hero() {
  return (
    <section className="relative isolate flex flex-1 items-center bg-slate-900">
      <img
        src={HERO_IMAGE}
        alt=""
        aria-hidden="true"
        width={1600}
        height={900}
        fetchPriority="high"
        className="absolute inset-0 -z-10 h-full w-full object-cover"
      />
      <div aria-hidden="true" className="absolute inset-0 -z-10 bg-slate-950/60" />

      <div
        className={cn(
          container,
          'grid gap-8 pt-10 pb-8 sm:pt-14 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:items-center lg:gap-12 lg:py-6',
        )}
      >
        <div className="min-w-0">
          <h1
            className="lp-enter max-w-[14ch] text-4xl leading-[1.06] font-medium tracking-tight text-balance [overflow-wrap:break-word] text-white sm:text-5xl lg:text-6xl"
            style={step(0)}
          >
            Vos visiteurs repartent avec un devis
          </h1>
          <p
            className="lp-enter mt-5 max-w-[32ch] text-lg text-pretty text-slate-200"
            style={step(1)}
          >
            Même à 22&nbsp;h, votre site chiffre la demande avec vos tarifs.
          </p>
          <div className="lp-enter mt-8 flex flex-col gap-3 sm:flex-row" style={step(2)}>
            <Link to="/register" className={cn(btnPrimary, btnSize)}>
              Essai gratuit 14 jours
            </Link>
            <a
              href="#demo"
              onClick={(e) => scrollToSection(e, '#demo')}
              className={cn(btnSecondary, btnSize, 'border-transparent')}
            >
              Voir la démo
            </a>
          </div>
        </div>

        <PhoneChat />
      </div>
    </section>
  );
}

// Compteurs réels, masqués s'ils sont vides
function MetricsBar() {
  const { data } = useApi<PlatformStats>('/api/v1/stats/platform');
  if (!data) return null;

  const fmt = new Intl.NumberFormat('fr-FR');
  const metrics = [
    { value: data.quotesGenerated, label: 'devis générés' },
    { value: data.companiesRegistered, label: 'entreprises inscrites' },
    { value: data.leadsCaptured, label: 'prospects captés' },
  ];
  if (metrics.every((m) => m.value === 0)) return null;

  return (
    <section className="bg-surface border-y border-slate-200">
      <dl className={cn(container, 'grid grid-cols-3 divide-x divide-slate-200')}>
        {metrics.map((m) => (
          <div
            key={m.label}
            className="flex flex-col-reverse items-center justify-end gap-1 px-2 py-6 text-center sm:flex-row-reverse sm:items-baseline sm:justify-center sm:gap-3"
          >
            <dt className="text-xs text-slate-500 sm:text-sm">{m.label}</dt>
            <dd className="text-2xl font-medium text-slate-900 tabular-nums sm:text-3xl">
              {fmt.format(m.value)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Steps() {
  return (
    <section id="fonctionnement" className="bg-surface scroll-mt-16 py-16 lg:py-24">
      <div className={container}>
        <Reveal>
          <h2 className={h2Cls}>De la demande au devis</h2>
        </Reveal>

        <ol className="rounded-card bg-surface mt-10 grid divide-y divide-slate-200 border border-slate-200 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {STEPS.map(({ title, desc, icon: Icon }, i) => (
            <Reveal as="li" i={i} key={title} className="flex flex-col gap-3 p-5 sm:p-6">
              <span className="flex items-center gap-3">
                <span className="bg-brand-50 text-slate-900 flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-medium tabular-nums">
                  {i + 1}
                </span>
                <Icon
                  className="size-5 shrink-0 text-slate-400"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </span>
              <h3 className="text-lg font-medium text-slate-900">{title}</h3>
              <p className="hidden text-base text-slate-600 sm:block">{desc}</p>
            </Reveal>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Promises() {
  return (
    <section className="bg-canvas py-16 lg:py-28">
      <div
        className={cn(
          container,
          'grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16',
        )}
      >
        <Reveal>
          <h2 className={cn(h2Cls, 'max-w-[16ch] sm:text-5xl')}>
            L&rsquo;IA ne touche pas à vos prix
          </h2>
        </Reveal>
        <dl className="divide-y divide-slate-200 border-y border-slate-200">
          {PROMISES.map((p, i) => (
            <Reveal
              key={p.title}
              i={i}
              className="grid gap-1 py-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6"
            >
              <dt className="text-lg font-medium text-slate-900">{p.title}</dt>
              <dd className="hidden text-base text-slate-600 sm:block">{p.desc}</dd>
            </Reveal>
          ))}
        </dl>
      </div>
    </section>
  );
}

function Metiers() {
  return (
    <section
      id="metiers"
      className="bg-surface scroll-mt-16 border-t border-slate-200 py-16 lg:py-24"
    >
      <div className={container}>
        <Reveal className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between sm:gap-8">
          <h2 className={h2Cls}>Votre métier, votre unité de prix</h2>
          <p className="hidden shrink-0 text-base text-slate-600 sm:block">
            Au m², au point, à l&rsquo;unité ou au forfait.
          </p>
        </Reveal>

        <ul
          className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6"
          aria-label="Métiers"
        >
          {METIERS.map((m, i) => (
            <Reveal
              as="li"
              i={i % 3}
              key={m.title}
              className="rounded-card bg-surface overflow-hidden border border-slate-200"
            >
              <img
                src={m.image}
                alt={m.alt}
                width={1000}
                height={750}
                className="aspect-[4/3] h-auto w-full object-cover"
                loading="lazy"
                decoding="async"
              />
              <div className="flex items-baseline justify-between gap-3 p-4">
                <h3 className="min-w-0 text-base font-medium text-slate-900">{m.title}</h3>
                <span className="shrink-0 text-sm text-slate-500 tabular-nums">
                  €&nbsp;/&nbsp;{m.unit}
                </span>
              </div>
            </Reveal>
          ))}
        </ul>

        <p className="mt-8 text-base text-slate-600">
          Un autre métier ?{' '}
          <Link
            to="/register"
            className="rounded-sm text-slate-900 underline decoration-slate-300 underline-offset-4 transition-colors hover:decoration-slate-900"
          >
            Créer mes prestations
          </Link>
        </p>
      </div>
    </section>
  );
}

// ─── Démo animée ─────────────────────────────────────────────────────────────

function DemoSection() {
  return (
    <section id="demo" className="scroll-mt-16 bg-slate-900 py-16 lg:py-24">
      <div
        className={cn(
          container,
          'grid items-center gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16',
        )}
      >
        <Reveal className="min-w-0">
          <h2 className="text-3xl leading-[1.1] font-medium tracking-tight text-balance [overflow-wrap:break-word] text-white sm:text-4xl">
            Le dashboard, tel que vous l’utiliserez
          </h2>
          <p className="mt-4 hidden text-lg text-slate-300 sm:block">
            Devis, prospects et statistiques, sans carte bancaire.
          </p>
          {/* Démo publique suspendue (compte démo absent en prod) : on renvoie vers l'inscription. */}
          <Link
            to="/register"
            className={cn(
              btnBase,
              btnSize,
              'bg-surface mt-8 w-full text-slate-900 hover:bg-slate-100 active:bg-slate-200 sm:w-auto',
            )}
          >
            Créer mon compte
          </Link>
        </Reveal>

        <Reveal i={1} className="min-w-0">
          <DashboardDemo />
        </Reveal>
      </div>
    </section>
  );
}

const planPriceFormat = new Intl.NumberFormat('fr-FR', {
  style: 'currency',
  currency: 'EUR',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
});

function Pricing() {
  const { isAuthenticated } = useAuth();
  const { data: plans, loading, refetch } = useApi<PublicPlan[]>('/api/v1/billing/plans');
  const [interval, setInterval] = useState<'monthly' | 'yearly'>('yearly');
  if (!plans?.length) {
    return (
      <section id="tarifs" className="bg-canvas scroll-mt-16 py-16 lg:py-24">
        <div className={container}>
          <h2 className={h2Cls}>Tarifs</h2>
          <p role="status" className="mt-4 text-slate-600">
            {loading ? 'Chargement des offres…' : 'Les offres sont momentanément indisponibles.'}
          </p>
          {!loading && (
            <button type="button" className={cn(btnSecondary, btnSize, 'mt-4')} onClick={refetch}>
              Réessayer
            </button>
          )}
        </div>
      </section>
    );
  }

  return (
    <section id="tarifs" className="bg-canvas scroll-mt-16 py-16 lg:py-24">
      <div className={container}>
        <Reveal>
          <h2 className={h2Cls}>Tarifs</h2>
          <div
            role="group"
            aria-label="Période de facturation"
            className="bg-surface mt-6 inline-flex gap-1 rounded-lg border border-slate-200 p-1"
          >
            {(['yearly', 'monthly'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={interval === option}
                onClick={() => setInterval(option)}
                className={cn(
                  'rounded-lg px-4 py-2.5 text-sm font-medium transition-colors',
                  interval === option
                    ? 'bg-brand-600 text-white'
                    : 'text-slate-600 hover:bg-slate-100',
                )}
              >
                {option === 'monthly' ? 'Mensuel' : 'Annuel'}
              </button>
            ))}
          </div>
        </Reveal>

        <div className="mt-8 grid gap-6 md:grid-cols-3 lg:mt-12 lg:gap-8">
          {plans.map((plan) => {
            const free = plan.priceMonthly === 0;
            const price = interval === 'yearly' ? plan.priceYearly : plan.priceMonthly;
            return (
              <div
                key={plan.id}
                className={cn(
                  'rounded-2xl bg-surface flex min-w-0 flex-col border p-5 shadow-card lg:p-7',
                  plan.featured ? 'border-brand-500 ring-1 ring-brand-500' : 'border-slate-200',
                )}
              >
                <div className="flex flex-wrap items-center gap-3">
                  <h3 className="text-2xl font-medium tracking-tight text-slate-900">
                    {plan.name}
                  </h3>
                  {plan.featured && (
                    <span className="bg-brand-50 text-slate-900 rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Recommandé
                    </span>
                  )}
                </div>
                <p className="mt-1 min-h-10 text-sm text-slate-600">{plan.tagline}</p>

                <div className="mt-6">
                  <p className="flex flex-wrap items-baseline gap-x-2">
                    {!free && interval === 'yearly' && (
                      <s className="text-sm text-slate-500 tabular-nums">
                        <span className="sr-only">Tarif mensuel : </span>
                        {planPriceFormat.format(plan.priceMonthly)}
                      </s>
                    )}
                    <span className="text-4xl font-medium text-slate-900 tabular-nums">
                      {planPriceFormat.format(price)}
                    </span>
                  </p>
                  <p className="mt-1 min-h-10 text-sm text-slate-600">
                    {free
                      ? 'sans carte bancaire'
                      : interval === 'yearly'
                        ? 'HT / mois en équivalent, facturé à l’année'
                        : 'HT / mois, facturé chaque mois'}
                  </p>
                </div>

                <Link
                  to={isAuthenticated ? '/dashboard/subscription' : '/register'}
                  className={cn('mt-6 w-full', btnSize, plan.featured ? btnPrimary : btnSecondary)}
                >
                  {isAuthenticated
                    ? 'Voir les offres'
                    : free
                      ? 'Commencer gratuitement'
                      : 'Démarrer l’essai'}
                </Link>

                {plan.features.length > 0 && (
                  <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-5 text-sm text-slate-700">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5">
                        <Check
                          className="text-slate-900 mt-0.5 size-4 shrink-0"
                          strokeWidth={2}
                          aria-hidden="true"
                        />
                        {f}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        <p className="mt-8 text-sm text-slate-500">
          Essai gratuit de 14 jours. Prix hors taxes,{' '}
          <Link to="/cgu" className="rounded-sm underline underline-offset-2 hover:text-slate-900">
            voir les CGV
          </Link>
          .
        </p>
      </div>
    </section>
  );
}

function CtaBand() {
  return (
    <section className="relative overflow-hidden bg-slate-900 py-20 lg:py-28">
      <img
        src="https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=1600&h=600&q=80"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover opacity-20 grayscale"
        loading="lazy"
      />
      <Reveal className={cn(container, 'relative')}>
        <h2 className="max-w-[18ch] text-3xl leading-[1.1] font-medium tracking-tight text-balance [overflow-wrap:break-word] text-white sm:text-5xl">
          Le premier qui répond décroche souvent le chantier
        </h2>
        <Link to="/register" className={cn(btnPrimary, btnSize, 'mt-8 w-full sm:w-auto')}>
          Commencer l&rsquo;essai
        </Link>
      </Reveal>
    </section>
  );
}

function Footer() {
  const linkCls = 'rounded-sm text-slate-500 transition-colors hover:text-slate-900';
  return (
    <footer className="bg-canvas border-t border-slate-200">
      <div className={cn(container, 'py-12')}>
        <div className="grid grid-cols-2 gap-8 sm:grid-cols-3 sm:gap-12">
          <div className="col-span-2 sm:col-span-1">
            <QuottraLogo />
          </div>

          <div>
            <h3 className="text-sm font-medium text-slate-900">Produit</h3>
            <ul className="mt-4 space-y-3 text-sm">
              <li>
                <a
                  href="#fonctionnement"
                  onClick={(e) => scrollToSection(e, '#fonctionnement')}
                  className={linkCls}
                >
                  Fonctionnement
                </a>
              </li>
              <li>
                <a
                  href="#tarifs"
                  onClick={(e) => scrollToSection(e, '#tarifs')}
                  className={linkCls}
                >
                  Tarifs
                </a>
              </li>
              <li>
                <Link to="/login" className={linkCls}>
                  Se connecter
                </Link>
              </li>
              <li>
                <Link to="/register" className={linkCls}>
                  Créer un compte
                </Link>
              </li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-medium text-slate-900">Légal</h3>
            <ul className="mt-4 space-y-3 text-sm">
              {[
                ['Mentions légales', '/mentions-legales'],
                ['CGU / CGV', '/cgu'],
                ['Confidentialité', '/confidentialite'],
              ].map(([l, to]) => (
                <li key={to}>
                  <Link to={to} className={linkCls}>
                    {l}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-12 border-t border-slate-200 pt-6 text-sm text-slate-500">
          © 2026 Quottra
        </p>
      </div>
    </footer>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Landing() {
  // Les révélations ne masquent le contenu qu'une fois le script prêt (.js).
  const [armed, setArmed] = useState(false);
  useLayoutEffect(() => setArmed(true), []);

  // Titre de l'onglet propre à la landing, restauré en quittant la page.
  useEffect(() => {
    const previous = document.title;
    document.title = 'Quottra - Le devis instantané sur votre site';
    return () => {
      document.title = previous;
    };
  }, []);

  // Retour sur l'accueil depuis la démo : on ferme la session démo.
  const { isDemo, logout } = useAuth();
  useEffect(() => {
    if (isDemo) logout();
  }, [isDemo, logout]);

  return (
    // clip plutôt que hidden pour garder le header sticky
    <div className="landing bg-canvas overflow-x-clip" data-js={armed ? '' : undefined}>
      <div className="flex flex-col lg:min-h-dvh">
        <Header />
        <Hero />
        <MetricsBar />
      </div>
      <Steps />
      <Promises />
      <Metiers />
      <DemoSection />
      <Pricing />
      <CtaBand />
      <Footer />
    </div>
  );
}
