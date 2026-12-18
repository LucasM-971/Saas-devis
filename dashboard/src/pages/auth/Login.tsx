import { useState } from 'react';
import { LoginCodeForm } from '@/components/LoginCodeForm';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router-dom';
import { AuthCard } from '@/components/AuthCard';
import { DevBypassButton } from '@/components/DevBypassButton';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from './PasswordInput';
import { useAuth } from '@/hooks/useAuth';
import { loginSchema, type LoginValues } from '@/lib/validation/auth';
import { userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

export default function Login() {
  const { login } = useAuth();
  const [challenge, setChallenge] = useState<string | null>(null);
  const navigate = useNavigate();
  const setApiError = (msg: string) => { toast.error(msg); };
  const {
    register,
    handleSubmit,
    resetField,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async ({ email, password }) => {
    try {
      const next = await login(email, password);
      if (next) {
        resetField('password');
        setChallenge(next);
      } else {
        navigate('/dashboard');
      }
    } catch (e) {
      setApiError(userMessage(e));
    }
  });

  if (challenge) return <LoginCodeForm challenge={challenge} onBack={() => setChallenge(null)} />;

  return (
    <AuthCard
      title="Connexion"
      subtitle="Accédez à votre espace Quottra"
      footer={
        <>
          Pas encore de compte ?{' '}
          <Link to="/register" className="font-medium text-slate-900 hover:text-slate-900">
            Créer un compte
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Email" htmlFor="email" required error={errors.email?.message}>
          <Input
            id="email"
            type="email"
            autoComplete="email"
            placeholder="vous@entreprise.fr"
            invalid={!!errors.email}
            {...register('email')}
          />
        </Field>

        <Field label="Mot de passe" htmlFor="password" required error={errors.password?.message}>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            placeholder="••••••••"
            invalid={!!errors.password}
            {...register('password')}
          />
        </Field>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <Checkbox id="stayLogged" label="Rester connecté" {...register('stayLogged')} />
          <Link
            to="/forgot-password"
            className="text-sm leading-5 font-medium text-slate-900 hover:text-slate-900"
          >
            Mot de passe oublié ?
          </Link>
        </div>

        <Button type="submit" size="lg" loading={isSubmitting} className="mt-2 w-full">
          Se connecter
        </Button>
      </form>

      <DevBypassButton />
    </AuthCard>
  );
}
