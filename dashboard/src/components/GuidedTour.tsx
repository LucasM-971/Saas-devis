import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';

// `route` = page à ouvrir pour l'étape ; `target` = valeur de l'attribut data-tour à mettre en avant.
// Sans cible (ou cible invisible, ex. menu fermé sur mobile), la bulle s'affiche au centre.
export type TourStep = { route?: string; target?: string; title: string; body: string };

const TOUR_STEPS: TourStep[] = [
  {
    route: '/app',
    title: 'Bienvenue sur votre espace 👋',
    body: 'On fait le tour complet du dashboard, page par page. Vous pouvez passer la visite à tout moment, et la relancer plus tard avec le bouton « ? » en haut.',
  },
  // — Accueil
  {
    route: '/app',
    target: 'nav',
    title: 'Le menu principal',
    body: 'Toutes les sections de votre espace. Sur ordinateur, le bouton en bas du menu le replie pour gagner de la place.',
  },
  {
    route: '/app',
    target: 'stats',
    title: 'Vos chiffres clés',
    body: 'Demandes en attente, devis à valider, montant en cours et taux d’acceptation. Cliquez sur une carte pour voir les devis correspondants.',
  },
  {
    route: '/app',
    target: 'recent-quotes',
    title: 'Derniers devis',
    body: 'Les 5 devis les plus récents. Cliquez sur une ligne pour l’ouvrir sans quitter l’accueil.',
  },
  {
    route: '/app',
    target: 'pipeline',
    title: 'Répartition par statut',
    body: 'Combien de devis, et pour quel montant, à chaque étape : brouillon, en attente, validé, envoyé, accepté…',
  },
  {
    route: '/app',
    target: 'company-switcher',
    title: 'Votre entreprise',
    body: "L'entreprise active. Si vous en gérez plusieurs (offre Entreprise), basculez de l'une à l'autre ici.",
  },
  {
    route: '/app',
    target: 'new-quote',
    title: 'Nouveau devis',
    body: 'Créez un devis à la main depuis n’importe quelle page, par exemple après un appel.',
  },
  // — Devis
  {
    route: '/app/quotes',
    target: 'nav-/app/quotes',
    title: 'Devis',
    body: "Le cœur de l'outil : chaque conversation qualifiée devient un brouillon chiffré à partir de votre grille de prix.",
  },
  {
    route: '/app/quotes',
    target: 'quotes-list',
    title: 'Tous vos devis',
    body: 'Recherchez un client, filtrez par statut, puis ouvrez un devis pour le relire, l’ajuster, le valider et l’envoyer.',
  },
  // — Personnaliser
  {
    route: '/app/quote-template',
    target: 'main',
    title: 'Personnaliser le devis',
    body: 'Logo, couleurs, mentions et mise en page de vos devis PDF et e-mails, avec un aperçu en direct.',
  },
  // — Prospects
  {
    route: '/app/leads',
    target: 'leads-list',
    title: 'Prospects',
    body: "Les demandes qui n'ont pas pu devenir un devis automatiquement (prestation non proposée, zone non desservie, infos manquantes…), avec la raison pour les recontacter.",
  },
  // — Membres
  {
    route: '/app/members',
    target: 'members-list',
    title: 'Membres',
    body: 'Les personnes qui ont accès à votre espace et leur rôle.',
  },
  {
    route: '/app/members',
    target: 'page-action',
    title: 'Inviter un collègue',
    body: 'Envoyez une invitation par e-mail pour partager le traitement des devis.',
  },
  // — Journal
  {
    route: '/app/audit',
    target: 'audit-filters',
    title: "Journal d'activité",
    body: 'Qui a modifié, validé ou envoyé quoi, et quand. Filtrez par type d’action ou recherchez un élément précis.',
  },
  // — Chat AI
  {
    route: '/app/chat',
    target: 'chat-tabs',
    title: 'Chat AI',
    body: 'Trois volets : la base de connaissances de votre assistant, un chat de test, et le partage (widget à intégrer sur votre site ou lien direct).',
  },
  {
    route: '/app/chat',
    target: 'page-action',
    title: 'Partager & intégrer',
    body: "Récupérez ici le code du widget ou le lien de chat à envoyer à vos clients si vous n'avez pas de site.",
  },
  // — Abonnement
  {
    route: '/app/subscription',
    target: 'plans',
    title: 'Abonnement',
    body: 'Votre offre, vos quotas et la facturation. Changez d’offre quand votre activité grandit.',
  },
  // — Réglages
  {
    route: '/app/settings',
    target: 'settings-tabs',
    title: 'Réglages',
    body: 'Profil, entreprise, catalogue de prestations et prix, notifications et données : tout se règle ici.',
  },
  // — Fin
  {
    route: '/app',
    target: 'help',
    title: 'C’est tout bon ✅',
    body: 'Ce bouton relance la visite quand vous voulez. Bon travail !',
  },
];

type Rect = { top: number; left: number; width: number; height: number };

const PAD = 6;
const GAP = 14;
const BUBBLE_W = 340;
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
  const progress = ((index + 1) / steps.length) * 100;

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
        className="tour-bubble rounded-card bg-surface shadow-pop fixed overflow-hidden transition-[top,left,opacity] duration-300 ease-out motion-reduce:transition-none"
        style={{ top: pos.top, left: pos.left, width: pos.width, opacity: ready ? 1 : 0 }}
      >
        <div className="h-1 bg-slate-100">
          <div
            className="bg-brand-600 h-full transition-[width] duration-300"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="p-4">
          <div className="flex items-start justify-between gap-3">
            <h2 id="tour-title" className="text-base font-semibold text-slate-900">
              {step.title}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la visite"
              className="-mt-1 -mr-1 grid size-7 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="size-4" />
            </button>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{step.body}</p>
          <div className="mt-4 flex items-center justify-between gap-2">
            {last ? (
              <span className="text-xs text-slate-400 tabular-nums">
                {index + 1} / {steps.length}
              </span>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="whitespace-nowrap text-sm font-medium text-slate-500 underline-offset-2 hover:text-slate-900 hover:underline"
              >
                Passer la visite
              </button>
            )}
            <div className="flex items-center gap-2">
              {!last && (
                <span className="mr-1 text-xs text-slate-400 tabular-nums">
                  {index + 1} / {steps.length}
                </span>
              )}
              {index > 0 && (
                <Button size="sm" variant="secondary" onClick={prev} aria-label="Précédent">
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
      </div>
    </div>,
    document.body,
  );
}
