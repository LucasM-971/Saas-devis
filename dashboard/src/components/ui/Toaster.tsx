import { useSyncExternalStore } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { cn } from '@/lib/cn';
import { dismissToast, getToasts, subscribeToasts, type ToastTone } from '@/lib/toast';

const ICONS: Record<ToastTone, typeof Info> = {
  success: CircleCheck,
  error: CircleAlert,
  info: Info,
};

const ICON_COLORS: Record<ToastTone, string> = {
  success: 'text-emerald-600',
  error: 'text-danger',
  info: 'text-brand-600',
};

// Pile de toasts en bas à droite (en bas au centre sur mobile), au-dessus des modales.
export function Toaster() {
  const toasts = useSyncExternalStore(subscribeToasts, getToasts, getToasts);

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center gap-2 p-4 sm:items-end sm:p-6"
    >
      {toasts.map((t) => {
        const Icon = ICONS[t.tone];
        return (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className="toast-enter rounded-card bg-surface shadow-pop pointer-events-auto flex w-full max-w-sm items-start gap-3 border border-slate-200 px-4 py-3"
          >
            <Icon
              className={cn('mt-0.5 size-4 shrink-0', ICON_COLORS[t.tone])}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-slate-900">{t.title}</p>
              {t.description && <p className="mt-0.5 text-sm text-slate-500">{t.description}</p>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(t.id)}
              className="-m-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Fermer la notification"
            >
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
