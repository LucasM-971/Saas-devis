import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Building2, ChartColumn, Check, FileText, Plus, Wallet, X, CircleHelp, Compass, ListChecks } from '@/lib/icons';
import type { IconComponent } from '@/lib/icons';
import { Button } from '@/components/ui/Button';

export type TourStep = {
  route?: string;
  target?: string;
  section: string;
  icon: IconComponent;
  title: string;
  body: string;
};

const welcome: TourStep = {
  section: 'Visite guidée',
  icon: Compass,
  title: 'Bienvenue sur Quottra',
  body: 'Découvrez où préparer un devis, suivre vos demandes et vérifier vos encaissements.',
};
const create: TourStep = {
  target: 'new-quote',
  section: 'Devis',
  icon: FileText,
  title: 'Préparez un devis',
  body: 'Renseignez le client, ajoutez des prestations du catalogue et vérifiez le total avant l’envoi.',
};
const help: TourStep = {
  target: 'help',
  section: 'Aide',
  icon: CircleHelp,
  title: 'Retrouvez cette visite',
  body: 'Le point d’interrogation relance la visite à tout moment. Depuis une autre page, il vous présente les commandes de cette page.',
};
const homeSteps: TourStep[] = [
  welcome,
  create,
  {
    target: 'stats',
    section: 'Activité',
    icon: ChartColumn,
    title: 'Explorez vos chiffres',
    body: 'Ouvrez un indicateur pour changer de période et retrouver les devis ou factures qui composent le total.',
  },
  {
    target: 'collections',
    section: 'Trésorerie',
    icon: Wallet,
    title: 'Suivez les paiements',
    body: 'Comparez les encaissements d’un mois à l’autre. Survolez une barre ou touchez-la pour lire son montant exact.',
  },
  {
    target: 'recent-quotes',
    section: 'Suivi',
    icon: ListChecks,
    title: 'Reprenez un devis',
    body: 'Ouvrez un devis récent pour le vérifier ou le modifier. « Voir tout » donne accès à la recherche et aux filtres par statut.',
  },
  help,
  {
    section: 'Visite terminée',
    icon: Check,
    title: 'À vous de jouer',
    body: 'Vous pouvez préparer un devis maintenant ou poursuivre la configuration depuis le tableau de bord.',
  },
];

// La visite reste sur la page en cours pour conserver les saisies et l’historique.
const pageTips: Record<string, [string, string, string?]> = {
  quotes: [
    'Retrouvez un devis',
    'Recherchez le client ou la référence, puis filtrez par statut pour afficher les devis à relancer.',
    'quotes-list',
  ],
  invoices: [
    'Suivez les règlements',
    'Ouvrez une ligne pour consulter le solde d’un devis accepté et les paiements déjà reçus.',
  ],
  chat: [
    'Partagez votre assistant',
    'Vérifiez les réponses du chat, puis ouvrez « Partager & intégrer » pour le proposer à vos clients.',
    'chat-tabs',
  ],
  settings: [
    'Choisissez vos alertes',
    'Dans « Notifications », choisissez les événements à suivre, comme l’acceptation d’un devis.',
    'settings-tabs',
  ],
  members: [
    'Vérifiez les accès',
    'Consultez la liste des membres et le rôle attribué à chaque personne.',
    'members-list',
  ],
  subscription: [
    'Comparez les offres',
    'Repérez les fonctionnalités incluses dans votre abonnement avant de choisir une autre offre.',
    'plans',
  ],
  leads: [
    'Organisez vos relances',
    'Recherchez un prospect et ouvrez sa fiche pour retrouver ses coordonnées.',
    'leads-list',
  ],
  audit: [
    'Retracez une action',
    'Filtrez le journal pour retrouver les opérations réalisées sur votre espace.',
    'audit-filters',
  ],
  entreprise: [
    'Vérifiez vos coordonnées',
    'Complétez les informations de votre entreprise pour les faire apparaître sur vos devis.',
  ],
  catalogue: [
    'Fixez vos tarifs',
    'Pour chaque prestation, vérifiez l’unité et le prix à reprendre dans vos devis.',
  ],
  zone: [
    'Délimitez votre secteur',
    'Ajoutez les communes ou les codes postaux où vous intervenez.',
  ],
  'quote-template': [
    'Personnalisez vos devis',
    'Ajustez les couleurs et la mise en page, puis vérifiez l’aperçu avant d’enregistrer.',
    'main',
  ],
  contact: [
    'Décrivez votre demande',
    'Indiquez la page concernée et le résultat attendu pour faciliter la réponse de l’équipe.',
  ],
  admin: [
    'Consultez la console',
    'Vérifiez l’entreprise sélectionnée avant toute action d’administration.',
  ],
};
function localSteps(path: string): TourStep[] {
  const tip = pageTips[path.split('/')[2]];
  return [
    {
      ...welcome,
      title: 'Les commandes de votre espace',
      body: 'Découvrez les raccourcis disponibles sans quitter cette page. Vos modifications restent en place.',
    },
    {
      target: 'company-switcher',
      section: 'Entreprise',
      icon: Building2,
      title: 'Vérifiez votre entreprise',
      body: 'Ce menu indique l’entreprise active. Avant d’en changer, enregistrez vos modifications.',
    },
    tip
      ? {
          icon: ListChecks,
          section: 'Sur cette page',
          target: tip[2] ?? 'page-header',
          title: tip[0],
          body: tip[1],
        }
      : create,
    {
      ...help,
      title: 'Découvrir le tableau de bord',
      body: 'Pour explorer les statistiques et les encaissements, ouvrez l’accueil puis relancez la visite avec ce bouton.',
    },
  ];
}

