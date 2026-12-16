import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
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
      <div className="grid min-h-dvh place-items-center bg-canvas px-6 text-center">
        <div role="alert" className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-card">
          <p className="text-lg font-semibold text-slate-800">Démo indisponible</p>
          <p className="mt-1 text-sm text-slate-500">
            {error}
          </p>
          <Button
            type="button"
            onClick={() => {
              setError(null);
              setAttempt((n) => n + 1);
            }}
            className="mt-5 w-full"
          >
            Réessayer
          </Button>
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
    <div className="grid min-h-dvh place-items-center bg-canvas text-slate-600">
      <div role="status" className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 text-sm shadow-card">
        <Loader2 className="size-5 animate-spin text-brand-600" /> Ouverture de la démo…
      </div>
    </div>
  );
}
