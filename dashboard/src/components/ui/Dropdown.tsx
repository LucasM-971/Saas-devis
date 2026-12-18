import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

type Props = {
  trigger: ReactNode;
  align?: 'left' | 'right';
  className?: string;
  children: (close: () => void) => ReactNode;
};

// Menu déroulant générique : ferme au clic extérieur ou sur un élément.
export function Dropdown({ trigger, align = 'right', className, children }: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'closed' | 'open' | 'closing'>('closed');
  const open = state === 'open';
  const close = () => setState((value) => (value === 'open' ? 'closing' : value));

  // Attend uniquement les transitions actives. Une réouverture annule le démontage.
  useLayoutEffect(() => {
    if (state !== 'closing') return;
    const animations = panel.current?.getAnimations?.() ?? [];
    if (!animations.length) {
      setState('closed');
      return;
    }
    let cancelled = false;
    Promise.allSettled(animations.map((animation) => animation.finished)).then(() => {
      if (!cancelled) setState('closed');
    });
    return () => {
      cancelled = true;
    };
  }, [state]);

  return (
    <div
      className="relative min-w-0"
      onKeyDown={(e) => {
        if (open && e.key === 'Escape') {
          e.stopPropagation();
          close();
          button.current?.focus();
        }
      }}
      onBlur={(e) => {
        if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close();
      }}
    >
      <button
        ref={button}
        aria-expanded={open}
        type="button"
        onClick={() => (open ? close() : setState('open'))}
        className="block max-w-full rounded-xl"
      >
        {trigger}
      </button>
      {state !== 'closed' && (
        <>
          <button
            type="button"
            hidden={!open}
            aria-hidden
            tabIndex={-1}
            className="fixed inset-0 z-10 cursor-default"
            onClick={close}
          />
          <div
            ref={panel}
            inert={!open}
            className={cn(
              'menu-panel bg-surface absolute z-20 mt-2 max-h-[65dvh] min-w-56 overflow-y-auto overscroll-contain rounded-2xl border border-slate-200 p-1.5 shadow-lg',
              align === 'right' ? 'right-0' : 'left-0',
              className,
            )}
          >
            {children(close)}
          </div>
        </>
      )}
    </div>
  );
}

type ItemProps = {
  onClick?: () => void;
  active?: boolean;
  className?: string;
  children: ReactNode;
};

export function DropdownItem({ onClick, active, className, children }: ItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm transition-colors',
        active ? 'bg-brand-50 text-slate-900' : 'text-slate-600 hover:bg-slate-100',
        className,
      )}
    >
      {children}
    </button>
  );
}