type Props = { open: boolean; onClose: () => void; steps?: TourStep[] };
type Position = { top: number; left: number; width: number; height: number };

function visibleTarget(target?: string) {
  if (!target) return null;
  return (
    Array.from(document.querySelectorAll<HTMLElement>('[data-tour]')).find((el) => {
      if (el.dataset.tour !== target) return false;
      const rect = el.getBoundingClientRect();
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > 0 &&
        rect.left < window.innerWidth &&
        getComputedStyle(el).visibility !== 'hidden'
      );
    }) ?? null
  );
}

function measure(el: HTMLElement | null): Position | null {
  if (!el) return null;
  const r = el.getBoundingClientRect();
  const viewport = el.closest('main')?.getBoundingClientRect();
  const top = Math.max(6, viewport?.top ?? 0, r.top);
  const bottom = Math.min(
    window.innerHeight - 6,
    viewport?.bottom ?? Infinity,
    r.bottom,
    top + Math.max(80, window.innerHeight - 350),
  );
  const left = Math.max(6, r.left);
  const right = Math.min(window.innerWidth - 6, r.right);
  return top < bottom && left < right
    ? { top, left, width: right - left, height: bottom - top }
    : null;
}

function position(rect: Position | null, height: number, wide: boolean) {
  const vw = window.innerWidth,
    vh = window.innerHeight;
  const width = Math.min(vw - 24, wide ? 450 : 360);
  const center = (vw - width) / 2;
  if (!rect) return { width, left: center, top: Math.max(12, (vh - height) / 2) };
  const left =
    vw < 640
      ? center
      : Math.max(12, Math.min(vw - width - 12, rect.left + (rect.width - width) / 2));
  const below = rect.top + rect.height + 18;
  const above = rect.top - height - 18;
  const low = vh - height - 12;
  const top =
    below <= low ? below : above >= 12 ? above : rect.top + rect.height / 2 < vh / 2 ? low : 12;
  return { width, left, top: Math.max(12, top) };
}

export function GuidedTour({ open, ...props }: Props) {
  return open && props.steps?.length !== 0 ? <TourSession {...props} /> : null;
}

