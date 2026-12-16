import { useEffect, useRef, useState, type FocusEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';
import { NavLink } from 'react-router-dom';
import { PanelLeftClose, PanelLeftOpen, X } from 'lucide-react';
import { Logo } from '@/components/Logo';
import { ADMIN_NAV_ITEM, NAV_ITEMS } from '@/lib/nav';
import { useAuth } from '@/hooks/useAuth';
import { cn } from '@/lib/cn';

type Props = {
  open: boolean;
  collapsed: boolean;
  onClose: () => void;
  onToggleCollapsed: () => void;
};

type Tip = { label: string; top: number; left: number };

export function Sidebar({ open, collapsed, onClose, onToggleCollapsed }: Props) {
  const [tip, setTip] = useState<Tip | null>(null);
  const { user } = useAuth();
  const items = user?.isSuperadmin ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS;

  const closeButton = useRef<HTMLButtonElement>(null);
  const groups = [
    {
      title: 'Activité',
      paths: ['/dashboard', '/dashboard/leads', '/dashboard/quotes', '/dashboard/invoices'],
    },
    {
      title: 'Outils',
      paths: [
        '/dashboard/catalogue',
        '/dashboard/quote-template',
        '/dashboard/zone',
        '/dashboard/chat',
      ],
    },
    {
      title: 'Organisation',
      paths: [
        '/dashboard/entreprise',
        '/dashboard/members',
        '/dashboard/audit',
        '/dashboard/subscription',
      ],
    },
  ];
  const grouped = groups.map(({ title, paths }) => ({
    title,
    links: paths.flatMap((path) => items.filter((item) => item.to === path)),
  }));
  grouped.push({
    title: 'Compte',
    links: items.filter((item) => !groups.some((group) => group.paths.includes(item.to))),
  });

  useEffect(() => {
    if (open) closeButton.current?.focus();
  }, [open]);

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
      id="workspace-nav"
      className={cn(
        'bg-surface fixed inset-y-0 left-0 z-40 flex w-[min(18rem,88vw)] shrink-0 flex-col border-r border-slate-200 transition-[transform,width] duration-200 select-none lg:w-60',
        collapsed && 'lg:w-[4.5rem]',
        'lg:visible lg:relative lg:z-20 lg:translate-x-0',
        open ? 'translate-x-0 shadow-xl' : 'invisible -translate-x-full',
      )}
    >
      <div
        className={cn(
          'flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 sm:h-16',
          collapsed && 'lg:justify-center lg:px-0',
        )}
      >
        <NavLink
          aria-label="Quottra"
          className="flex [&_span.text-slate-900]:text-lg [&_span.text-slate-900]:font-semibold [&_span.text-slate-900]:tracking-tight"
          to="/"
          onClick={onClose}
        >
          <Logo className="lg:hidden" />
          <Logo showText={!collapsed} className="hidden lg:inline-flex" />
        </NavLink>
        <button
          type="button"
          ref={closeButton}
          className="grid size-10 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
          onClick={onClose}
          aria-label="Fermer le menu"
        >
          <X className="size-4" />
        </button>
      </div>

      <nav
        aria-label="Navigation principale"
        data-tour="nav"
        onScroll={hideTip}
        className="flex flex-1 [scrollbar-width:thin] flex-col gap-5 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-5"
      >
        {grouped.map(({ title, links }, index) => (
          <section key={title} aria-label={title} className="flex flex-col gap-1">
            {collapsed && index > 0 && (
              <div className="mx-2 mb-3 hidden border-t border-slate-200 lg:block" />
            )}
            <h2
              className={cn(
                'mb-1.5 px-3 text-[10px] font-semibold tracking-[0.12em] text-slate-500 uppercase',
                collapsed && 'lg:hidden',
              )}
            >
              {title}
            </h2>
            {links.map(({ to, label, icon: Icon, end }) => (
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
                    'group relative flex h-11 items-center gap-2.5 rounded-xl px-3 text-sm font-medium transition-colors lg:h-9',

                    isActive
                      ? 'bg-brand-50 text-brand-800 before:absolute before:inset-y-2 before:left-0 before:w-[3px] before:rounded-full before:bg-brand-600'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-950',
                  )
                }
              >
                <Icon aria-hidden="true" strokeWidth={1.8} className="size-[18px] shrink-0" />
                <span className={cn('truncate', collapsed && 'lg:hidden')}>{label}</span>
              </NavLink>
            ))}
          </section>
        ))}
      </nav>

      <div className="hidden border-t border-slate-200 p-3 lg:block">
        <button
          type="button"
          onClick={() => {
            hideTip();
            onToggleCollapsed();
          }}
          className={cn(
            'flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100',
            collapsed && 'justify-center px-0',
          )}
          aria-label={collapsed ? 'Déplier le menu' : 'Replier le menu'}
          title={collapsed ? 'Déplier le menu' : 'Replier le menu'}
        >
          {collapsed ? (
            <PanelLeftOpen className="size-[18px]" />
          ) : (
            <>
              <PanelLeftClose className="size-[18px]" /> Replier le menu
            </>
          )}
        </button>
      </div>

      {tip &&
        createPortal(
          <span
            role="tooltip"
            style={{ top: tip.top, left: tip.left }}
            className="pointer-events-none fixed z-[60] -translate-y-1/2 rounded-md bg-slate-900 px-2 py-1 text-xs font-medium whitespace-nowrap text-white shadow-lg"
          >
            {tip.label}
          </span>,
          document.body,
        )}
    </aside>
  );
}
