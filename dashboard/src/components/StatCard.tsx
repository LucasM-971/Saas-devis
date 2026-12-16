import { ChevronRight, Maximize2 } from '@/lib/icons';
import type { IconComponent } from '@/lib/icons';
import { Link } from 'react-router-dom';
import { Card } from '@/components/ui/Card';

const tones = {
  brand: 'bg-brand-50 text-brand-700',
  amber: 'bg-amber-50 text-amber-700',
  blue: 'bg-blue-50 text-blue-700',
  green: 'bg-emerald-50 text-emerald-700',
};

type Props = {
  icon?: IconComponent;
  tone?: keyof typeof tones;
  label: string;
  value: string;
  featured?: boolean;
  hint?: string;
  to?: string;
  onClick?: () => void;
};

// Rend les espaces de milliers sécables pour couper proprement les gros montants.
function breakableNumber(value: string): string {
  return value.replace(/\u202F/g, ' ');
}

// Tuile d'indicateur, statique par défaut, actionnable (lien) quand `to` est fourni.
export function StatCard({
  featured,
  label,
  value,
  hint,
  to,
  onClick,
  icon: Icon,
  tone = 'brand',
}: Props) {
  if (onClick || to) {
    const Indicator = onClick ? Maximize2 : ChevronRight;
    const className =
      'group flex min-w-0 cursor-pointer flex-col gap-2 rounded-card border p-3 text-left shadow-card transition-colors focus-visible:border-brand-400 sm:p-4 ' +
      (featured
        ? 'border-brand-600 bg-brand-600 hover:bg-brand-700 [&>span]:text-white [&>span>svg]:text-white/75 [&>span>span]:bg-white/15 [&>span>span]:text-white'
        : 'border-slate-200 bg-surface hover:border-brand-300 hover:bg-brand-50/40 active:bg-brand-50');
    const content = (
      <>
        <span className="flex w-full items-center gap-1.5 text-xs font-medium text-slate-600 sm:text-sm">
          {Icon && (
            <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${tones[tone]}`}>
              <Icon aria-hidden="true" strokeWidth={1.8} className="size-4" />
            </span>
          )}
          {label}
          <Indicator
            aria-hidden
            className="group-hover:text-brand-600 group-focus-visible:text-brand-600 ml-auto size-3.5 shrink-0 text-slate-400 transition-colors"
          />
        </span>
        <span className="mt-auto max-w-full text-lg leading-tight font-semibold tracking-tight [overflow-wrap:anywhere] text-slate-950 tabular-nums sm:text-2xl">
          {breakableNumber(value)}
        </span>
        {hint && <span className="text-xs text-slate-500">{hint}</span>}
      </>
    );
    return to ? (
      <Link to={to} className={className}>
        {content}
      </Link>
    ) : (
      <button type="button" className={className} aria-haspopup="dialog" onClick={onClick}>
        {content}
      </button>
    );
  }

  const body = (
    <>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-xs font-medium text-slate-600 sm:text-sm">
          {Icon && (
            <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${tones[tone]}`}>
              <Icon aria-hidden="true" strokeWidth={1.8} className="size-4" />
            </span>
          )}
          {label}
        </p>
        <p className="mt-1 text-xl leading-tight font-semibold tracking-tight text-slate-900 tabular-nums sm:text-2xl">
          {breakableNumber(value)}
        </p>
        {hint && <p className="mt-0.5 truncate text-xs text-slate-500">{hint}</p>}
      </div>
    </>
  );

  return <Card className="flex items-start justify-between p-4">{body}</Card>;
}