function TourSession({ onClose, steps: custom }: Omit<Props, 'open'>) {
  const location = useLocation();
  const navigate = useNavigate();
  const [origin] = useState(location);
  const home = origin.pathname.replace(/\/$/, '') === '/dashboard';
  const [defaults] = useState(() => (home ? homeSteps : localSteps(origin.pathname)));
  const steps = custom ?? defaults;
  const [index, setIndex] = useState(0);
  const step = steps[index];
  const last = index === steps.length - 1;
  const intro = !custom && index === 0;
  const finish = !custom && home && last;
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<{ rect: Position | null; height: number }>({
    rect: null,
    height: 280,
  });
  const Icon = step.icon;
  const duration = steps.length - 1 - (home ? 1 : 0);

  const close = () => {
    if (custom && location.pathname !== origin.pathname)
      navigate(origin, { replace: true, state: origin.state });
    onClose();
  };
  const next = () => (last ? close() : setIndex((i) => Math.min(i + 1, steps.length - 1)));
  const previous = () => setIndex((i) => Math.max(0, i - 1));

  useLayoutEffect(() => {
    const node = dialog.current!;
    const before = document.activeElement;
    const main = document.querySelector('main');
    const scroll = main?.scrollTop ?? 0;
    if (node.showModal) node.showModal();
    else node.open = true;
    return () => {
      node.close?.();
      if (main) main.scrollTop = scroll;
      if (before instanceof HTMLElement && before.isConnected)
        before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (step.route && step.route !== location.pathname) navigate(step.route, { replace: true });
    if (!custom && location.key !== origin.key) onClose();
  }, [custom, origin.key, location.key, location.pathname, step.route, navigate, onClose]);

  useLayoutEffect(() => {
    const box = panel.current!;
    box.querySelector<HTMLButtonElement>('[data-primary]')?.focus({ preventScroll: true });
    const update = () => {
      const el = visibleTarget(step.target);
      setLayout({ rect: measure(el), height: box.offsetHeight });
    };
    const reveal = () => {
      const el = visibleTarget(step.target);
      const main = el?.closest('main');
      if (el && main) {
        const r = el.getBoundingClientRect();
        const bounds = main.getBoundingClientRect();
        // Laisser de la place à la bulle sous la cible, ou au-dessus en fin de page.
        const space = Math.max(12, (bounds.height - r.height - box.offsetHeight - 20) / 2);
        main.scrollTop += r.top - bounds.top - space;
      }
      update();
    };
    reveal();
    const observer = new MutationObserver(() => {
      if (visibleTarget(step.target)) {
        observer.disconnect();
        reveal();
      }
    });
    if (step.target && !visibleTarget(step.target))
      observer.observe(document.body, { childList: true, subtree: true });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    resize?.observe(box);
    window.addEventListener('resize', reveal);
    window.addEventListener('scroll', update, true);
    const timer = window.setTimeout(update, 360);
    return () => {
      observer.disconnect();
      resize?.disconnect();
      window.removeEventListener('resize', reveal);
      window.removeEventListener('scroll', update, true);
      window.clearTimeout(timer);
    };
  }, [step, location.pathname]);

  useEffect(() => {
    const handle = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.repeat) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'ArrowRight') next();
      else if (event.key === 'ArrowLeft') previous();
    };
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  });

  const { rect, height } = layout;
  return createPortal(
    <dialog
      ref={dialog}
      aria-labelledby="tour-title"
      aria-describedby="tour-description"
      aria-modal="true"
      className="fixed inset-0 z-[70] m-0 h-dvh max-h-none w-screen max-w-none overflow-hidden overscroll-none bg-transparent p-0 text-slate-900 backdrop:bg-transparent"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div
        aria-hidden
        className="pointer-events-none fixed rounded-2xl shadow-[0_0_0_9999px_rgb(15_23_42_/_0.56)]"
        style={
          rect
            ? {
                top: rect.top - 5,
                left: rect.left - 5,
                width: rect.width + 10,
                height: rect.height + 10,
                outline: '2px solid white',
              }
            : { top: 0, left: 0, width: 0, height: 0 }
        }
      />
      <div
        ref={panel}
        key={index}
        className="tour-bubble fixed max-h-[calc(100dvh-24px)] overflow-y-auto rounded-3xl bg-white p-5 shadow-2xl sm:p-6"
        style={position(rect, height, intro || finish)}
      >
        <div className="flex items-center gap-3">
          <div
            className={
              finish
                ? 'grid size-10 place-items-center rounded-2xl bg-teal-50 text-teal-700'
                : 'bg-brand-50 text-brand-600 grid size-10 place-items-center rounded-2xl'
            }
          >
            <Icon className="size-5" aria-hidden />
          </div>
          <div className="text-brand-600 flex-1 text-xs font-semibold">
            {step.section}
            {!intro && !finish && (
              <span className="ml-2 font-medium text-slate-500 tabular-nums">
                {custom ? index + 1 : index} / {custom ? steps.length : duration}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={close}
            aria-label="Fermer la visite"
            className="-mr-1 grid size-9 place-items-center rounded-lg text-slate-500 hover:bg-slate-100"
          >
            <X className="size-5" />
          </button>
        </div>
        <h2 id="tour-title" className="mt-4 text-xl leading-tight font-semibold tracking-tight">
          {step.title}
        </h2>
        <p id="tour-description" className="mt-2 text-sm leading-relaxed text-slate-600">
          {step.body}
        </p>
        {intro ? (
          <p className="mt-4 text-xs font-medium text-slate-500">
            {duration} étapes · Moins d’une minute
          </p>
        ) : (
          !finish && (
            <div aria-hidden className="mt-5 flex gap-1">
              {Array.from({ length: custom ? steps.length : duration }, (_, i) => (
                <span
                  key={i}
                  className={
                    'h-1 flex-1 rounded-full ' +
                    (i < (custom ? index + 1 : index) ? 'bg-brand-500' : 'bg-slate-200')
                  }
                />
              ))}
            </div>
          )
        )}
        <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
          {intro ? (
            <Button type="button" variant="ghost" onClick={close}>
              Plus tard
            </Button>
          ) : index > 0 ? (
            <Button
              type="button"
              variant="ghost"
              onClick={previous}
              aria-label="Précédent"
              className="px-2"
            >
              <ArrowLeft className="size-4" />
              {!finish && 'Retour'}
            </Button>
          ) : (
            <Button type="button" variant="ghost" onClick={close}>
              Passer
            </Button>
          )}
          {finish ? (
            <>
              <Button type="button" data-primary variant="secondary" onClick={close}>
                Terminer
              </Button>
              <Button
                type="button"
                className="max-sm:order-first max-sm:w-full"
                onClick={() => {
                  navigate('/dashboard/quotes?new=1');
                }}
              >
                <Plus className="size-4" />
                Créer un devis
              </Button>
            </>
          ) : (
            <Button data-primary type="button" onClick={next}>
              {last ? 'Terminer' : intro ? 'Commencer' : index === 0 ? "C'est parti" : 'Suivant'}
              {!last && <ArrowRight className="size-4" />}
            </Button>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
