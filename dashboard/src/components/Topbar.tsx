import { useCallback, useEffect } from 'react';
import { toast } from '@/lib/toast';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Building2,
  Check,
  ChevronDown,
  Lock,
  Plus,
  UserRound,
  CircleHelp,
  LogOut,
  Menu,
} from '@/lib/icons';
import { ReplyNotifications } from './ReplyNotifications';
import { Button } from '@/components/ui/Button';
import { Dropdown, DropdownItem } from '@/components/ui/Dropdown';
import { useAuth } from '@/hooks/useAuth';

function initials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
}

type Props = { menuOpen?: boolean; onMenuToggle: () => void; onStartTour: () => void };

export function Topbar({ menuOpen, onMenuToggle, onStartTour }: Props) {
  const { user, memberships, activeMembership, switchCompany, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const pathname = location.pathname.replace(/\/$/, '');
  const params = new URLSearchParams(location.search);
  const target = params.get('company');
  const reply = pathname === '/dashboard' ? params.get('reply') : null;
  const handled = useCallback(() => navigate('/dashboard', { replace: true }), [navigate]);
  useEffect(() => {
    if (!reply || !activeMembership) return;
    if (!target || !memberships.some((m) => m.company.id === target && m.role !== 'viewer')) {
      toast.error('Cette conversation est indisponible.');
      handled();
    } else if (activeMembership.company.id !== target) switchCompany(target);
  }, [reply, target, activeMembership, memberships, switchCompany, handled]);
  const showCreate = !['/dashboard', '/dashboard/quotes'].includes(pathname);
  // Multi-entreprises réservé à l'offre Pro (sur une entreprise dont l'user est propriétaire).
  const canAddCompany = memberships.some((m) => m.role === 'owner' && m.company.plan === 'pro');

  return (
    <header className="bg-surface flex h-14 shrink-0 items-center gap-2 border-b border-slate-200 px-3 select-none sm:h-16 sm:gap-3 sm:px-6 xl:px-8">
      {/* Hamburger — visible uniquement sur mobile */}
      <button
        type="button"
        id="workspace-menu"
        aria-expanded={menuOpen}
        aria-controls="workspace-nav"
        className="grid size-10 shrink-0 place-items-center rounded-lg text-slate-500 hover:bg-slate-100 lg:hidden"
        onClick={onMenuToggle}
        aria-label="Ouvrir le menu"
      >
        <Menu className="size-5" />
      </button>

      {/* Sélecteur d'entreprise */}
      <Dropdown
        align="left"
        className="w-[min(19rem,calc(100vw-4.5rem))]"
        trigger={
          <span
            data-tour="company-switcher"
            className="flex min-w-0 items-center gap-2.5 rounded-xl py-1 pr-1 text-sm font-semibold text-slate-800 hover:bg-slate-50 sm:pr-2"
          >
            <span className="text-brand-600 hidden size-8 place-items-center rounded-lg border border-slate-200 bg-slate-50 sm:grid">
              <Building2 className="size-4" />
            </span>
            <span className="max-w-[26vw] truncate sm:max-w-[29vw]">
              {activeMembership?.company.name}
            </span>
            <ChevronDown className="size-4 shrink-0 text-slate-400" />
          </span>
        }
      >
        {(close) => (
          <>
            <p className="px-3 pt-1.5 pb-1 text-xs font-medium text-slate-400">Entreprises</p>
            {memberships.map((m) => (
              <DropdownItem
                key={m.company.id}
                active={m.company.id === activeMembership?.company.id}
                onClick={() => {
                  switchCompany(m.company.id);
                  close();
                }}
              >
                <Building2 className="size-4" />
                <span className="min-w-0 flex-1 break-words">{m.company.name}</span>
                {m.company.id === activeMembership?.company.id && <Check className="size-4" />}
              </DropdownItem>
            ))}
            <div className="my-1 h-px bg-slate-100" />
            <DropdownItem
              className="text-brand-600 hover:bg-brand-50"
              onClick={() => {
                close();
                navigate(canAddCompany ? '/dashboard/companies/new' : '/dashboard/subscription');
              }}
            >
              {canAddCompany ? <Plus className="size-4" /> : <Lock className="size-4" />}
              <span className="flex-1">Ajouter une entreprise</span>
              {!canAddCompany && (
                <span className="text-xs font-normal text-slate-400">Offre Pro</span>
              )}
            </DropdownItem>
          </>
        )}
      </Dropdown>

      {/* Espace flexible */}
      <div className="flex-1" />

      {/* Actions droite */}
      <div className="flex shrink-0 items-center gap-1.5 sm:gap-3">
        {user && activeMembership && (
          <ReplyNotifications
            key={`${user.id}:${activeMembership.company.id}:${activeMembership.role}`}
            companyId={activeMembership.company.id}
            replyId={target === activeMembership.company.id && reply ? reply : undefined}
            onHandled={handled}
            canWrite={activeMembership.role !== 'viewer'}
          />
        )}
        {/* Bouton texte sur sm+, icône seule sur xs */}
        <button
          type="button"
          data-tour="help"
          onClick={onStartTour}
          className="flex h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          aria-label="Visite guidée"
          title="Visite guidée"
        >
          <CircleHelp className="size-[18px]" />
          <span className="hidden lg:inline">Visite guidée</span>
        </button>
        {showCreate && (
          <Button
            data-tour="new-quote"
            size="sm"
            className="h-9 max-sm:w-9 max-sm:p-0"
            onClick={() => navigate('/dashboard/quotes?new=1')}
            aria-label="Nouveau devis"
          >
            <Plus className="size-4" />
            <span className="max-sm:sr-only">Nouveau devis</span>
          </Button>
        )}

        {/* Menu utilisateur */}
        <Dropdown
          className="w-[min(16rem,calc(100vw-2rem))]"
          trigger={
            <span className="flex items-center gap-1.5 rounded-lg p-1 hover:bg-slate-100">
              <span className="border-brand-100 bg-brand-50 text-brand-700 grid size-9 place-items-center rounded-full border text-xs font-semibold">
                {initials(user?.name ?? '?')}
              </span>
              <ChevronDown className="hidden size-4 text-slate-500 sm:block" />
            </span>
          }
        >
          {(close) => (
            <>
              <div className="max-w-64 px-3 py-2 break-words">
                <p className="text-sm font-medium text-slate-900">{user?.name}</p>
                <p className="text-xs text-slate-500">{user?.email}</p>
              </div>
              <div className="my-1 h-px bg-slate-100" />
              <DropdownItem
                onClick={() => {
                  close();
                  navigate('/dashboard/settings');
                }}
              >
                <UserRound className="size-4" />
                Mon compte
              </DropdownItem>
              <DropdownItem
                className="text-danger hover:bg-danger-wash"
                onClick={() =>
                  void logout().then((closed) => {
                    if (closed) navigate('/login');
                  })
                }
              >
                <LogOut className="size-4" />
                Se déconnecter
              </DropdownItem>
            </>
          )}
        </Dropdown>
      </div>
    </header>
  );
}
