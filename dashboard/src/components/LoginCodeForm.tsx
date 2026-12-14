import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { AuthCard } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/hooks/useAuth';
import { userMessage } from '@/lib/api';

export function LoginCodeForm({ challenge, onBack }: { challenge: string; onBack: () => void }) {
  const { verifyLoginCode } = useAuth();
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await verifyLoginCode(challenge, code);
      navigate('/dashboard');
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthCard title="Vérification en deux étapes" subtitle="Saisissez le code à 6 chiffres reçu par e-mail.">
      <form className="flex flex-col gap-4" onSubmit={submit}>
        <Field label="Code de vérification" htmlFor="login-code" error={error} required>
          <Input id="login-code" autoFocus autoComplete="one-time-code" inputMode="numeric"
            pattern="[0-9]{6}" maxLength={6} required value={code}
            onChange={(event) => setCode(event.target.value)} invalid={!!error} />
        </Field>
        <Button type="submit" loading={busy}>Vérifier et se connecter</Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onBack}>
          Revenir à la connexion
        </Button>
      </form>
    </AuthCard>
  );
}
