import { LoginCodeForm } from '@/components/LoginCodeForm';
import type { LoginResponse } from '@/context/auth-context';
import { passwordSchema } from '@/lib/validation/auth';
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { AuthCard } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from './PasswordInput';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { ROLE_META } from '@/lib/roles';
import type { Role } from '@/types';
import { toast } from '@/lib/toast';

type Lookup = {
  email: string;
  companyName: string;
  role: Role;
  inviterName: string | null;
  userExists: boolean;
};

type LoadState =
  | { status: 'loading' }
  | { status: 'ready'; invite: Lookup }
  | { status: 'invalid' };

// Acceptation d'invitation : création de compte ou mot de passe existant.
export default function AcceptInvite() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token') ?? params.get('token') ?? '';
  const navigate = useNavigate();
  const { handleLoginResponse } = useAuth();

  const [state, setState] = useState<LoadState>({ status: 'loading' });
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [accepting, setAccepting] = useState(false);
  const setError = (msg: string) => { toast.error(msg); };

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api
      .post<Lookup>('/api/v1/invitations/lookup', { token })
      .then((invite) => !cancelled && setState({ status: 'ready', invite }))
      .catch(() => !cancelled && setState({ status: 'invalid' }));
    return () => {
      cancelled = true;
    };
  }, [token]);

  const accept = async () => {
    if (state.status !== 'ready') return;
    if (!state.invite.userExists) {
      const check = passwordSchema.safeParse(password);
      if (!check.success) {
        setError(check.error.issues[0].message);
        return;
      }
    }
    setAccepting(true);
    try {
      const response = await api.post<LoginResponse>(
        '/api/v1/invitations/accept',
        {
          token,
          password,
          first_name: firstName.trim() || null,
          last_name: lastName.trim() || null,
        },
      );
      setPassword('');
      const next = await handleLoginResponse(response);
      if (next) setChallenge(next);
      else navigate('/dashboard');
    } catch (e) {
      setError(userMessage(e));
    } finally {
      setAccepting(false);
    }
  };

  if (challenge) {
    return <LoginCodeForm challenge={challenge} onBack={() => navigate('/login')} />;
  }

  if (!token || state.status === 'invalid') {
    return (
      <AuthCard
        title="Invitation invalide"
        subtitle="Ce lien est invalide, expiré ou déjà utilisé. Demandez une nouvelle invitation à votre équipe."
        footer={
          <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
            Aller à la connexion
          </Link>
        }
      >
        <span />
      </AuthCard>
    );
  }

  if (state.status === 'loading') {
    return (
      <AuthCard title="Invitation">
        <div className="flex justify-center py-6 text-slate-400">
          <Loader2 className="size-6 animate-spin" />
        </div>
      </AuthCard>
    );
  }

  const { invite } = state;

  return (
    <AuthCard title="Invitation à rejoindre une équipe">
      <p className="text-center text-sm text-slate-600">
        <span className="font-medium text-slate-900">{invite.inviterName ?? 'Un membre'}</span>{' '}
        vous invite à rejoindre{' '}
        <span className="font-medium text-slate-900">{invite.companyName}</span> en tant que{' '}
        <span className="font-medium text-brand-600">{ROLE_META[invite.role].label}</span>.
      </p>

      <div className="mt-6 flex flex-col gap-4">
        <Field label="Email" htmlFor="invite-email">
          <Input id="invite-email" value={invite.email} disabled />
        </Field>

        {!invite.userExists && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Prénom" htmlFor="invite-first">
              <Input
                id="invite-first"
                autoFocus
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
              />
            </Field>
            <Field label="Nom" htmlFor="invite-last">
              <Input id="invite-last" value={lastName} onChange={(e) => setLastName(e.target.value)} />
            </Field>
          </div>
        )}

        <Field
          label={invite.userExists ? 'Votre mot de passe' : 'Choisissez un mot de passe'}
          htmlFor="invite-password"
          required
          hint={
            invite.userExists
              ? 'Un compte existe déjà avec cet email : confirmez votre mot de passe.'
              : '15 caractères minimum.'
          }
        >
          <PasswordInput
            id="invite-password"
            autoComplete={invite.userExists ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>


        <div className="flex flex-col gap-2">
          {!invite.userExists && (
            <p className="text-xs text-slate-500">
              En acceptant, vous acceptez les{' '}
              <Link to="/cgu" target="_blank" className="underline">CGU</Link>. Votre nom et votre
              e-mail sont traités pour gérer votre accès à l'espace de l'entreprise, voir la{' '}
              <Link to="/confidentialite" target="_blank" className="underline">
                politique de confidentialité
              </Link>
              .
            </p>
          )}
          <Button size="lg" className="w-full" onClick={accept} loading={accepting}>
            Accepter l'invitation
          </Button>
          <Button variant="ghost" className="w-full" onClick={() => navigate('/login')}>
            Refuser
          </Button>
        </div>
      </div>
    </AuthCard>
  );
}
