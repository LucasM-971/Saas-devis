import { useEffect, useState } from 'react';
import { MailWarning, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/hooks/useAuth';
import { api, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';

// Adresse non confirmée : l'envoi de devis et les invitations restent bloqués côté serveur.
export function VerifyEmailBanner() {
  const { user, refreshSession } = useAuth();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const setError = (msg: string) => {
    toast.error(msg);
  };
  // Fermeture valable jusqu'au prochain rechargement de la page (pas de stockage).
  const [dismissed, setDismissed] = useState(false);
  const unverified = user?.emailVerified === false;

  // Lien souvent ouvert sur le téléphone : la session de cet onglet reste « à confirmer »
  // jusqu'à la reconnexion. On relit /me à l'affichage et au retour sur l'onglet
  // (10 s minimum entre deux lectures), et on rafraîchit la session une fois confirmée.
  useEffect(() => {
    if (!unverified) return;
    let last = 0;
    const check = () => {
      if (Date.now() - last < 10_000) return;
      last = Date.now();
      api
        .get<{ email_verified: boolean }>('/api/v1/auth/me')
        .then((me) => (me.email_verified ? refreshSession() : undefined))
        .catch(() => undefined);
    };
    check();
    window.addEventListener('focus', check);
    return () => window.removeEventListener('focus', check);
  }, [unverified, refreshSession]);

  if (!user || !unverified || dismissed) return null;

  const resend = async () => {
    setState('sending');
    try {
      await api.post('/api/v1/auth/verify-email/resend');
      setState('sent');
      toast.success('E-mail de confirmation renvoyé', { description: user.email });
    } catch (e) {
      setError(userMessage(e));
      setState('idle');
    }
  };

  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 max-sm:grid max-sm:grid-cols-[auto_1fr_auto] sm:px-6 max-sm:[&>:last-child]:col-start-3 max-sm:[&>:last-child]:row-start-1 max-sm:[&>:nth-child(3)]:col-start-2 max-sm:[&>:nth-child(3)]:justify-self-start"
    >
      <MailWarning className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 [overflow-wrap:anywhere] max-sm:text-xs">
        Confirmez votre adresse <strong>{user.email}</strong> pour envoyer vos devis et inviter
        votre équipe.
      </p>
      {state === 'sent' ? (
        <span className="font-medium">E-mail envoyé : pensez à vérifier vos spams.</span>
      ) : (
        <Button size="sm" variant="secondary" onClick={resend} loading={state === 'sending'}>
          Renvoyer l'e-mail
        </Button>
      )}
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Fermer"
        className="-mr-1 rounded-lg p-2 text-amber-900/70 hover:bg-amber-100 hover:text-amber-900"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
