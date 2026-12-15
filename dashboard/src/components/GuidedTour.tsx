import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Building2,
  ChartBar,
  CreditCard,
  ClipboardList,
  FileText,
  Gauge,
  LifeBuoy,
  MapPin,
  Receipt,
  ListFilter,
  Palette,
  PanelLeft,
  PartyPopper,
  Plus,
  ScrollText,
  Settings,
  Share2,
  Sparkles,
  UserCog,
  UserPlus,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { cn } from '@/lib/cn';

// `route` = page à ouvrir pour l'étape ; `target` = valeur de l'attribut data-tour à mettre en avant.
// Sans cible (ou cible invisible, ex. menu fermé sur mobile), la bulle s'affiche au centre.
export type TourStep = {
  route?: string;
  target?: string;
  section: string;
  icon: LucideIcon;
  title: string;
  body: string;
};

// `route` = page à ouvrir ; `target` = attribut data-tour à mettre en avant (sinon bulle centrée).
// Textes volontairement courts : une idée par bulle.
const TOUR_STEPS: TourStep[] = [
  {
    route: '/dashboard',
    section: 'Bienvenue',
    icon: Sparkles,
    title: 'On fait le tour ?',
    body: 'Une minute pour découvrir votre espace, page par page.',
  },
  {
    route: '/dashboard',
    target: 'nav',
    section: 'Accueil',
    icon: PanelLeft,
    title: 'Le menu',
    body: 'Toutes vos sections, au même endroit.',
  },
  {
    route: '/dashboard',
    target: 'stats',
    section: 'Accueil',
    icon: Gauge,
    title: 'Vos chiffres clés',
    body: 'Cliquez sur une carte pour voir les devis concernés.',
  },
  {
    route: '/dashboard',
    target: 'recent-quotes',
    section: 'Accueil',
    icon: FileText,
    title: 'Derniers devis',
    body: 'Ouvrez-en un d’un clic, sans quitter l’accueil.',
  },
  {
    route: '/dashboard',
    target: 'pipeline',
    section: 'Accueil',
    icon: ChartBar,
    title: 'Par statut',
    body: 'Le montant de vos devis à chaque étape.',
  },
  {
    route: '/dashboard',
    target: 'company-switcher',
    section: 'Accueil',
    icon: Building2,
    title: 'Votre entreprise',
    body: 'Basculez entre vos entreprises (offre Entreprise).',
  },
  {
    route: '/dashboard',
    target: 'new-quote',
    section: 'Accueil',
    icon: Plus,
    title: 'Nouveau devis',
    body: 'Créez un devis à la main, depuis n’importe où.',
  },
  {
    route: '/dashboard/quotes',
    target: 'nav-/dashboard/quotes',
    section: 'Devis',
    icon: FileText,
    title: 'Vos devis',
    body: 'Chaque demande client devient un brouillon chiffré.',
  },
  {
    route: '/dashboard/quotes',
    target: 'quotes-list',
    section: 'Devis',
    icon: ListFilter,
    title: 'Filtrer et traiter',
    body: 'Relisez, ajustez, validez, envoyez.',
  },
  {
    route: '/dashboard/invoices',
    target: 'nav-/dashboard/invoices',
    section: 'Factures',
    icon: Receipt,
    title: 'Vos factures',
    body: 'Un devis accepté se transforme en facture.',
  },
  {
    route: '/dashboard/quote-template',
    target: 'main',
    section: 'Personnaliser',
    icon: Palette,
    title: 'Votre style',
    body: 'Logo, couleurs et mentions de vos devis PDF.',
  },
  {
    route: '/dashboard/leads',
    target: 'leads-list',
    section: 'Prospects',
    icon: Users,
    title: 'Prospects',
    body: 'Les demandes non chiffrées, avec la raison.',
  },
  {
    route: '/dashboard/members',
    target: 'members-list',
    section: 'Membres',
    icon: UserCog,
    title: 'Votre équipe',
    body: 'Qui a accès à l’espace, et avec quel rôle.',
  },
  {
    route: '/dashboard/members',
    target: 'page-action',
    section: 'Membres',
    icon: UserPlus,
    title: 'Inviter',
    body: 'Ajoutez un collègue par e-mail.',
  },
  {
    route: '/dashboard/audit',
    target: 'audit-filters',
    section: 'Journal',
    icon: ScrollText,
    title: 'Historique',
    body: 'Qui a fait quoi, et quand.',
  },
  {
    route: '/dashboard/chat',
    target: 'chat-tabs',
    section: 'Chat AI',
    icon: Bot,
    title: 'Votre assistant',
    body: 'Sa base de connaissances, et un chat pour le tester.',
  },
  {
    route: '/dashboard/chat',
    target: 'page-action',
    section: 'Chat AI',
    icon: Share2,
    title: 'Partager',
    body: 'Le widget pour votre site, ou un lien direct.',
  },
  {
    route: '/dashboard/subscription',
    target: 'plans',
    section: 'Abonnement',
    icon: CreditCard,
    title: 'Votre offre',
    body: 'Quotas, facturation, changement d’offre.',
  },
  {
    route: '/dashboard/entreprise',
    target: 'nav-/dashboard/entreprise',
    section: 'Entreprise',
    icon: Building2,
    title: 'Votre entreprise',
    body: 'Coordonnées, mentions légales et paiement en ligne.',
  },
  {
    route: '/dashboard/catalogue',
    target: 'nav-/dashboard/catalogue',
    section: 'Catalogue',
    icon: ClipboardList,
    title: 'Votre catalogue',
    body: 'Vos prestations et tarifs, utilisés pour chiffrer.',
  },
  {
    route: '/dashboard/zone',
    target: 'nav-/dashboard/zone',
    section: 'Secteur d’action',
    icon: MapPin,
    title: 'Où intervenez-vous ?',
    body: 'Cliquez sur une ville, un département ou une région.',
  },
  {
    route: '/dashboard/settings',
    target: 'settings-tabs',
    section: 'Réglages',
    icon: Settings,
    title: 'Réglages',
    body: 'Profil, notifications et données.',
  },
  {
    route: '/dashboard/contact',
    target: 'nav-/dashboard/contact',
    section: 'Contact',
    icon: LifeBuoy,
    title: 'Besoin d’aide ?',
    body: 'Écrivez-nous, on vous répond vite.',
  },
  {
    route: '/dashboard',
    target: 'help',
    section: 'Terminé',
    icon: PartyPopper,
    title: 'Vous êtes prêt !',
    body: 'Relancez la visite ici quand vous voulez.',
  },
];

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;
const GAP = 14;
const BUBBLE_W = 300;
const WAIT_MS = 1500;

