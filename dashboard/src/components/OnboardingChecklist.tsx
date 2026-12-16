import { useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Check, ChevronDown } from 'lucide-react';
import { Card } from '@/components/ui/Card';
import { buttonClasses } from '@/components/ui/button-variants';
import { useApi } from '@/hooks/useApi';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/cn';

type OnboardingStatus = {
  hasMetier: boolean;
  hasCatalog: boolean;
  hasZones: boolean;
  hasAssistant: boolean;
  hasQuote: boolean;
  complete: boolean;
};

const STEPS = [
  {
    key: 'hasMetier',
    label: 'Précisez votre activité',
    description: 'Sélectionnez un métier ou indiquez votre propre activité dans le catalogue.',
    action: 'Choisir mon activité',
    to: '/dashboard/catalogue',
  },
  {
    key: 'hasCatalog',
    label: 'Ajoutez votre première prestation',
    description: 'Enregistrez un prix pour le réutiliser dans vos devis.',
    action: 'Ouvrir le catalogue',
    to: '/dashboard/catalogue',
  },
  {
    key: 'hasZones',
    label: 'Définissez votre zone d’intervention',
    description: 'Indiquez les communes que vous desservez pour filtrer les demandes.',
    action: 'Définir ma zone',
    to: '/dashboard/zone',
  },
  {
    key: 'hasAssistant',
    label: 'Préparez les réponses de votre assistant',
    description: 'Ajoutez une question fréquente et sa réponse pour renseigner vos clients.',
    action: 'Configurer le chat',
    to: '/dashboard/chat?tab=knowledge',
  },
  {
    key: 'hasQuote',
    label: 'Préparez votre premier devis',
    description:
      'Choisissez un client et ajoutez vos prestations. Vous pourrez enregistrer un brouillon.',
    action: 'Créer mon premier devis',
    to: '/dashboard/quotes?new=1',
  },
] as const;

export function OnboardingChecklist() {
  const { activeMembership } = useAuth();
  const role = activeMembership?.role;
  // Le catalogue, les zones et le chat nécessitent les droits d’administration.
  if (!activeMembership || (role !== 'admin' && role !== 'owner')) return null;
  return <SetupProgress key={activeMembership.company.id} />;
}

function SetupProgress() {
  const { data } = useApi<OnboardingStatus>('/api/v1/onboarding');
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  if (!data) return null;

  // Le serveur compte aussi une activité personnalisée comme un métier renseigné.
  const next = STEPS.find((step) => !data[step.key]);
  if (!next) return null;
  const done = STEPS.filter((step) => data[step.key]).length;
  const progress = `${done} étapes sur ${STEPS.length} terminées`;

  return (
    <Card className="mb-4" padded={false}>
      <div className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:gap-5">
        <div className="flex shrink-0 items-center gap-3 md:border-r md:border-slate-200 md:pr-5">
          <div
            role="progressbar"
            aria-label="Premiers pas"
            aria-valuenow={done}
            aria-valuemin={0}
            aria-valuemax={STEPS.length}
            aria-valuetext={progress}
            className="relative grid size-11 place-items-center text-xs font-semibold text-slate-800 tabular-nums"
          >
            <svg viewBox="0 0 44 44" className="absolute inset-0 size-full -rotate-90" aria-hidden>
              <circle
                cx="22"
                cy="22"
                r="20"
                strokeWidth="3"
                stroke="currentColor"
                fill="none"
                className="text-slate-100"
              />
              <circle
                cx="22"
                cy="22"
                r="20"
                strokeWidth="3"
                stroke="currentColor"
                fill="none"
                className="text-teal-600"
                pathLength={STEPS.length}
                strokeDasharray={`${done} ${STEPS.length}`}
              />
            </svg>
            {done}/{STEPS.length}
          </div>
          <button
            type="button"
            onClick={() => setExpanded(!expanded)}
            aria-expanded={expanded}
            aria-controls={listId}
            className="flex min-h-11 flex-1 cursor-pointer items-center justify-between gap-3 rounded-lg text-left md:flex-col md:items-start md:justify-center md:gap-0.5"
          >
            <span className="text-sm font-semibold text-slate-900">Premiers pas</span>
            <span className="text-brand-600 flex items-center gap-1 text-xs font-medium">
              {expanded ? 'Réduire' : 'Voir les étapes'}
              <ChevronDown
                aria-hidden
                className={cn('size-3.5 transition-transform', expanded && 'rotate-180')}
              />
            </span>
          </button>
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-900">{next.label}</h2>
          <p className="mt-1 text-sm leading-5 text-slate-600">{next.description}</p>
        </div>
        <Link to={next.to} className={buttonClasses('secondary', 'md', 'text-brand-700 shrink-0')}>
          {next.action}
          <ArrowRight className="size-4" aria-hidden />
        </Link>
      </div>
      <ol
        id={listId}
        hidden={!expanded}
        className="grid gap-1 border-t border-slate-100 p-3 sm:grid-cols-2"
      >
        {STEPS.map((step, index) => {
          const complete = data[step.key];
          const current = next === step;
          return (
            <li key={step.key}>
              <Link
                to={complete && step.key === 'hasQuote' ? '/dashboard/quotes' : step.to}
                aria-current={current ? 'step' : undefined}
                className={cn(
                  'group flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors hover:bg-slate-50',
                  complete ? 'text-slate-600' : 'text-slate-800',
                  current && 'bg-brand-50 text-brand-700 hover:bg-brand-100 font-medium',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'grid size-5 shrink-0 place-items-center rounded-full text-xs font-medium',
                    complete
                      ? 'bg-teal-50 text-teal-700'
                      : current
                        ? 'bg-brand-600 text-white'
                        : 'bg-slate-100 text-slate-600',
                  )}
                >
                  {complete ? <Check className="size-3.5" /> : index + 1}
                </span>
                {complete && <span className="sr-only">Étape terminée. </span>}
                {complete && step.key === 'hasQuote' ? 'Premier devis créé' : step.label}
                {!complete && (
                  <ArrowRight
                    aria-hidden
                    className="group-hover:text-brand-600 ml-auto size-4 shrink-0 text-slate-400"
                  />
                )}
              </Link>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
