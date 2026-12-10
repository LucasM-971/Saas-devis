import { Link, Outlet } from 'react-router-dom';
import { Logo } from '@/components/Logo';
import { PageTransition } from '@/components/PageTransition';

// Cadre des pages d'authentification : header logo, fond calme, carte centrée.
export default function AuthLayout() {
  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-brand-50/70 to-canvas">
      <header className="flex items-center justify-between px-6 py-5">
        <Link to="/" aria-label="Retour à l'accueil">
          <Logo />
        </Link>
        <Link
          to="/"
          className="inline-flex items-center gap-1 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
        >
          <span aria-hidden="true">←</span> Retour à l'accueil
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-8">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </main>

      <footer className="px-6 py-5 text-center text-xs text-slate-400">
        © {new Date().getFullYear()} Quottra — Devis automatisés pour les pros.
      </footer>
    </div>
  );
}
