import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Wrench } from '@/lib/icons';
import { useAuth } from '@/hooks/useAuth';

// Connexion au compte de développement, en dev uniquement.
export function DevBypassButton() {
  const { loginAsDev } = useAuth();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  if (!import.meta.env.DEV) return null;

  const enter = async () => {
    setLoading(true);
    setError(false);
    try {
      await loginAsDev();
      navigate('/dashboard');
    } catch {
      setError(true);
      setLoading(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={enter}
        disabled={loading}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-2.5 text-sm font-medium text-slate-500 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-slate-900 disabled:opacity-60"
      >
        {loading ? <Loader2 className="size-4 animate-spin" /> : <Wrench className="size-4" />}
        Accès dev (Atelier Dupont)
      </button>
      {error && (
        <p className="mt-2 text-center text-xs text-danger">
          API injoignable — démarre le backend et vérifie VITE_API_URL.
        </p>
      )}
    </>
  );
}
