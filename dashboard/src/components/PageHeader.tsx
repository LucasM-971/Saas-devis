import type { ReactNode } from 'react';

type Props = { title: string; subtitle?: string; action?: ReactNode; centered?: boolean };

// En-tête de page homogène (titre + sous-titre + action optionnelle).
export function PageHeader({ title, subtitle, action, centered }: Props) {
  return (
    <div
      data-tour="page-header"
      className={`mb-4 flex flex-col gap-3 sm:mb-5 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 ${centered ? 'text-center sm:justify-center' : 'sm:justify-between'}`}
    >
      <div className="min-w-0">
        <h1 className="text-[1.375rem] leading-tight font-semibold tracking-tight break-words text-slate-950 sm:text-2xl">
          {title}
        </h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {action && (
        <div
          data-tour="page-action"
          className="max-w-full max-sm:[&>*]:w-full max-sm:[&>*]:justify-center [&>div]:flex-wrap [&>div>button]:max-sm:flex-1"
        >
          {action}
        </div>
      )}
    </div>
  );
}
