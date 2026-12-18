import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { AuthCard } from '@/components/AuthCard';
import { DevBypassButton } from '@/components/DevBypassButton';
import { Button } from '@/components/ui/Button';
import { Checkbox } from '@/components/ui/Checkbox';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from './PasswordInput';
import { PasswordChecklist } from '@/components/PasswordChecklist';
import { useAuth } from '@/hooks/useAuth';
import { registerSchema, type RegisterValues } from '@/lib/validation/auth';
import { ApiError, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

export default function Register() {
  const { register: registerUser } = useAuth();
  const [sentTo, setSentTo] = useState<string | null>(null);
  const setApiError = (msg: string) => { toast.error(msg); };
  const {
    register,
    handleSubmit,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({ resolver: zodResolver(registerSchema) });
  const password = watch('password') ?? '';
  const confirmPassword = watch('confirmPassword') ?? '';

  const onSubmit = handleSubmit(async ({ email, password }) => {
    try {
      await registerUser({ email, password });
      setSentTo(email);
    } catch (e) {
      if (e instanceof ApiError && e.code === 10005) {
        setError('email', { message: 'Un compte existe déjà avec cet e-mail.' }, { shouldFocus: true });
        return;
      }
      setApiError(userMessage(e));
    }
  });

  if (sentTo) {
    return (
      <AuthCard
        title="Vérifiez votre boîte mail"
        subtitle={`Nous avons envoyé un e-mail à ${sentTo}. Cliquez sur le lien qu'il contient pour activer votre compte, puis connectez-vous.`}
        footer={
          <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
            Aller à la connexion
          </Link>
        }
      >
        <p className="text-sm text-slate-600">
          Rien reçu après quelques minutes ? Regardez dans vos indésirables.
        </p>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Créer un compte"
      subtitle="Quelques secondes suffisent"
      footer={
        <>
          Déjà un compte ?{' '}
          <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">
            Se connecter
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
          {errors.email?.message === 'Un compte existe déjà avec cet e-mail.' && (
            <p className="mt-1.5 text-xs text-slate-600">
              <Link to="/login" className="font-medium text-brand-600 hover:text-brand-700">Se connecter</Link>
              {' · '}
              <Link to="/forgot-password" className="font-medium text-brand-600 hover:text-brand-700">Mot de passe oublié</Link>
            </p>
          )}
        </Field>

        <Field label="Mot de passe" htmlFor="password" required error={errors.password?.message}>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            placeholder="15 caractères min., dont 1 spécial"
            invalid={!!errors.password}
            {...register('password')}
          />
        </Field>

        <Field
          label="Confirmer le mot de passe"
          htmlFor="confirmPassword"
          required
          error={errors.confirmPassword?.message}
        >
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            placeholder="••••••••"
            invalid={!!errors.confirmPassword}
            {...register('confirmPassword')}
          />
        </Field>

        <PasswordChecklist password={password} confirm={confirmPassword} />
        <div>
          <Checkbox
            id="rgpd"
            label="J'accepte les conditions générales d'utilisation et de vente"
            {...register('rgpd')}
          />
          <p className="mt-1.5 pl-6 text-xs leading-relaxed text-slate-500">
            Lire les{' '}
            <Link to="/cgu" target="_blank" className="underline">CGU / CGV</Link>. Vos données
            sont traitées pour gérer votre compte, voir la{' '}
            <Link to="/confidentialite" target="_blank" className="underline">politique de confidentialité</Link>.
          </p>
          {errors.rgpd && <p className="mt-1 pl-6 text-xs text-danger">{errors.rgpd.message}</p>}
        </div>

        <Button type="submit" size="lg" loading={isSubmitting} className="mt-2 w-full">
          Créer mon compte
        </Button>
      </form>

      <DevBypassButton />
    </AuthCard>
  );
}
