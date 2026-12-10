import { useState, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Maximize2, Menu, MessageSquare, Calculator, Send, X } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/cn';
import type { PlatformStats, PublicPlan } from '@/types';

// ─── Révélation au scroll (légère, désactivée si reduced-motion) ──────────────

function Reveal({
  children,
  className,
  as: Tag = 'div',
}: {
  children: ReactNode;
  className?: string;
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
    <Tag ref={ref as never} className={cn('reveal', visible && 'is-visible', className)}>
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
        inverted ? 'text-white' : 'text-stone-900',
      )}
    >
      <svg viewBox="0 0 24 24" className="size-5 text-orange-600" fill="none" aria-hidden="true">
        <path d="M6 7h11M6 12h13M6 17h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
      Quottra
    </span>
  );
}

// ─── Data ────────────────────────────────────────────────────────────────────

const STEPS = [
  {
    title: 'Votre client décrit son projet',
    desc: 'Sur votre site, à toute heure : travaux, surface, code postal, coordonnées',
    icon: MessageSquare,
  },
  {
    title: 'Votre grille calcule le prix',
    desc: "Au centime près, avec vos tarifs. L'IA ne fixe jamais un montant",
    icon: Calculator,
  },
  {
    title: 'Vous relisez et envoyez',
    desc: 'Le brouillon vous attend. Un clic, et votre client a son devis',
    icon: Send,
  },
] as const;

