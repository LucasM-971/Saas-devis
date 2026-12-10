import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';

export type FilterOption<T extends string> = { id: T; label: string; count?: number };

type Props<T extends string> = {
  options: FilterOption<T>[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  className?: string;
};

// Au-delà de ce nombre d'options, le mobile passe en liste déroulante.
const MAX_SEGMENTS = 3;

// Filtres exclusifs, sans défilement horizontal.
// ≥ sm : pastilles qui passent à la ligne.
// Mobile : sélecteur segmenté pleine largeur (peu d'options) ou liste déroulante native.
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
  className,
}: Props<T>) {
  const segmented = options.length <= MAX_SEGMENTS;

  return (
    <div className={className}>
      {/* Mobile */}
      <div className="sm:hidden">
        {segmented ? (
          <div
            role="group"
            aria-label={label}
            className="grid gap-1 rounded-lg bg-slate-100 p-1"
            style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
          >
            {options.map(({ id, label: optionLabel, count }) => {
              const active = id === value;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onChange(id)}
                  className={cn(
                    'flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-md px-2 text-sm font-medium transition-colors',
                    active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500',
                  )}
                >
                  <span className="truncate">{optionLabel}</span>
                  {count !== undefined && (
                    <span
                      className={cn('tabular-nums', active ? 'text-brand-600' : 'text-slate-400')}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <Select
            aria-label={label}
            value={value}
            onChange={(e) => onChange(e.target.value as T)}
            className="font-medium"
          >
            {options.map(({ id, label: optionLabel, count }) => (
              <option key={id} value={id}>
                {count !== undefined ? `${optionLabel} (${count})` : optionLabel}
              </option>
            ))}
          </Select>
        )}
      </div>

      {/* ≥ sm */}
      <div role="group" aria-label={label} className="hidden flex-wrap gap-2 sm:flex">
        {options.map(({ id, label: optionLabel, count }) => {
          const active = id === value;
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors',
                active
                  ? 'border-brand-200 bg-brand-50 text-brand-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
              )}
            >
              {optionLabel}
              {count !== undefined && <span className="text-slate-400 tabular-nums">{count}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}
