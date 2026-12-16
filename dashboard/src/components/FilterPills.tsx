import { Select } from '@/components/ui/Select';
import { cn } from '@/lib/cn';

export type FilterOption<T extends string> = { id: T; label: string; count?: number };

type Props<T extends string> = {
  options: FilterOption<T>[];
  value: T;
  onChange: (id: T) => void;
  /** Nom accessible du filtre (lu par les lecteurs d'écran). */
  label: string;
  /** Libellé court affiché devant la liste (ex. « Statut »). */
  title?: string;
  className?: string;
  /** Ancre pour la visite guidée. */
  tour?: string;
};

// Filtre exclusif sous forme de liste déroulante native, identique sur mobile et bureau.
export function FilterPills<T extends string>({
  options,
  value,
  onChange,
  label,
  title,
  className,
  tour,
}: Props<T>) {
  return (
    <label
      data-tour={tour}
      className={cn(
        'flex min-w-0 items-center gap-2 text-sm text-slate-600 max-sm:[&>div]:flex-1',
        className,
      )}
    >
      {title && <span className="shrink-0">{title}</span>}
      <Select
        aria-label={label}
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="font-medium sm:min-w-44"
      >
        {options.map(({ id, label: optionLabel, count }) => (
          <option key={id} value={id}>
            {count !== undefined ? `${optionLabel} (${count})` : optionLabel}
          </option>
        ))}
      </Select>
    </label>
  );
}
