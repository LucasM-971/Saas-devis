import { Component, type ReactNode } from 'react';
import { CLIENT_ERROR_CODE } from '@/lib/api';
import { Logo } from '@/components/Logo';
import { buttonClasses } from '@/components/ui/button-variants';

// Filet de sécurité : une exception de rendu affiche un écran clair avec une
// sortie et un code de référence, au lieu d'une page blanche.
// Hors du routeur : liens en <a> simples, pas de <Link>.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <main className="bg-canvas grid min-h-screen place-items-center px-4 py-12">
        <div className="flex w-full max-w-sm flex-col items-center gap-6 text-center">
          <Logo />
          <div className="flex flex-col gap-2" role="alert">
            <h1 className="text-xl font-medium text-slate-900">Cette page n'a pas pu s'afficher</h1>
            <p className="text-sm text-slate-600">
              Vos données ne sont pas perdues. Rechargez la page ou revenez au tableau de bord.
            </p>
          </div>
          <div className="flex w-full flex-col gap-2 sm:flex-row sm:justify-center">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className={buttonClasses('primary', 'md')}
            >
              Recharger la page
            </button>
            <a href="/dashboard" className={buttonClasses('secondary', 'md')}>
              Retour au tableau de bord
            </a>
          </div>
          <p className="text-xs text-slate-500">
            Si le problème persiste, communiquez ce code au support :{' '}
            <span className="font-medium text-slate-700 tabular-nums">{CLIENT_ERROR_CODE}</span>
          </p>
        </div>
      </main>
    );
  }
}
