import type { ReactNode } from 'react';

type Props = { title: string; subtitle?: string; action?: ReactNode; centered?: boolean };

// En-tête de page homogène (titre + sous-titre + action optionnelle).
export function PageHeader({ title, subtitle, action, centered }: Props) {
  return (
    <div data-tour="page-header" className={`mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:items-end sm:gap-4 ${centered ? 'sm:justify-center text-center' : 'sm:justify-between'}`}>
      <div className="min-w-0">
        <h1 className="truncate text-xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action && <div data-tour="page-action" className="shrink-0 whitespace-nowrap max-sm:[&>*]:w-full max-sm:[&>*]:justify-center">{action}</div>}
    </div>
  );
}
