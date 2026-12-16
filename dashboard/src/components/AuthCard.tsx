import type { ReactNode } from 'react';

type Props = { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode };

// Carte d'authentification homogène pour login / register / mot de passe…
export function AuthCard({ title, subtitle, children, footer }: Props) {
  return (
    <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-surface p-5 shadow-card sm:p-8 [&_input:not([type=checkbox])]:h-11 max-sm:[&_input]:text-base">
      <div className="mb-6 text-center">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-2 text-sm leading-relaxed text-slate-600">{subtitle}</p>}
      </div>
      {children}
      {footer && <div className="mt-6 border-t border-slate-100 pt-5 text-center text-sm text-slate-600">{footer}</div>}
    </div>
  );
}
