import { useEffect } from 'react';
import { Logo } from '@/components/Logo';

/**
 * Page de maintenance. Activée au build avec VITE_MAINTENANCE_MODE=true :
 * toutes les routes affichent alors cette page (voir App.tsx).
 */
export default function Maintenance() {
  useEffect(() => {
    document.title = 'Maintenance en cours';
  }, []);

  return (
    <main className="bg-canvas flex min-h-full items-center justify-center px-4 py-16">
      <div className="rounded-3xl border border-slate-200 bg-surface shadow-card w-full max-w-md p-6 text-center sm:p-8">
        <div className="bg-brand-50 text-slate-900 mx-auto mb-6 flex h-14 w-14 items-center justify-center rounded-full">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-7 w-7"
          >
            <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
          </svg>
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Maintenance en cours</h1>
        <p className="mt-3 text-slate-600">
          Nous améliorons le service. Le site sera de nouveau disponible très bientôt.
        </p>
        <p className="mt-2 text-sm text-slate-500">Merci de votre patience.</p>
        <div className="mt-6 border-t border-slate-100 pt-5"><Logo /></div>
      </div>
    </main>
  );
}
