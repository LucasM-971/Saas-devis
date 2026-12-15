import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AuthCard } from '@/components/AuthCard';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';
import { Input } from '@/components/ui/Input';
import { PasswordChecklist } from '@/components/PasswordChecklist';
import { ApiError, api, userMessage } from '@/lib/api';
import { resetSchema, type ResetValues } from '@/lib/validation/auth';
import { toast } from '@/lib/toast';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token') ?? params.get('token') ?? '';
  return <ResetPasswordForm key={token} token={token} />;
}

function ResetPasswordForm({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  const setApiError = (msg: string) => { toast.error(msg); };
  // Lien valable 15 minutes : vérifié dès l'ouverture de la page.
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!token) return;
    api
      .post('/api/v1/auth/reset-password/check', { token })
      .catch((e) => {
        if (e instanceof ApiError && e.status === 400) setExpired(true);
      });
  }, [token]);
  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<ResetValues>({ resolver: zodResolver(resetSchema) });
  const password = watch('password') ?? '';
  const confirmPassword = watch('confirmPassword') ?? '';

  const onSubmit = handleSubmit(async (values) => {
    try {
      await api.post('/api/v1/auth/reset-password', { token, password: values.password });
      setDone(true);
    } catch (e) {
      if (e instanceof ApiError && e.status === 400) {
        setExpired(true);
        return;
      }
      setApiError(userMessage(e));
    }
  });

  if (!token) {
    return (
      <AuthCard
        title="Lien invalide"
        subtitle="Ce lien de réinitialisation est incomplet. Refaites une demande depuis « Mot de passe oublié »."
        footer={
          <Link to="/forgot-password" className="font-medium text-brand-600 hover:text-brand-700">
            Demander un nouveau lien
          </Link>
        }
      >
        <span />
      </AuthCard>
    );
  }

  if (done) {
    return (
      <AuthCard
        title="Mot de passe modifié"
        subtitle="Vous pouvez maintenant vous connecter avec votre nouveau mot de passe."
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

  if (expired) {
    return (
      <AuthCard
        title="Lien expiré"
        subtitle="Ce lien de réinitialisation n'est plus valable (15 minutes) ou a déjà été utilisé. Refaites une demande."
        footer={
          <Link to="/forgot-password" className="font-medium text-brand-600 hover:text-brand-700">
            Demander un nouveau lien
          </Link>
        }
      >
        <span />
      </AuthCard>
    );
  }

  return (
    <AuthCard title="Nouveau mot de passe" subtitle="Choisissez un mot de passe sécurisé">
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <Field label="Mot de passe" htmlFor="password" required error={errors.password?.message}>
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="15 caractères dont un spécial"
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
          <Input
            id="confirmPassword"
            type="password"
            autoComplete="new-password"
            placeholder="••••••••"
            invalid={!!errors.confirmPassword}
            {...register('confirmPassword')}
          />
        </Field>
        <PasswordChecklist password={password} confirm={confirmPassword} />
        <Button type="submit" size="lg" loading={isSubmitting} className="w-full">
          Réinitialiser
        </Button>
      </form>
    </AuthCard>
  );
}
