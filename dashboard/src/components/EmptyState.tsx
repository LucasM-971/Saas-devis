import type { IconComponent } from '@/lib/icons';
import type { ReactNode } from 'react';

type Props = { icon: IconComponent; title: string; description?: string; action?: ReactNode };

// État vide générique pour les listes (aucun résultat / aucune donnée).
export function EmptyState({ icon: Icon, title, description, action }: Props) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="bg-brand-50 text-brand-600 grid size-12 place-items-center rounded-2xl">
        <Icon className="size-6" />
      </span>
      <p className="font-semibold tracking-tight text-slate-900">{title}</p>
      {description && (
        <p className="-mt-1 mb-1 max-w-sm text-sm leading-relaxed text-slate-600">{description}</p>
      )}
      {action}
    </div>
  );
}
