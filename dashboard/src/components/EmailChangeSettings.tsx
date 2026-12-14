import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/Button';
import { Card, CardHeader } from '@/components/ui/Card';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

// Changement d'adresse : un code envoyé à la nouvelle adresse doit être saisi avant l'enregistrement.
export function EmailChangeSettings() {
  const { user, isDemo, refreshSession } = useAuth();
  const [step, setStep] = useState<'idle' | 'request' | 'code'>('idle');
  const [newEmail, setNewEmail] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user || isDemo) return null;

  function reset() {
    setStep('idle');
    setNewEmail('');
    setPassword('');
    setChallenge('');
    setCode('');
    setError('');
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function sendCode() {
    void run(async () => {
      const result = await api.post<{ challenge_token: string }>('/api/v1/auth/email/change', {
        new_email: newEmail.trim(),
        password,
      });
      setChallenge(result.challenge_token);
      setCode('');
      setStep('code');
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 'request') {
      sendCode();
      return;
    }
    void run(async () => {
      await api.post('/api/v1/auth/email/confirm', { challenge_token: challenge, code });
      reset();
      toast.success('Adresse e-mail modifiée');
      await refreshSession();
    });
  }

  return (
    <Card>
      <CardHeader title="Adresse e-mail" subtitle={`Adresse de connexion actuelle : ${user.email}`} />
      {step === 'idle' ? (
        <div className="flex flex-col items-start gap-3">
          <Button type="button" variant="secondary" onClick={() => setStep('request')}>Changer d’adresse</Button>
        </div>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={submit}>
          {step === 'request' ? (
            <>
              <Field label="Nouvelle adresse e-mail" htmlFor="settings-new-email" required>
                <Input id="settings-new-email" autoFocus type="email" autoComplete="email" required
                  maxLength={255} value={newEmail} onChange={(event) => setNewEmail(event.target.value)} />
              </Field>
              <Field label="Mot de passe actuel" htmlFor="settings-email-password" required error={error}>
                <Input id="settings-email-password" type="password" autoComplete="current-password" required
                  value={password} onChange={(event) => setPassword(event.target.value)} invalid={!!error} />
              </Field>
            </>
          ) : (
            <Field label="Code de vérification" htmlFor="settings-email-code" required error={error}
              hint={`Saisissez le code à 6 chiffres envoyé à ${newEmail.trim()}.`}>
              <Input id="settings-email-code" autoFocus autoComplete="one-time-code" inputMode="numeric"
                pattern="[0-9]{6}" maxLength={6} required value={code}
                onChange={(event) => setCode(event.target.value)} invalid={!!error} />
            </Field>
          )}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>
              {step === 'request' ? 'Recevoir un code' : 'Confirmer la nouvelle adresse'}
            </Button>
            {step === 'code' && (
              <Button type="button" variant="secondary" disabled={busy} onClick={sendCode}>Renvoyer le code</Button>
            )}
            <Button type="button" variant="ghost" disabled={busy} onClick={reset}>Annuler</Button>
          </div>
        </form>
      )}
    </Card>
  );
}
