import { Component, type ReactNode } from 'react';
import { CLIENT_ERROR_CODE, errorMessage } from '@/lib/api';

// Filet de sécurité : une exception de rendu affiche un écran neutre avec un
// code, au lieu d'une page blanche et d'une trace dans la console.
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="grid min-h-screen place-items-center bg-slate-50 px-4 text-center">
        <div className="flex flex-col items-center gap-4">
          <p className="text-sm text-slate-600">{errorMessage(CLIENT_ERROR_CODE)}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="bg-brand-600 hover:bg-brand-700 rounded-lg px-4 py-2 text-sm font-medium text-white"
          >
            Recharger la page
          </button>
        </div>
      </div>
    );
  }
}
