import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CheckCircle2, Loader2, MailWarning } from 'lucide-react';
import { AuthCard } from '@/components/AuthCard';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';

type Status = 'checking' | 'verified' | 'failed' | 'no-token';

// Les anciens liens reçus utilisent encore un paramètre de requête.
export default function VerifyEmail() {
  const [params] = useSearchParams();
  const { hash } = useLocation();
  const token = new URLSearchParams(hash.slice(1)).get('token') ?? params.get('token');
  const { user, refreshSession } = useAuth();
  const [status, setStatus] = useState<Status>(token ? 'checking' : 'no-token');
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    // Un seul appel, même si React rejoue l'effet en développement.
    if (!token || started.current) return;
    started.current = true;
    api
      .post('/api/v1/auth/verify-email', { token })
      .then(async () => {
        setStatus('verified');
        // Session ouverte dans ce navigateur : le bandeau « à confirmer » disparaît.
        if (user) await refreshSession().catch(() => undefined);
      })
      .catch((e) => {
        setError(userMessage(e));
        setStatus('failed');
      });
  }, [token, user, refreshSession]);

  const next = user ? '/dashboard' : '/login';
  const nextLabel = user ? 'Aller au tableau de bord' : 'Aller à la connexion';

  if (status === 'checking') {
    return (
      <AuthCard title="Vérification en cours" subtitle="Merci de patienter quelques instants…">
        <div className="flex justify-center py-2">
          <Loader2 className="text-brand-500 size-12 animate-spin" strokeWidth={1.5} />
        </div>
      </AuthCard>
    );
  }

  if (status === 'verified') {
    return (
      <AuthCard
        title="Adresse confirmée"
        subtitle="Vous pouvez maintenant envoyer vos devis et inviter votre équipe."
        footer={
          <Link to={next} className="text-brand-600 hover:text-brand-700 font-medium">
            {nextLabel}
          </Link>
        }
      >
        <div className="flex justify-center py-2">
          <CheckCircle2 className="size-12 text-emerald-500" strokeWidth={1.5} />
        </div>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={status === 'failed' ? 'Lien invalide ou expiré' : 'Vérifiez votre boîte mail'}
      subtitle={
        status === 'failed'
          ? error
          : 'Cliquez sur le lien que nous vous avons envoyé pour confirmer votre adresse.'
      }
      footer={
        <Link to={next} className="text-brand-600 hover:text-brand-700 font-medium">
          {user ? 'Redemander un lien depuis le tableau de bord' : nextLabel}
        </Link>
      }
    >
      <div className="flex justify-center py-2">
        <MailWarning className="size-12 text-amber-500" strokeWidth={1.5} />
      </div>
    </AuthCard>
  );
}
