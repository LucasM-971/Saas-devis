import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { GuidedTour } from '@/components/GuidedTour';
import { PageTransition } from '@/components/PageTransition';
import { Sidebar } from '@/components/Sidebar';
import { Topbar } from '@/components/Topbar';
import { TrialBanner } from '@/components/TrialBanner';
import { VerifyEmailBanner } from '@/components/VerifyEmailBanner';
import { useAuth } from '@/hooks/useAuth';

export default function DashboardLayout() {
  const { activeCompanyId, user } = useAuth();
  const { pathname, search } = useLocation();
  const [tourOpen, setTourOpen] = useState(false);
  const tourKey = `tour-seen:${user?.id ?? 'anon'}`;

  // Proposer la visite une fois, sans interrompre une action ouverte par lien direct.
  useEffect(() => {
    if (pathname !== '/dashboard' || search || !user) return;
    try {
      if (localStorage.getItem(tourKey)) return;
    } catch {
      return;
    }
    const timer = window.requestAnimationFrame(() => {
      if (!document.querySelector('[aria-modal="true"], dialog[open]')) setTourOpen(true);
    });
    return () => window.cancelAnimationFrame(timer);
  }, [pathname, search, user, tourKey]);

  const startTour = () => setTourOpen(true);
  const closeTour = () => {
    setTourOpen(false);
    try {
      localStorage.setItem(tourKey, '1');
    } catch {
      /* stockage indisponible */
    }
  };
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('sidebar-collapsed') === '1';
    } catch {
      return false;
    }
  });
  const noScroll = pathname.startsWith('/dashboard/quote-template');

  // Menu mobile ouvert : Échap le ferme, passage en ≥lg aussi.
  useEffect(() => {
    if (!sidebarOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setSidebarOpen(false);
      requestAnimationFrame(() => document.getElementById('workspace-menu')?.focus());
    };
    const mq = window.matchMedia('(min-width: 1024px)');
    const onMq = () => mq.matches && setSidebarOpen(false);
    window.addEventListener('keydown', onKey);
    mq.addEventListener('change', onMq);
    return () => {
      window.removeEventListener('keydown', onKey);
      mq.removeEventListener('change', onMq);
    };
  }, [sidebarOpen]);

  const toggleCollapsed = () =>
    setCollapsed((v) => {
      try {
        localStorage.setItem('sidebar-collapsed', v ? '0' : '1');
      } catch {
        /* stockage indisponible */
      }
      return !v;
    });

  return (
    <div className="workspace flex h-full max-h-dvh flex-col overflow-hidden">
      <div className="flex min-w-0 flex-1 overflow-hidden">
        {/* Overlay mobile derrière la sidebar */}
        <div
          className="fixed inset-0 z-30 bg-slate-950/40 backdrop-blur-xs transition-opacity duration-200 [&[inert]]:pointer-events-none [&[inert]]:opacity-0 motion-reduce:transition-none lg:hidden"
          inert={!sidebarOpen}
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />

        <Sidebar
          open={sidebarOpen}
          collapsed={collapsed}
          onClose={() => setSidebarOpen(false)}
          onToggleCollapsed={toggleCollapsed}
        />

        <div inert={sidebarOpen} className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <Topbar
            menuOpen={sidebarOpen}
            onMenuToggle={() => setSidebarOpen((v) => !v)}
            onStartTour={startTour}
          />
          <VerifyEmailBanner />
          {/* key = entreprise active : l'essai est propre à chaque entreprise */}
          <TrialBanner key={activeCompanyId ?? 'none'} />
          <main
            data-tour="main"
            key={pathname}
            className={`min-h-0 flex-1 overscroll-contain ${noScroll ? 'overflow-y-auto lg:overflow-hidden' : 'overflow-y-auto'} px-4 py-4 sm:px-6 sm:py-5 xl:px-8`}
          >
            <div className={`mx-auto max-w-[90rem] ${pathname === '/dashboard/assistant' ? 'h-full [&>.page-transition]:h-full' : ''}`}>
              {/* key = entreprise active : changer d'entreprise remonte la page et recharge ses données */}
              <PageTransition key={activeCompanyId ?? 'none'}>
                <Outlet />
              </PageTransition>
            </div>
          </main>
        </div>
      </div>
      <GuidedTour open={tourOpen} onClose={closeTour} />
    </div>
  );
}
