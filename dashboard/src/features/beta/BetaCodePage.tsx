import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AuthCard } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { api, ApiError, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import type { BetaStatus } from './api';

// Après l'inscription : code bêta → offre Pro gratuite 7 jours, sans carte bancaire.
export default function BetaCodePage() {
  const { isAuthenticated, initializing, refreshSession } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (initializing) return <p role="status" className="p-6 text-sm text-slate-600">Vérification de la session…</p>;
  if (!isAuthenticated) return <Navigate to="/login" replace />;

  const next = async () => {
    await refreshSession(); // l'offre affichée dans l'appli change
    navigate('/onboarding', { replace: true });
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!code.trim()) return setError('Saisissez votre code.');
    setBusy(true);
    setError(null);
    try {
      await api.post<BetaStatus>('/api/v1/beta/redeem', { code: code.trim() });
      toast.success('Offre Pro activée pour 7 jours.');
      await next();
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      setError(
        status === 422 ? 'Code invalide.'
          : status === 409 ? 'Un code a déjà été utilisé pour cet espace.'
          : userMessage(err),
      );
    } finally {
      setBusy(false);
    }
  };

  const onSkip = async () => {
    setBusy(true);
    try {
      await api.post<BetaStatus>('/api/v1/beta/skip');
      await next();
    } catch (err) {
      toast.error(userMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-10">
      <AuthCard
        title="Vous avez un code bêta ?"
        subtitle="Saisissez-le pour profiter de l'offre Pro gratuitement pendant 7 jours, sans carte bancaire."
        footer={
          <button type="button" onClick={onSkip} disabled={busy} className="font-medium text-slate-900 hover:underline">
            Je n'ai pas de code, continuer
          </button>
        }
      >
        <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
          <Field label="Code bêta" htmlFor="beta-code" error={error ?? undefined}>
            <Input
              id="beta-code"
              autoFocus
              autoComplete="off"
              autoCapitalize="characters"
              value={code}
              invalid={!!error}
              onChange={(e) => setCode(e.target.value)}
            />
          </Field>
          <Button type="submit" loading={busy} className="w-full">
            Activer l'offre Pro
          </Button>
          <p className="text-xs leading-relaxed text-slate-500">
            À la fin des 7 jours, vous revenez à votre offre précédente et nous vous demanderons votre avis.
          </p>
        </form>
      </AuthCard>
    </div>
  );
}
