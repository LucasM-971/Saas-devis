import { useEffect, useState, type FocusEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { NavLink } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { ADMIN_NAV_ITEM, NAV_ITEMS } from '@/lib/nav';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/cn';

type Props = { open: boolean; collapsed: boolean; onClose: () => void; onToggleCollapsed: () => void };

type Tip = { label: string; top: number; left: number };

export function Sidebar({ open, collapsed, onClose, onToggleCollapsed }: Props) {
  const [tip, setTip] = useState<Tip | null>(null);
  const { user } = useAuth();
  const items = user?.isSuperadmin ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS;

  // Le <nav> défile (overflow), ce qui couperait une infobulle en position absolue :
  // on la rend donc dans un portail, en position fixe, calée sur l'icône survolée.
  const showTip = (label: string) => (e: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) => {
    if (!collapsed || !window.matchMedia('(min-width: 1024px)').matches) return;
    const r = e.currentTarget.getBoundingClientRect();
    setTip({ label, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const hideTip = () => setTip(null);

  useEffect(() => {
    if (!collapsed) setTip(null);
  }, [collapsed]);

  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-40 flex w-[min(16rem,85vw)] shrink-0 lg:w-60 flex-col border-r border-slate-200 bg-surface transition-[transform,width] duration-200 select-none',
        collapsed && 'lg:w-16',
        'lg:relative lg:z-20 lg:translate-x-0',
        open ? 'translate-x-0' : '-translate-x-full',
      )}
    >
      <div className={cn('flex h-14 shrink-0 items-center sm:h-16 justify-between px-5', collapsed && 'lg:justify-center lg:px-0')}>
        <NavLink to="/" onClick={onClose}>
          <Logo className="lg:hidden" />
          <Logo showText={!collapsed} className="hidden lg:inline-flex" />
        </NavLink>
        <button
          type="button"
          className="grid size-8 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
          onClick={onClose}
          aria-label="Fermer le menu"
        >
          <X className="size-4" />
        </button>
      </div>

      <nav data-tour="nav" onScroll={hideTip} className="flex flex-1 flex-col gap-[14px] overflow-y-auto overflow-x-hidden px-3 py-4">
        {items.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            data-tour={`nav-${to}`}
            onClick={() => {
              hideTip();
              onClose();
            }}
            onMouseEnter={showTip(label)}
            onMouseLeave={hideTip}
            onFocus={showTip(label)}
            onBlur={hideTip}
            aria-label={collapsed ? label : undefined}
            className={({ isActive }) =>
              cn(
                collapsed && 'lg:justify-center lg:px-0',
                'group relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                'before:absolute before:inset-y-1.5 before:-left-1 before:w-[3px] before:rounded-full before:bg-brand-600 before:transition-opacity',
                isActive
                  ? 'bg-slate-100 text-slate-900 before:opacity-100'
                  : 'text-slate-600 before:opacity-0 hover:bg-slate-100 hover:text-slate-900',
              )
            }
          >
            <Icon className="size-[18px] shrink-0" />
            <span className={cn('truncate', collapsed && 'lg:hidden')}>{label}</span>
          </NavLink>
        ))}
      </nav>

      <div className={cn('flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs text-slate-400', collapsed && 'lg:justify-center lg:px-0')}>
        <span className={cn(collapsed && 'lg:hidden')}>Quottra · v0.1</span>
        <button
          type="button"
          onClick={onToggleCollapsed}
          className="hidden size-8 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:grid"
          aria-label={collapsed ? 'Déplier le menu' : 'Replier le menu'}
          title={collapsed ? 'Déplier le menu' : 'Replier le menu'}
        >
          {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
        </button>
      </div>

      {tip &&
        createPortal(
          <span
            role="tooltip"
            style={{ top: tip.top, left: tip.left }}
            className="pointer-events-none fixed z-[60] -translate-y-1/2 whitespace-nowrap rounded-md bg-slate-900 px-2 py-1 text-xs font-medium text-white shadow-lg"
          >
            {tip.label}
          </span>,
          document.body,
        )}
    </aside>
  );
}
