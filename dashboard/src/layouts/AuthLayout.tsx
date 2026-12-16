import { ArrowLeft } from 'lucide-react';
import { Link, Outlet } from 'react-router-dom';
import { Logo } from '@/components/Logo';
import { PageTransition } from '@/components/PageTransition';

// Cadre des pages d'authentification : header logo, fond calme, carte centrée.
export default function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3 sm:px-8 sm:py-4">
        <Link to="/" aria-label="Retour à l'accueil">
          <Logo />
        </Link>
        <Link
          to="/"
          className="inline-flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
        >
          <ArrowLeft className="size-4" aria-hidden="true" /> Retour à l'accueil
        </Link>
      </header>

      <main className="flex flex-1 items-center justify-center px-4 py-6 sm:py-10 [&>.page-transition]:w-full [&>.page-transition]:max-w-md">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </main>

      <footer className="px-6 py-5 text-center text-xs text-slate-500">
        © {new Date().getFullYear()} Quottra — Devis automatisés pour les pros.
      </footer>
    </div>
  );
}