function findRect(target?: string): Rect | null {
  if (!target) return null;
  // Plusieurs éléments peuvent porter la même cible (versions mobile/desktop) : on prend le visible.
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth) {
      // Grande zone (ex. page entière) : on la borne à l'écran.
      const top = Math.max(r.top, 8);
      const bottom = Math.min(r.bottom, window.innerHeight - 8);
      return { top, left: r.left, width: r.width, height: Math.max(0, bottom - top) };
    }
  }
  return null;
}

function bubblePosition(rect: Rect | null, bubbleH: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const w = Math.min(BUBBLE_W, vw - 24);
  if (!rect) return { top: Math.max(12, (vh - bubbleH) / 2), left: (vw - w) / 2, width: w };
  const clampX = (x: number) => Math.min(Math.max(12, x), vw - w - 12);
  const clampY = (y: number) => Math.min(Math.max(12, y), vh - bubbleH - 12);
  // À droite pour les éléments étroits (menu), sinon dessous, sinon dessus, sinon par-dessus en bas.
  if (rect.width < vw / 3 && rect.left + rect.width + PAD + GAP + w < vw) {
    return { top: clampY(rect.top), left: rect.left + rect.width + PAD + GAP, width: w };
  }
  const below = rect.top + rect.height + PAD + GAP;
  if (below + bubbleH < vh - 12) return { top: below, left: clampX(rect.left), width: w };
  const above = rect.top - PAD - GAP - bubbleH;
  if (above > 12) return { top: above, left: clampX(rect.left), width: w };
  return { top: vh - bubbleH - 16, left: clampX(rect.left + rect.width - w), width: w };
}

type Props = { open: boolean; onClose: () => void; steps?: TourStep[] };

