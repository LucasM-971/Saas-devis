import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

export function TwoFactorSettings() {
  const { user, isDemo, refreshSession } = useAuth();
  const [enabled, setEnabled] = useState<boolean>();
  const [step, setStep] = useState<'idle' | 'enable' | 'disable'>('idle');
  const [challenge, setChallenge] = useState('');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const active = enabled ?? user?.twoFactorEnabled;

  const needsProfile = !!user && !isDemo && active === undefined;
  useEffect(() => {
    if (needsProfile) void refreshSession().catch((e) => {
      const message = userMessage(e);
      setError(message);
      toast.error(message);
    });
  }, [needsProfile, refreshSession]);

  if (!user || isDemo) return null;

  function reset() {
    setStep('idle');
    setChallenge('');
    setValue('');
    setError('');
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      const message = userMessage(e);
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  function sendCode() {
    void run(async () => {
      const result = await api.post<{ challenge_token: string }>('/api/v1/auth/2fa/setup');
      setChallenge(result.challenge_token);
      setValue('');
      setStep('enable');
    });
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run(async () => {
      const activating = step === 'enable';
      if (activating) {
        await api.post('/api/v1/auth/2fa/enable', { challenge_token: challenge, code: value });
      } else {
        await api.post('/api/v1/auth/2fa/disable', { password: value });
      }
      setEnabled(activating);
      reset();
      toast.success(activating ? 'Authentification à deux facteurs activée' : 'Authentification à deux facteurs désactivée');
      await refreshSession();
    });
  }

  return (
    <Card>
      <CardHeader title="Authentification à deux facteurs"
        subtitle={active ? 'Activée. Un code par e-mail confirme chaque connexion.' : 'Ajoutez un code envoyé par e-mail à chaque connexion.'} />
      {step === 'idle' ? (
        <div className="flex flex-col items-start gap-3">
          {active === undefined ? (
            error ? (
              <Button type="button" variant="secondary" onClick={() => void run(refreshSession)}>Réessayer</Button>
            ) : (
              <p role="status" className="text-sm text-slate-600">Chargement des réglages de sécurité…</p>
            )
          ) : !active && user.emailVerified === false ? (
            <p className="text-sm text-slate-600">Confirmez votre adresse e-mail avant d’activer cette protection.</p>
          ) : active ? (
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setStep('disable')}>Désactiver</Button>
          ) : (
            <Button type="button" loading={busy} onClick={sendCode}>Activer</Button>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={confirm}>
          {step === 'enable' ? (
            <Field label="Code de vérification" htmlFor="settings-2fa-code" required error={error}
              hint={`Saisissez le code à 6 chiffres envoyé à ${user.email}.`}>
              <Input id="settings-2fa-code" autoFocus autoComplete="one-time-code" inputMode="numeric"
                pattern="[0-9]{6}" maxLength={6} required value={value}
                onChange={(event) => setValue(event.target.value)} invalid={!!error} />
            </Field>
          ) : (
            <Field label="Mot de passe actuel" htmlFor="settings-2fa-password" required error={error}>
              <Input id="settings-2fa-password" autoFocus type="password" autoComplete="current-password"
                required value={value} onChange={(event) => setValue(event.target.value)} invalid={!!error} />
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              {step === 'enable' ? 'Confirmer l’activation' : 'Confirmer la désactivation'}
            </Button>
            {step === 'enable' && (
              <Button type="button" variant="secondary" disabled={busy} onClick={sendCode}>Renvoyer le code</Button>
            )}
            <Button type="button" variant="ghost" disabled={busy} onClick={reset}>Annuler</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
