import { useRef, useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/cn';

type Props = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  size?: 'md' | 'lg' | 'xl' | 'stats';
  children: ReactNode;
  footer?: ReactNode;
};

const sizes = { md: 'max-w-md', lg: 'max-w-2xl', xl: 'max-w-4xl', stats: 'max-w-6xl' };

// Fenêtre modale centrée. Ferme sur Échap ou clic sur le fond.
export function Modal({ open, onClose, title, size = 'lg', children, footer }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return;
    if (size === 'stats') {
      const element = dialog.current!;
      const overflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      element.showModal();
      return () => {
        element.close();
        document.body.style.overflow = overflow;
      };
    }
  }, [open, size]);

  useEffect(() => {
    if (!open || size === 'stats') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, size]);

  if (!open) return null;

  if (size === 'stats')
    return (
      <dialog
        ref={dialog}
        aria-labelledby="stats-heading"
        onCancel={(event) => {
          event.preventDefault();
          onClose();
        }}
        onClick={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
        className="bg-surface m-auto h-dvh max-h-dvh w-full max-w-6xl text-slate-900 shadow-xl backdrop:bg-slate-950/45 backdrop:backdrop-blur-sm sm:h-[min(920px,94dvh)] sm:w-[94vw] sm:rounded-3xl"
      >
        <div className="flex h-full flex-col">
          <header className="flex items-center justify-between border-b border-slate-200 px-4 py-3 sm:px-7 sm:py-4">
            <h2 id="stats-heading" className="text-lg font-semibold tracking-tight sm:text-xl">
              {title}
            </h2>
            <button
              type="button"
              aria-label="Fermer"
              onClick={onClose}
              className="grid size-9 place-items-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
            >
              <X className="size-5" />
            </button>
          </header>
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-7 sm:py-5">
            {children}
          </div>
        </div>
      </dialog>
    );

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4">
      <button
        type="button"
        aria-label="Fermer"
        className="absolute inset-0 bg-slate-950/40 backdrop-blur-xs"
        onClick={onClose}
      />
      <div
        className={cn(
          'bg-surface relative flex max-h-[calc(100dvh-2rem)] w-full flex-col rounded-3xl shadow-xl',
          sizes[size],
        )}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <h2 className="text-lg font-semibold tracking-tight text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="grid size-9 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <X className="size-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-5">{children}</div>
        {footer && <div className="border-t border-slate-200 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
