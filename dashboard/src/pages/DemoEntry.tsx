import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { userMessage } from '@/lib/api';

// Connexion au compte démo puis redirection.
export default function DemoEntry() {
  const { loginAsDemo } = useAuth();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loginAsDemo()
      .then(() => !cancelled && navigate('/dashboard', { replace: true }))
      .catch((e) => !cancelled && setError(userMessage(e)));
    return () => {
      cancelled = true;
    };
  }, [loginAsDemo, navigate, attempt]);

  if (error) {
    return (
      <div className="grid min-h-dvh place-items-center bg-slate-50 px-6 text-center">
        <div>
          <p className="text-lg font-semibold text-slate-800">Démo indisponible</p>
          <p className="mt-1 text-sm text-slate-500">
            {error}
          </p>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
            className="mt-4 mr-4 inline-block text-sm font-medium text-brand-600 hover:text-brand-700"
          >
            Réessayer
          </button>
          <Link
            to="/"
            className="mt-4 inline-block text-sm font-medium text-brand-600 hover:text-brand-700"
          >
            ← Retour à l'accueil
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="grid min-h-dvh place-items-center bg-slate-50 text-slate-400">
      <div className="flex items-center gap-2 text-sm">
        <Loader2 className="size-4 animate-spin" /> Ouverture de la démo…
      </div>
    </div>
  );
}