const METIERS = [
  {
    title: 'Rénovation énergétique',
    scope: 'Isolation · PAC · panneaux solaires',
    unit: 'm²',
    image:
      'https://images.pexels.com/photos/8853536/pexels-photo-8853536.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Deux techniciens installant des panneaux solaires sur un toit',
  },
  {
    title: 'Plomberie, chauffage, sanitaire',
    scope: 'Dépannage · installation · entretien',
    unit: 'prestation',
    image:
      'https://images.pexels.com/photos/6419128/pexels-photo-6419128.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Plombier installant des raccords de tuyauterie',
  },
  {
    title: 'Électricité',
    scope: 'Mise aux normes · tableaux · prises',
    unit: 'point',
    image:
      'https://images.pexels.com/photos/257736/pexels-photo-257736.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Électricien intervenant sur un tableau électrique ouvert',
  },
  {
    title: 'Menuiserie, fenêtres, portes',
    scope: 'Fenêtres · portes · agencement',
    unit: 'unité',
    image:
      'https://images.pexels.com/photos/28513061/pexels-photo-28513061.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Menuisier travaillant le bois dans son atelier',
  },
  {
    title: 'Peinture, revêtements sols et murs',
    scope: 'Peinture · sols · murs',
    unit: 'm²',
    image:
      'https://images.pexels.com/photos/6474471/pexels-photo-6474471.jpeg?auto=compress&cs=tinysrgb&w=1000',
    alt: 'Peintre appliquant de la peinture au rouleau sur un mur',
  },
  {
    title: 'Serrurerie, dépannage',
    scope: 'Ouverture · pose · dépannage 24/7',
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

const btnPrimary =
  'inline-flex items-center justify-center gap-2 rounded-[4px] bg-orange-700 font-medium text-white transition-[background-color,transform] duration-150 ease-out hover:bg-orange-800 active:scale-[0.98]';
const btnDark =
  'inline-flex items-center justify-center gap-2 rounded-[4px] bg-stone-900 font-medium text-white transition-[background-color,transform] duration-150 ease-out hover:bg-stone-800 active:scale-[0.98]';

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
          'border-b bg-stone-50/95 backdrop-blur transition-[border-color,transform] duration-300 ease-out',
          scrolled ? 'border-stone-900/10' : 'border-transparent',
          isHidden && '-translate-y-full',
        )}
      >
        <div className="mx-auto grid h-16 max-w-6xl grid-cols-[1fr_auto] items-center px-6 md:grid-cols-[1fr_auto_1fr]">
          <Link to="/" className="shrink-0">
            <QuottraLogo />
          </Link>

          <nav className="hidden items-center gap-1 md:flex">
            {NAV_LINKS.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-[4px] px-3 py-2 text-sm text-stone-600 transition-colors hover:text-stone-900"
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
                <Link to="/login" className="text-sm text-stone-600 transition-colors hover:text-stone-900">
                  Se connecter
                </Link>
                <Link to="/register" className={cn(btnDark, 'h-9 px-4 text-sm')}>
                  Essai gratuit 14 jours
                </Link>
              </>
            )}
          </div>

          <button
            type="button"
            className="flex size-9 items-center justify-center justify-self-end rounded-[4px] text-stone-600 transition-colors hover:bg-stone-200/60 hover:text-stone-900 md:hidden"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={menuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="size-5" strokeWidth={1.5} /> : <Menu className="size-5" strokeWidth={1.5} />}
          </button>
        </div>

        {menuOpen && (
          <div className="border-t border-stone-900/10 bg-stone-50 md:hidden">
            <nav className="flex flex-col px-6 py-4">
              {NAV_LINKS.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMenuOpen(false)}
                  className="py-3 text-sm text-stone-600 transition-colors hover:text-stone-900"
                >
                  {link.label}
                </a>
              ))}
              <div className="mt-4 flex flex-col gap-2 border-t border-stone-900/10 pt-4">
                {isAuthenticated ? (
                  <Link to="/app" className={cn(btnDark, 'h-10 text-sm')}>
                    Mon espace
                  </Link>
                ) : (
                  <>
                    <Link
                      to="/login"
                      className="flex h-10 items-center justify-center rounded-[4px] border border-stone-900/10 text-sm text-stone-700 transition-colors hover:bg-white"
                    >
                      Se connecter
                    </Link>
                    <Link to="/register" className={cn(btnDark, 'h-10 text-sm')}>
                      Essai gratuit 14 jours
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

function Hero() {
  return (
    <section className="relative flex-1 overflow-hidden bg-stone-50">
      <img
        src="https://images.unsplash.com/photo-1589939705384-5185137a7f0f?auto=format&fit=crop&w=1600&h=720&q=85"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover"
        loading="eager"
      />
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-stone-950/35"
      />
      <div className="relative mx-auto flex w-full max-w-3xl flex-col items-center px-6 py-24 text-center lg:py-32">
        <div className="animate-enter flex min-w-0 flex-col items-center">
          <p className="text-sm text-white/85">Pour les artisans du bâtiment</p>
          <h1 className="mt-4 text-balance text-4xl font-medium leading-[1.1] tracking-tight text-white lg:text-5xl" style={{ textShadow: '0 2px 12px rgb(0 0 0 / 0.35)' }}>
            Vos visiteurs repartent avec un devis, même à 22 h
          </h1>
          <p className="mt-6 max-w-xl text-pretty text-lg text-white/90">
            Un assistant sur votre site prend la demande, votre grille de prix calcule le devis. Vous n'avez plus qu'à relire et envoyer.
          </p>

          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-center">
            <Link to="/register" className={cn(btnPrimary, 'h-12 px-6 text-base')}>
              Essai gratuit 14 jours
            </Link>
            <a
              href="#demo"
              className="inline-flex h-12 items-center justify-center rounded-[4px] border border-white bg-white px-6 text-base text-stone-900 transition-colors hover:bg-stone-100"
            >
              Voir la démo
            </a>
          </div>
        </div>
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
    <section className="border-y border-stone-900/10 bg-white">
      <div className="mx-auto max-w-6xl px-6">
        <div className="flex flex-col divide-y divide-stone-900/10 sm:flex-row sm:divide-x sm:divide-y-0">
          {metrics.map((m) => (
            <div key={m.label} className="flex flex-1 items-baseline justify-center gap-3 py-8">
              <span className="font-mono text-3xl tabular-nums text-stone-900">{fmt.format(m.value)}</span>
              <span className="text-sm text-stone-500">{m.label}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

function SectionHead({ title, lead }: { title: string; lead?: string }) {
  return (
    <Reveal className="max-w-2xl">
      <h2 className="text-3xl font-medium tracking-tight text-stone-900 sm:text-4xl">{title}</h2>
      {lead !== undefined && <p className="mt-4 text-lg text-stone-600">{lead}</p>}
    </Reveal>
  );
}

function Steps() {
  return (
    <section id="fonctionnement" className="bg-white py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionHead title="Comment ça marche" lead="Vous gardez la main sur chaque devis, sans passer vos soirées à les rédiger" />

        <ol className="mt-12 grid gap-px overflow-hidden rounded-[4px] border border-stone-900/10 bg-stone-900/10 sm:grid-cols-3">
          {STEPS.map(({ title, desc, icon: Icon }, i) => (
            <li key={title} className="bg-white p-6 sm:p-8">
              <div className="flex items-center gap-3 text-stone-400">
                <span className="font-mono text-sm tabular-nums">0{i + 1}</span>
                <Icon className="size-[18px]" strokeWidth={1.5} />
              </div>
              <h3 className="mt-6 font-medium text-stone-900">{title}</h3>
              <p className="mt-2 text-sm text-stone-600">{desc}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

const PROMISES = [
  {
    title: 'Aucun prix inventé',
    desc: "L'IA comprend la demande, votre grille calcule. Mêmes informations, même devis, au centime près.",
  },
  {
    title: 'Aucune demande perdue',
    desc: "Service non proposé, zone non desservie, information manquante : la demande devient un prospect, avec la raison.",
  },
  {
    title: 'Vous gardez votre logiciel',
    desc: 'Quottra prend la demande et prépare le devis. Votre outil de facturation reste le même.',
  },
] as const;

function Promises() {
  return (
    <section className="border-t border-stone-900/10 bg-white py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionHead
          title="Une IA qui ne touche pas à vos prix"
          lead="Les autres outils vous aident à rédiger vos devis. Quottra les prépare avant même que vous ouvriez votre ordinateur."
        />
        <ul className="mt-12 grid gap-px overflow-hidden rounded-[4px] border border-stone-900/10 bg-stone-900/10 sm:grid-cols-3">
          {PROMISES.map((p) => (
            <li key={p.title} className="bg-white p-6 sm:p-8">
              <h3 className="font-medium text-stone-900">{p.title}</h3>
              <p className="mt-2 text-sm text-stone-600">{p.desc}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

function Metiers() {
  return (
    <section id="metiers" className="border-t border-stone-900/10 bg-stone-50 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionHead title="Votre métier, votre unité de prix" lead="Au m², au point, à l'unité ou au forfait : le devis suit votre façon de chiffrer" />

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {METIERS.map((m) => (
            <Reveal
              as="article"
              key={m.title}
              className="flex flex-col overflow-hidden rounded-[4px] border border-stone-900/10 bg-white"
            >
              <img src={m.image} alt={m.alt} className="h-44 w-full object-cover" loading="lazy" />
              <div className="flex flex-1 flex-col p-6">
                <div className="flex items-baseline justify-between gap-3">
                  <h3 className="font-medium text-stone-900">{m.title}</h3>
                  <span className="shrink-0 font-mono text-xs text-stone-400">€ / {m.unit}</span>
                </div>
                <p className="mt-1 text-xs text-stone-500">{m.scope}</p>
              </div>
            </Reveal>
          ))}
        </div>

        <p className="mt-12 text-sm text-stone-500">
          Un autre métier ?{' '}
          <Link to="/register" className="text-stone-900 underline decoration-stone-900/20 underline-offset-4 hover:decoration-stone-900">
            Créer mes prestations
          </Link>
        </p>
      </div>
    </section>
  );
}

// ─── Aperçu du dashboard (aria-hidden, purement visuel) ──────────────────────

// Aperçu de la démo : la vidéo remplacera la capture dès qu'elle existe.
// Renseigner DEMO_VIDEO_SRC (ex. '/landing/dashboard-demo.mp4') suffit à basculer.
const DEMO_VIDEO_SRC: string | null = null;
const DEMO_POSTER_SRC = '/landing/dashboard-demo.webp';
const DEMO_MEDIA_LABEL = "Tableau de bord Quottra : demandes en attente, devis à valider, derniers devis et répartition par statut";

function DemoMedia({ large = false }: { large?: boolean }) {
  const cls = cn('block h-auto w-full', large ? 'max-h-[90dvh] !w-auto max-w-[96vw]' : 'aspect-[16/10] object-cover object-left-top');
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
        className="group relative block w-full cursor-pointer overflow-hidden rounded-[4px] border border-white/10 bg-stone-950 text-left shadow-[0_24px_48px_-12px_rgb(0_0_0/0.5)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-500"
      >
        <DemoMedia />
        <span className="absolute bottom-3 right-3 inline-flex items-center gap-2 rounded-[4px] bg-stone-900/85 px-3 py-2 text-xs font-medium text-white backdrop-blur transition-colors group-hover:bg-stone-900">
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
        className="m-auto max-h-none max-w-none bg-transparent p-0 backdrop:bg-stone-950/85 backdrop:backdrop-blur-sm"
      >
        <div className="relative overflow-hidden rounded-[4px]">
          <DemoMedia large />
          <button
            type="button"
            onClick={close}
            aria-label="Fermer l'aperçu"
            className="absolute right-3 top-3 flex size-11 items-center justify-center rounded-[4px] bg-stone-900/85 text-white transition-colors hover:bg-stone-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500"
          >
            <X className="size-5" strokeWidth={1.75} />
          </button>
        </div>
      </dialog>
    </>
  );
}

const DEMO_FEATURES = [
  'Devis, prospects et statistiques',
  'Sans inscription ni carte bancaire',
] as const;

function DemoSection() {
  return (
    <section id="demo" className="bg-stone-900 py-24">
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className="text-3xl font-medium tracking-tight text-white sm:text-4xl">
            Testez le dashboard sans créer de compte
          </h2>

          <ul className="mt-8 space-y-3">
            {DEMO_FEATURES.map((f) => (
              <li key={f} className="flex items-start gap-3 text-sm text-stone-300">
                <Check className="mt-0.5 size-4 shrink-0 text-stone-500" strokeWidth={1.5} />
                {f}
              </li>
            ))}
          </ul>

          <div className="mt-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
            <Link
              to="/demo"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-[4px] bg-stone-50 px-5 text-sm font-medium text-stone-900 transition-[background-color,transform] duration-150 ease-out hover:bg-white active:scale-[0.98]"
            >
              Accéder à la démo
            </Link>
          </div>
        </div>

        <DemoPreview />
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
  period: string;
  cta: string;
  features: readonly string[];
  featured: boolean;
};

function Pricing() {
  const { isAuthenticated } = useAuth();
  const { data: plans } = useApi<PublicPlan[]>('/api/v1/billing/plans');
  if (!plans || plans.length === 0) return null;

  const cards: PlanCard[] = plans.map((plan) => ({
    id: String(plan.id),
    name: plan.name,
    tagline: plan.tagline,
    price: `${plan.priceYearly} €`,
    basePrice: `${plan.priceMonthly} €`,
    period: 'HT / mois, facturé à l\'année',
    cta: plan.featured ? 'Essayer 14 jours gratuitement' : `Choisir ${plan.name}`,
    features: plan.features,
    featured: plan.featured,
  }));

  return (
    <section id="tarifs" className="bg-stone-50 py-24">
      <div className="mx-auto max-w-6xl px-6">
        <SectionHead title="Tarifs" lead="Sans engagement" />

        <div className="mt-14 grid gap-6 lg:grid-cols-3 lg:items-center lg:gap-0">
          {cards.map((plan) => {
            const isFeatured = plan.featured;
            return (
              <Reveal
                key={plan.id}
                className={cn(
                  'relative flex flex-col rounded-[4px] border bg-white text-center',
                  isFeatured
                    ? 'z-10 order-first border-stone-900 px-8 pb-10 pt-12 shadow-[0_24px_48px_-16px_rgb(28_25_23/0.25)] lg:order-none lg:-mx-2 lg:py-14'
                    : 'border-stone-900/10 p-8 lg:my-6',
                )}
              >
                {isFeatured && (
                  <span className="absolute inset-x-0 top-0 rounded-t-[3px] bg-stone-900 py-1.5 text-xs font-medium text-white">
                    Recommandé pour la plupart des artisans
                  </span>
                )}

                <h3
                  className={cn(
                    'font-medium tracking-tight text-stone-900',
                    isFeatured ? 'text-3xl' : 'text-2xl',
                  )}
                >
                  {plan.name}
                </h3>
                <p className="mx-auto mt-2 min-h-10 max-w-[24ch] text-balance text-sm text-stone-600">{plan.tagline}</p>

                <p className="mt-6 flex flex-wrap items-baseline justify-center gap-x-2">
                  <s className="font-mono text-lg tabular-nums text-stone-400">
                    <span className="sr-only">au lieu de </span>
                    {plan.basePrice}
                  </s>
                  <span
                    className={cn(
                      'font-mono tabular-nums text-stone-900',
                      isFeatured ? 'text-5xl' : 'text-4xl',
                    )}
                  >
                    {plan.price}
                  </span>
                  <span className="text-sm text-stone-600">{plan.period}</span>
                </p>

                <Link
                  // Connecté : choix de l'offre et paiement depuis la page Abonnement.
                  to={isAuthenticated ? `/app/subscription?plan=${plan.id}` : '/register'}
                  className={cn(
                    'mt-8 w-full',
                    isFeatured
                      ? cn(btnPrimary, 'h-12 text-base')
                      : 'inline-flex h-11 items-center justify-center gap-2 rounded-[4px] border border-stone-900/15 text-sm font-medium text-stone-900 transition-colors hover:bg-stone-50',
                  )}
                >
                  {plan.cta}
                </Link>

                <ul className="mt-8 space-y-3 border-t border-stone-900/10 pt-6 text-left text-sm">
                  {plan.features.map((f) => (
                    <li key={f} className={cn('flex items-start gap-3', isFeatured ? 'text-stone-800' : 'text-stone-600')}>
                      <Check
                        className={cn('mt-0.5 size-4 shrink-0', isFeatured ? 'text-orange-700' : 'text-stone-500')}
                        strokeWidth={isFeatured ? 2 : 1.5}
                        aria-hidden="true"
                      />
                      {f}
                    </li>
                  ))}
                </ul>
              </Reveal>
            );
          })}
        </div>
        <p className="mx-auto mt-10 max-w-2xl text-center text-sm text-stone-500">
          Essai gratuit de 14 jours, sans engagement. Paiement mensuel, ou annuel avec environ
          2 mois offerts. Prix indiqués hors taxes,{' '}
          <Link to="/cgu" className="underline">voir les CGV</Link>.
        </p>
      </div>
    </section>
  );
}

function CtaBand() {
  return (
    <section className="relative overflow-hidden bg-stone-900 py-24">
      <img
        src="https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=1600&h=600&q=80"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover opacity-20 grayscale"
        loading="lazy"
      />
      <div className="relative mx-auto max-w-6xl px-6">
        <h2 className="max-w-xl text-3xl font-medium tracking-tight text-white sm:text-4xl">
          Le premier artisan qui répond décroche souvent le chantier. Soyez celui-là.
        </h2>
        <Link to="/register" className={cn(btnPrimary, 'mt-8 h-12 px-6 text-base')}>
          Essayer 14 jours gratuitement
        </Link>
      </div>
    </section>
  );
}

function Footer() {
  const linkCls = 'text-stone-500 transition-colors hover:text-stone-900';
  return (
    <footer className="border-t border-stone-900/10 bg-stone-50">
      <div className="mx-auto max-w-6xl px-6 py-12">
        <div className="grid gap-8 sm:grid-cols-3 sm:gap-12">
          <div>
            <QuottraLogo />
            <p className="mt-3 text-sm text-stone-500">Vos visiteurs repartent avec un devis</p>
          </div>

          <div>
            <h3 className="text-sm font-medium text-stone-900">Produit</h3>
            <ul className="mt-4 space-y-2 text-sm">
              <li><a href="#fonctionnement" className={linkCls}>Fonctionnement</a></li>
              <li><a href="#tarifs" className={linkCls}>Tarifs</a></li>
              <li><Link to="/login" className={linkCls}>Se connecter</Link></li>
              <li><Link to="/register" className={linkCls}>Créer un compte</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="text-sm font-medium text-stone-900">Légal</h3>
            <ul className="mt-4 space-y-2 text-sm">
              {[
                ['Mentions légales', '/mentions-legales'],
                ['CGU / CGV', '/cgu'],
                ['Confidentialité', '/confidentialite'],
              ].map(([l, to]) => (
                <li key={to}>
                  <Link to={to} className={linkCls}>{l}</Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <p className="mt-12 border-t border-stone-900/10 pt-6 text-sm text-stone-400">© 2026 Quottra</p>
      </div>
    </footer>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function Landing() {
  return (
    // clip plutôt que hidden pour garder le header sticky
    <div className="overflow-x-clip bg-stone-50">
      <div className="flex min-h-dvh flex-col">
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
