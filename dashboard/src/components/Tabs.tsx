import type { IconComponent } from '@/lib/icons';
import { cn } from '@/lib/cn';

export type Tab = { id: string; label: string; icon?: IconComponent };

type Props = { tabs: Tab[]; active: string; onChange: (id: string) => void; className?: string };

// Navigation par onglets soulignés (style « tabs » horizontal).
export function Tabs({ tabs, active, onChange, className }: Props) {
  return (
    <div
      className={cn(
        '-mx-4 flex [scrollbar-width:none] gap-1 overflow-x-auto border-b border-slate-200 px-4 sm:mx-0 sm:px-0',
        className,
      )}
    >
      {tabs.map(({ id, label, icon: Icon }) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === active}
          onClick={(event) => {
            event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            onChange(id);
          }}
          className={cn(
            'flex shrink-0 items-center gap-2 rounded-t-lg border-b-2 px-3 py-2.5 text-sm font-medium whitespace-nowrap transition-colors focus-visible:-outline-offset-2',
            id === active
              ? 'border-brand-600 bg-brand-50 text-slate-900'
              : 'border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900',
          )}
        >
          {Icon && <Icon className="size-4 shrink-0" />}
          {label}
        </button>
      ))}
    </div>
  );
}
