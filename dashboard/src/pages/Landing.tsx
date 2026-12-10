import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import {
  BatteryFull,
  Bot,
  Calculator,
  Check,
  Maximize2,
  Menu,
  MessageSquare,
  Pause,
  Play,
  Send,
  Signal,
  Wifi,
  X,
} from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/cn';
import type { PlatformStats, PublicPlan } from '@/types';
import './landing.css';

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
      <svg viewBox="0 0 24 24" className="text-brand-600 size-5" fill="none" aria-hidden="true">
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

// Hauteurs : 48px sur mobile, ~50px quand la racine passe à 18 puis 20px.
const btnBase =
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg font-medium transition-[background-color,transform] duration-150 ease-out active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none motion-reduce:active:scale-100';
const btnPrimary = cn(btnBase, 'bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900');
const btnSecondary = cn(
  btnBase,
  'border border-slate-200 bg-surface text-slate-700 hover:bg-slate-50 active:bg-slate-100',
);
const btnDark = cn(btnBase, 'bg-slate-900 text-white hover:bg-slate-800 active:bg-slate-950');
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

  useEffect(() => {
    const onScroll = () => {
      const y = window.scrollY;
      setScrolled(y > 8);
      const goingDown = y > lastScrollY.current;
      setHidden(goingDown && y > 80);
      lastScrollY.current = y;
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const isHidden = hidden && !menuOpen;

  return (
    <div className="sticky top-0 z-40">
      <header
        className={cn(
          'bg-canvas border-b transition-[border-color,transform] duration-300 ease-out motion-reduce:transition-none',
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
                className="rounded-md px-3 py-2 text-sm text-slate-600 transition-colors hover:text-slate-900"
              >
                {link.label}
              </a>
            ))}
          </nav>

          <div className="hidden items-center justify-end gap-6 md:flex">
            {isAuthenticated ? (
              <Link to="/app" className={cn(btnDark, 'h-9 px-4 text-sm')}>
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
            aria-expanded={menuOpen}
          >
            {menuOpen ? (
              <X className="size-5" strokeWidth={1.5} />
            ) : (
              <Menu className="size-5" strokeWidth={1.5} />
            )}
          </button>
        </div>

        {menuOpen && (
          <div className="lp-drop bg-canvas border-t border-slate-200 md:hidden">
            <nav className="flex flex-col px-5 pt-2 pb-5" aria-label="Sections">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="py-3 text-base text-slate-700 transition-colors hover:text-slate-900"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200 pt-4">
                {isAuthenticated ? (
                  <Link to="/app" className={cn(btnDark, 'col-span-2 h-12 text-base')}>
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
        )}
      </header>
    </div>
  );
}

// ─── Hero : aperçu du widget de chat dans un iPhone en 3D ────────────────────

// Conversations d'exemple (données fictives), rendues avec les styles du vrai widget.
// wait : temps avant d'afficher l'étape (ms) ; typing : « en train d'écrire » avant le message.
type ChatStep =
  | { kind: 'bot'; text: string; chips?: readonly string[]; wait: number; typing?: boolean }
  | { kind: 'user'; text: string; wait: number }
  | { kind: 'cta'; wait: number }
  | { kind: 'quote'; wait: number };

type ChatScript = {
  company: string;
  steps: readonly ChatStep[];
  quote: { ref: string; total: string; lines: readonly { label: string; amount: string }[] };
};

const READ = 2600; // le visiteur lit puis répond
const THINK = 3000; // l'assistant « écrit »

function script(
  company: string,
  request: string,
  question: string,
  postcode: string,
  quote: ChatScript['quote'],
): ChatScript {
  return {
    company,
    quote,
    steps: [
      {
        kind: 'bot',
        text: `Bonjour ! Je suis l'assistant de ${company}. Comment puis-je vous aider ?`,
        chips: ['Obtenir un devis', 'Délais ?'],
        wait: 900,
      },
      { kind: 'user', text: request, wait: READ + 600 },
      { kind: 'bot', text: question, wait: THINK, typing: true },
      { kind: 'user', text: postcode, wait: READ },
      { kind: 'cta', wait: 1800 },
      {
        kind: 'bot',
        text: `Voici votre devis estimatif, calculé avec les tarifs de ${company}.`,
        wait: THINK + 400,
        typing: true,
      },
      { kind: 'quote', wait: 1600 },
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
      ref: 'D-2026-0142',
      total: '2 152,20 € TTC',
      lines: [
        { label: 'Isolation combles perdus · 80 m²', amount: '2 000,00 €' },
        { label: 'Déplacement · 1 forfait', amount: '40,00 €' },
      ],
    },
  ),
  script(
    'Martin Plomberie',
    'Mon chauffe-eau de 200 L fuit, il faut le remplacer.',
    'Je comprends. Dans quelle commune se trouve le logement ?',
    '33000 Bordeaux',
    {
      ref: 'D-2026-0087',
      total: '1 254,00 € TTC',
      lines: [
        { label: 'Chauffe-eau électrique 200 L · 1 unité', amount: '890,00 €' },
        { label: 'Pose et raccordement · 1 forfait', amount: '250,00 €' },
      ],
    },
  ),
  script(
    'Morel Électricité',
    'Je voudrais ajouter 6 prises dans mon salon.',
    "C'est noté. Quel est votre code postal ?",
    '75011',
    {
      ref: 'D-2026-0213',
      total: '473,00 € TTC',
      lines: [
        { label: 'Création de prise · 6 points', amount: '390,00 €' },
        { label: 'Déplacement · 1 forfait', amount: '40,00 €' },
      ],
    },
  ),
];

const PAUSE_BETWEEN = 5500; // temps pour lire le devis avant la conversation suivante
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

function PhoneChat() {
  const rootRef = useRef<HTMLElement | null>(null);
  const reduced = usePrefersReducedMotion();
  const [inView, setInView] = useState(false);
  const [paused, setPaused] = useState(false); // bouton pause
  const [held, setHeld] = useState(false); // survol ou focus
  const [scriptIdx, setScriptIdx] = useState(0);
  const [shown, setShown] = useState(0);
  const [typing, setTyping] = useState(false);

  // Ne joue que lorsque le téléphone est à l'écran.
  useEffect(() => {
    const el = rootRef.current;
    if (el === null) return;
    const observer = new IntersectionObserver((entries) => setInView(entries.some((e) => e.isIntersecting)), {
      threshold: 0.3,
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const current = CHAT_SCRIPTS[scriptIdx];
  const running = inView && !paused && !held && !reduced;

  // Déroulé pas à pas, puis conversation suivante après une pause de lecture.
  useEffect(() => {
    if (!running) return;
    if (shown >= current.steps.length) {
      const t = window.setTimeout(() => {
        setScriptIdx((i) => (i + 1) % CHAT_SCRIPTS.length);
        setShown(0);
      }, PAUSE_BETWEEN);
      return () => window.clearTimeout(t);
    }
    const next = current.steps[shown];
    const withTyping = next.kind === 'bot' && next.typing === true;
    const t1 = window.setTimeout(() => setTyping(withTyping), withTyping ? 600 : 0);
    const t2 = window.setTimeout(() => {
      setTyping(false);
      setShown((s) => s + 1);
    }, next.wait);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [running, shown, current]);

  // En mouvement réduit : la première conversation, terminée, sans boucle.
  const visible = reduced ? current.steps.length : shown;
  const steps = current.steps.slice(0, visible);
  const ctaVisible = steps.at(-1)?.kind === 'cta';

  const bubble = 'max-w-[82%] rounded-2xl px-3 py-2 text-[0.8125rem] leading-[1.45]';

  return (
    <figure
      ref={rootRef as never}
      data-slot="hero-demo"
      data-paused={running ? undefined : ''}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      className="lp-phone-stage relative mx-auto flex w-full min-w-0 flex-col items-center"
    >
      <figcaption className="sr-only">
        Exemples de conversations sur le site d&rsquo;un artisan : le visiteur décrit ses travaux à
        l&rsquo;assistant et reçoit un devis estimatif chiffré avec les tarifs de l&rsquo;artisan.
      </figcaption>

      <div className="lp-phone-in" aria-hidden="true">
        <div className="lp-phone relative w-[18.5rem] sm:w-[19.5rem] lg:w-[16rem]">
          {/* Boîtier : couches empilées en profondeur pour une vraie tranche arrondie. */}
          {PHONE_LAYERS.map((z) => (
            <div
              key={z}
              className={cn(
                'absolute inset-0 rounded-[2.6rem]',
                z === PHONE_LAYERS.length ? 'bg-slate-800' : z <= 2 || z >= 14 ? 'bg-slate-500' : 'bg-slate-400',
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
            <div className="relative flex aspect-[9/19] flex-col overflow-hidden rounded-[2.1rem] bg-slate-50">
              {/* Barre d'état et Dynamic Island */}
              <div className="bg-brand-700 relative flex h-9 shrink-0 items-center justify-between px-6 pt-1 text-[0.6875rem] font-medium text-white">
                <span className="tabular-nums">22:04</span>
                <span className="absolute top-2 left-1/2 h-[1.15rem] w-[4.5rem] -translate-x-1/2 rounded-full bg-slate-950" />
                <span className="flex items-center gap-1">
                  <Signal className="size-3" strokeWidth={2.5} />
                  <Wifi className="size-3" strokeWidth={2.5} />
                  <BatteryFull className="size-3.5" strokeWidth={2} />
                </span>
              </div>

              {/* En-tête du widget */}
              <div className="bg-brand-700 flex shrink-0 items-center gap-2.5 px-4 pt-1 pb-3 text-white">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-white/20">
                  <Bot className="size-4" strokeWidth={2} />
                </span>
                <span key={scriptIdx} className="lp-msg min-w-0">
                  <span className="block truncate text-[0.8125rem] leading-tight font-semibold">
                    {current.company}
                  </span>
                  <span className="block truncate text-[0.6875rem] text-white/80">
                    Assistant IA, répond instantanément
                  </span>
                </span>
              </div>

              {/* Fil de discussion : les derniers messages restent en bas. */}
              <div
                key={scriptIdx}
                className="flex min-h-0 flex-1 flex-col justify-end gap-2 overflow-clip px-3 py-3"
              >
                {steps.map((s, i) => {
                  if (s.kind === 'bot') {
                    return (
                      <div key={i} className="lp-msg flex shrink-0 flex-col items-start gap-1.5">
                        <p className={cn(bubble, 'bg-surface rounded-bl-[4px] border border-slate-200 text-slate-800')}>
                          {s.text}
                        </p>
                        {s.chips && (
                          <span className="flex flex-wrap gap-1.5">
                            {s.chips.map((c) => (
                              <span
                                key={c}
                                className="border-brand-200 text-brand-700 bg-surface rounded-full border px-2.5 py-1 text-[0.75rem] font-medium"
                              >
                                {c}
                              </span>
                            ))}
                          </span>
                        )}
                      </div>
                    );
                  }
                  if (s.kind === 'user') {
                    return (
                      <p
                        key={i}
                        className={cn('lp-msg bg-brand-700 shrink-0 self-end rounded-br-[4px] text-white', bubble)}
                      >
                        {s.text}
                      </p>
                    );
                  }
                  if (s.kind === 'quote') {
                    return (
                      <div
                        key={i}
                        className="lp-msg border-brand-200 bg-surface shrink-0 overflow-hidden rounded-xl border"
                      >
                        <div className="bg-brand-50 flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-brand-700 text-[0.75rem] font-semibold whitespace-nowrap">
                            Devis {current.quote.ref}
                          </span>
                          <span className="text-[0.8125rem] font-semibold whitespace-nowrap text-slate-900 tabular-nums">
                            {current.quote.total}
                          </span>
                        </div>
                        {current.quote.lines.map((l) => (
                          <div
                            key={l.label}
                            className="flex justify-between gap-2 border-t border-slate-100 px-3 py-1.5 text-[0.75rem]"
                          >
                            <span className="min-w-0 text-slate-600">{l.label}</span>
                            <span className="shrink-0 font-semibold text-slate-900 tabular-nums">{l.amount}</span>
                          </div>
                        ))}
                      </div>
                    );
                  }
                  return null;
                })}

                {typing && (
                  <span className="lp-msg bg-surface flex w-fit shrink-0 items-center gap-1 rounded-2xl rounded-bl-[4px] border border-slate-200 px-3 py-2.5">
                    <span className="lp-dot size-1.5 rounded-full bg-slate-400" />
                    <span className="lp-dot size-1.5 rounded-full bg-slate-400" style={step(1)} />
                    <span className="lp-dot size-1.5 rounded-full bg-slate-400" style={step(2)} />
                  </span>
                )}
              </div>

              {ctaVisible && (
                <div className="shrink-0 px-3 pt-1">
                  <span className="lp-cta bg-brand-700 block rounded-full py-2 text-center text-[0.8125rem] font-semibold text-white">
                    Générer mon devis estimatif
                  </span>
                </div>
              )}

              {/* Zone de saisie du widget */}
              <div className="bg-surface flex shrink-0 items-center gap-2 border-t border-slate-200 px-3 pt-2.5 pb-5">
                <span className="flex-1 truncate rounded-full border border-slate-300 px-3 py-1.5 text-[0.75rem] text-slate-400">
                  Écrivez votre message…
                </span>
                <span className="bg-brand-700 grid size-8 shrink-0 place-items-center rounded-full text-white">
                  <Send className="size-3.5" strokeWidth={2} />
                </span>
              </div>

              {/* Reflet sur la vitre */}
              <span className="lp-glass pointer-events-none absolute inset-0" />
            </div>
          </div>
        </div>
      </div>

      <span aria-hidden="true" className="lp-phone-floor -mt-3 h-6 w-44 rounded-[50%] bg-slate-950/45 blur-md lg:w-48" />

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
          <p className="lp-enter mt-5 max-w-[32ch] text-lg text-pretty text-slate-200" style={step(1)}>
            Même à 22&nbsp;h, votre site chiffre la demande avec vos tarifs.
          </p>
          <div className="lp-enter mt-8 flex flex-col gap-3 sm:flex-row" style={step(2)}>
            <Link to="/register" className={cn(btnPrimary, btnSize)}>
              Essai gratuit 14 jours
            </Link>
            <a href="#demo" className={cn(btnSecondary, btnSize, 'border-transparent')}>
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
                <span className="bg-brand-50 text-brand-800 flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-medium tabular-nums">
                  {i + 1}
                </span>
                <Icon
                  className="size-5 shrink-0 text-slate-400"
                  strokeWidth={1.5}
                  aria-hidden="true"
                />
              </span>
              <h3 className="text-lg font-medium text-slate-900">{title}</h3>
              <p className="text-base text-slate-600">{desc}</p>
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
              <dd className="text-base text-slate-600">{p.desc}</dd>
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
          <p className="shrink-0 text-base text-slate-600">
            Au m², au point, à l&rsquo;unité ou au forfait.
          </p>
        </Reveal>

        <ul
          className="lp-rail -mx-5 mt-10 flex gap-4 overflow-x-auto px-5 pb-2 sm:-mx-6 sm:px-6 lg:mx-0 lg:grid lg:grid-cols-[repeat(3,minmax(0,1fr))] lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0"
          aria-label="Métiers"
          tabIndex={0}
        >
          {METIERS.map((m, i) => (
            <Reveal
              as="li"
              i={i % 3}
              key={m.title}
              className="rounded-card bg-surface w-[78%] shrink-0 overflow-hidden border border-slate-200 sm:w-[44%] lg:w-auto"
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

// ─── Aperçu du dashboard ──────────────────────────────────────────────────────

// Aperçu de la démo : la vidéo remplacera la capture dès qu'elle existe.
// Renseigner DEMO_VIDEO_SRC (ex. '/landing/dashboard-demo.mp4') suffit à basculer.
const DEMO_VIDEO_SRC: string | null = null;
const DEMO_POSTER_SRC = '/landing/dashboard-demo.webp';
const DEMO_MEDIA_LABEL =
  'Tableau de bord Quottra : demandes en attente, devis à valider, derniers devis et répartition par statut';

function DemoMedia({ large = false }: { large?: boolean }) {
  const cls = cn(
    'block h-auto w-full',
    large ? 'max-h-[90dvh] !w-auto max-w-[96vw]' : 'aspect-[16/10] object-cover object-left-top',
  );
  if (DEMO_VIDEO_SRC !== null) {
    return (
      <video
        src={DEMO_VIDEO_SRC}
        poster={DEMO_POSTER_SRC}
        className={cls}
        aria-label={DEMO_MEDIA_LABEL}
        muted
        loop
        playsInline
        autoPlay={!large}
        controls={large}
      />
    );
  }
  return (
    <img
      src={DEMO_POSTER_SRC}
      alt={DEMO_MEDIA_LABEL}
      width={1600}
      height={1000}
      loading="lazy"
      decoding="async"
      className={cls}
    />
  );
}

function DemoPreview() {
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Bloque le scroll de la page tant que l'aperçu est ouvert (fermeture par Échap comprise).
  const open = () => {
    document.documentElement.style.overflow = 'hidden';
    dialogRef.current?.showModal();
  };
  const close = () => dialogRef.current?.close();

  useEffect(() => {
    const dialog = dialogRef.current;
    const unlockScroll = () => {
      document.documentElement.style.overflow = '';
    };
    dialog?.addEventListener('close', unlockScroll);
    return () => {
      dialog?.removeEventListener('close', unlockScroll);
      unlockScroll();
    };
  }, []);

  return (
    <>
      <button
        type="button"
        onClick={open}
        aria-label="Agrandir l'aperçu du tableau de bord"
        className="group rounded-card relative block w-full min-w-0 cursor-pointer overflow-hidden border border-slate-700 bg-slate-950 text-left disabled:cursor-not-allowed"
      >
        <DemoMedia />
        <span className="absolute right-3 bottom-3 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2 text-xs font-medium text-white transition-colors group-hover:bg-slate-800">
          <Maximize2 className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          Agrandir
        </span>
      </button>

      <dialog
        ref={dialogRef}
        aria-label="Aperçu du tableau de bord"
        onClick={(e) => {
          if (e.target === e.currentTarget) close();
        }}
        className="m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-slate-950/85"
      >
        <div className="rounded-card relative overflow-hidden">
          <DemoMedia large />
          <button
            type="button"
            onClick={close}
            aria-label="Fermer l'aperçu"
            className="absolute top-3 right-3 flex size-11 items-center justify-center rounded-lg bg-slate-900 text-white transition-colors hover:bg-slate-800 active:bg-slate-950 disabled:opacity-50"
          >
            <X className="size-5" strokeWidth={1.75} />
          </button>
        </div>
      </dialog>
    </>
  );
}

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
            Testez le dashboard sans créer de compte
          </h2>
          <p className="mt-4 text-lg text-slate-300">
            Devis, prospects et statistiques, sans carte bancaire.
          </p>
          <Link
            to="/demo"
            className={cn(
              btnBase,
              btnSize,
              'bg-surface mt-8 w-full text-slate-900 hover:bg-slate-100 active:bg-slate-200 sm:w-auto',
            )}
          >
            Accéder à la démo
          </Link>
        </Reveal>

        <Reveal i={1} className="min-w-0">
          <DemoPreview />
        </Reveal>
      </div>
    </section>
  );
}

// Offres servies par l'API (prix et capacités viennent de features.py).
type PlanCard = {
  id: string;
  name: string;
  tagline: string;
  price: string;
  basePrice: string;
  cta: string;
  features: readonly string[];
  featured: boolean;
};

function Pricing() {
  const { isAuthenticated } = useAuth();
  const { data: plans } = useApi<PublicPlan[]>('/api/v1/billing/plans');
  const [picked, setPicked] = useState<string | null>(null);
  if (!plans || plans.length === 0) return null;

  // Ce que toutes les offres incluent n'est dit qu'une fois, sous les cartes.
  const shared = plans[0].features.filter((f) => plans.every((p) => p.features.includes(f)));

  const cards: PlanCard[] = plans.map((plan) => ({
    id: String(plan.id),
    name: plan.name,
    tagline: plan.tagline,
    price: `${plan.priceYearly}${NBSP}€`,
    basePrice: `${plan.priceMonthly}${NBSP}€`,
    cta: plan.featured ? 'Essayer gratuitement' : `Choisir ${plan.name}`,
    features: plan.features.filter((f) => !shared.includes(f)),
    featured: plan.featured,
  }));

  const selected = picked ?? cards.find((c) => c.featured)?.id ?? cards[0].id;

  return (
    <section id="tarifs" className="bg-canvas scroll-mt-16 py-16 lg:py-24">
      <div className={container}>
        <Reveal>
          <h2 className={h2Cls}>Tarifs sans engagement</h2>
        </Reveal>

        {/* Mobile : une offre à la fois, choisie ici. */}
        <div
          role="group"
          aria-label="Choisir une offre"
          className="bg-surface mt-8 grid grid-cols-3 gap-1 rounded-lg border border-slate-200 p-1 lg:hidden"
        >
          {cards.map((plan) => (
            <button
              key={plan.id}
              type="button"
              aria-pressed={plan.id === selected}
              onClick={() => setPicked(plan.id)}
              className={cn(
                'h-11 rounded-md text-sm font-medium transition-colors active:bg-slate-200 disabled:opacity-50',
                plan.id === selected
                  ? 'bg-slate-900 text-white active:bg-slate-900'
                  : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              {plan.name}
            </button>
          ))}
        </div>

        <div className="mt-4 grid gap-6 lg:mt-12 lg:grid-cols-[repeat(3,minmax(0,1fr))]">
          {cards.map((plan) => {
            const isSelected = plan.id === selected;
            return (
              <div
                key={isSelected ? `${plan.id}-on` : plan.id}
                className={cn(
                  'rounded-card bg-surface flex-col border p-6 lg:flex lg:p-7',
                  plan.featured ? 'border-slate-900' : 'border-slate-200',
                  isSelected ? 'lp-swap flex lg:animate-none' : 'hidden',
                )}
              >
                <div className="flex items-center gap-3">
                  <h3 className="text-2xl font-medium tracking-tight text-slate-900">
                    {plan.name}
                  </h3>
                  {plan.featured && (
                    <span className="bg-brand-50 text-brand-800 rounded-full px-2.5 py-0.5 text-xs font-medium">
                      Recommandé
                    </span>
                  )}
                </div>
                <p className="mt-1 text-sm text-slate-600">{plan.tagline}</p>

                <p className="mt-6 flex flex-wrap items-baseline gap-x-2">
                  <s className="text-lg text-slate-400 tabular-nums">
                    <span className="sr-only">au lieu de </span>
                    {plan.basePrice}
                  </s>
                  <span className="text-4xl font-medium text-slate-900 tabular-nums">
                    {plan.price}
                  </span>
                  <span className="text-sm text-slate-600">HT / mois, facturé à l&rsquo;année</span>
                </p>

                <Link
                  // Connecté : choix de l'offre et paiement depuis la page Abonnement.
                  to={isAuthenticated ? `/app/subscription?plan=${plan.id}` : '/register'}
                  className={cn('mt-6 w-full', btnSize, plan.featured ? btnPrimary : btnSecondary)}
                >
                  {plan.cta}
                </Link>

                {plan.features.length > 0 && (
                  <ul className="mt-6 space-y-2.5 border-t border-slate-200 pt-5 text-sm text-slate-700">
                    {plan.features.map((f) => (
                      <li key={f} className="flex items-start gap-2.5">
                        <Check
                          className="text-brand-700 mt-0.5 size-4 shrink-0"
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

        {shared.length > 0 && (
          <div className="mt-8 border-t border-slate-200 pt-6">
            <h3 className="text-sm font-medium text-slate-900">Dans toutes les offres</h3>
            <ul className="mt-3 grid gap-x-8 gap-y-2.5 text-sm text-slate-600 sm:grid-cols-[repeat(2,minmax(0,1fr))] lg:grid-cols-[repeat(3,minmax(0,1fr))]">
              {shared.map((f) => (
                <li key={f} className="flex items-start gap-2.5">
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-slate-400"
                    strokeWidth={1.5}
                    aria-hidden="true"
                  />
                  {f}
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="mt-8 text-sm text-slate-500">
          Essai gratuit de 14 jours. Paiement mensuel, ou annuel avec environ 2 mois offerts. Prix
          hors taxes,{' '}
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
                <a href="#fonctionnement" className={linkCls}>
                  Fonctionnement
                </a>
              </li>
              <li>
                <a href="#tarifs" className={linkCls}>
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