export function GuidedTour({ open, onClose, steps = TOUR_STEPS }: Props) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [index, setIndex] = useState(0);
  const [dir, setDir] = useState<1 | -1>(1);
  const [rect, setRect] = useState<Rect | null>(null);
  const [ready, setReady] = useState(false);
  const [bubble, setBubble] = useState<HTMLDivElement | null>(null);
  const [bubbleH, setBubbleH] = useState(200);
  const [, setTick] = useState(0);
  const step = steps[index];
  const last = index === steps.length - 1;

  useEffect(() => {
    if (open) setIndex(0);
  }, [open]);

  // Ouvre la page de l'étape si besoin.
  useEffect(() => {
    if (open && step?.route && pathname !== step.route) navigate(step.route);
  }, [open, step, pathname, navigate]);

  // Attend que la cible apparaisse (page qui charge ses données), la fait défiler à l'écran, puis la mesure.
  useEffect(() => {
    if (!open || !step) return;
    setReady(false);
    if (step.route && pathname !== step.route) return;
    let raf = 0;
    const start = performance.now();
    const look = () => {
      const el = step.target
        ? document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`)
        : null;
      const found = step.target ? findRect(step.target) : null;
      // Élément présent mais masqué (menu fermé sur mobile) : inutile d'attendre, bulle centrée.
      // Cible absente de la page (ex. bouton réservé à un rôle) : on saute l'étape dans le sens du parcours.
      const timedOut = performance.now() - start > WAIT_MS;
      const skipTo = index + dir;
      if (step.target && !el && timedOut && skipTo >= 0 && skipTo < steps.length) {
        setIndex(skipTo);
        return;
      }
      if (!step.target || found || el || timedOut) {
        el?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
        setRect(found);
        setReady(true);
        return;
      }
      raf = requestAnimationFrame(look);
    };
    raf = requestAnimationFrame(look);
    return () => cancelAnimationFrame(raf);
  }, [open, step, index, pathname, dir, steps.length]);

  // Suit la cible au défilement / redimensionnement.
  useEffect(() => {
    if (!open || !ready || !step) return;
    const measure = () => {
      setRect(findRect(step.target));
      setTick((t) => t + 1);
    };
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    const id = window.setTimeout(measure, 350); // après le défilement doux
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
      window.clearTimeout(id);
    };
  }, [open, ready, step]);

  useLayoutEffect(() => {
    if (bubble) setBubbleH(bubble.offsetHeight);
  }, [bubble, index, rect, ready]);

  const next = useCallback(() => {
    if (last) return onClose();
    setDir(1);
    setIndex((i) => i + 1);
  }, [last, onClose]);
  const prev = useCallback(() => {
    setDir(-1);
    setIndex((i) => Math.max(0, i - 1));
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight' || e.key === 'Enter') next();
      else if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, next, prev]);

  if (!open || !step) return null;
  const pos = bubblePosition(ready ? rect : null, bubbleH);
  const Icon = step.icon;
  const sections = [...new Set(steps.map((st) => st.section))];
  const sectionIndex = sections.indexOf(step.section);

  return createPortal(
    <div className="fixed inset-0 z-[70]" aria-live="polite">
      {/* Fond assombri, percé autour de la cible ; le trou glisse d'une cible à l'autre */}
      <div
        className="pointer-events-none fixed rounded-xl transition-all duration-300 ease-out motion-reduce:transition-none"
        style={
          ready && rect
            ? {
                top: rect.top - PAD,
                left: rect.left - PAD,
                width: rect.width + PAD * 2,
                height: rect.height + PAD * 2,
                boxShadow: '0 0 0 9999px rgb(15 23 42 / 0.55)',
              }
            : {
                top: window.innerHeight / 2,
                left: window.innerWidth / 2,
                width: 0,
                height: 0,
                boxShadow: '0 0 0 9999px rgb(15 23 42 / 0.55)',
              }
        }
      >
        {ready && rect && (
          <span className="ring-brand-400 absolute inset-0 animate-ping rounded-xl ring-2 [animation-duration:1.6s] [animation-iteration-count:2] motion-reduce:hidden" />
        )}
        {ready && rect && <span className="ring-brand-400 absolute inset-0 rounded-xl ring-2" />}
      </div>
      {/* Bloque les clics sur l'app pendant la visite */}
      <div className="fixed inset-0" />

      <div
        key={index}
        ref={setBubble}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        className="tour-bubble bg-surface shadow-pop fixed rounded-2xl p-1.5 ring-1 ring-slate-900/5 transition-[top,left,opacity] duration-300 ease-out motion-reduce:transition-none"
        style={{ top: pos.top, left: pos.left, width: pos.width, opacity: ready ? 1 : 0 }}
      >
        {/* En-tête teinté : icône de l'étape + section + progression par section */}
        <div className="from-brand-50 relative overflow-hidden rounded-xl bg-gradient-to-br to-white px-3.5 pt-3 pb-3">
          <Icon
            aria-hidden="true"
            className="text-brand-600/[0.07] pointer-events-none absolute -top-3 -right-3 size-20"
            strokeWidth={1.5}
          />
          <div className="flex items-center justify-between">
            <span className="tour-icon bg-brand-600 grid size-9 place-items-center rounded-xl text-white shadow-sm">
              <Icon className="size-[18px]" />
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la visite"
              className="grid size-7 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="text-brand-600 mt-3 text-xs font-medium">{step.section}</p>
          <h2
            id="tour-title"
            className="mt-0.5 text-base leading-snug font-semibold text-slate-900"
          >
            {step.title}
          </h2>
          <p className="mt-1 text-sm leading-snug text-slate-600">{step.body}</p>
        </div>

        <div className="flex items-center gap-1 px-2 pt-2.5" aria-hidden="true">
          {sections.map((name, i) => (
            <span
              key={name}
              className={cn(
                'h-1 flex-1 rounded-full transition-colors duration-300',
                i < sectionIndex
                  ? 'bg-brand-300'
                  : i === sectionIndex
                    ? 'bg-brand-600'
                    : 'bg-slate-200',
              )}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2 px-2 pt-2.5 pb-1">
          {last ? (
            <span />
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="rounded-md px-1 text-sm whitespace-nowrap text-slate-500 hover:text-slate-900"
            >
              Passer
            </button>
          )}
          <div className="flex items-center gap-1.5">
            {index > 0 && (
              <Button size="sm" variant="ghost" onClick={prev} aria-label="Précédent">
                <ArrowLeft className="size-4" />
              </Button>
            )}
            <Button size="sm" onClick={next} autoFocus>
              {last ? 'Terminer' : index === 0 ? "C'est parti" : 'Suivant'}
              {!last && <ArrowRight className="size-4" />}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
