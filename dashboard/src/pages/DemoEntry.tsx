import { Link } from 'react-router-dom';

// Démo publique suspendue : le compte démo n'existe pas en prod.
// Pour la réactiver, rétablir l'appel à loginAsDemo() (voir l'historique git).
export default function DemoEntry() {
  return (
    <div className="bg-canvas grid min-h-dvh place-items-center px-6 text-center">
      <div
        role="status"
        className="shadow-card w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6"
      >
        <p className="text-lg font-semibold text-slate-800">Démo suspendue</p>
        <p className="mt-1 text-sm text-slate-500">
          La démo en ligne n’est pas disponible pour le moment. Créez un compte pour essayer
          Quottra.
        </p>
        <Link
          to="/register"
          className="mt-5 inline-flex h-11 w-full items-center justify-center rounded-xl bg-slate-900 text-sm font-medium text-white hover:bg-slate-800"
        >
          Créer mon compte
        </Link>
        <Link
          to="/"
          className="mt-4 inline-block text-sm font-medium text-slate-900 hover:text-slate-900"
        >
          ← Retour à l'accueil
        </Link>
      </div>
    </div>
  );
}
