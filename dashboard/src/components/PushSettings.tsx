import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { Bell } from '@/lib/icons';
import { Card, CardHeader } from './ui/Card';
import { Button } from './ui/Button';

function unavailable() {
  if (!window.isSecureContext) return 'Les notifications nécessitent une connexion HTTPS.';
  if (
    (/iPhone|iPad|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) &&
    !window.matchMedia('(display-mode: standalone)').matches
  )
    return 'Sur iPhone ou iPad, ouvrez ce site dans Safari, choisissez Partager puis Sur l’écran d’accueil et ouvrez Quottra depuis son icône.';
  if (!('serviceWorker' in navigator && 'Notification' in window && 'PushManager' in window))
    return 'Ce navigateur ne prend pas en charge les notifications push.';
  if (Notification.permission === 'denied')
    return 'Notifications bloquées. Autorisez-les dans les réglages du site puis rechargez cette page.';
  return '';
}

type Config = { publicKey: string | null; endpoints: string[] };
export function PushSettings() {
  const [blocked, setBlocked] = useState(unavailable);
  const [config, setConfig] = useState<Config>();
  const [subscription, setSubscription] = useState<PushSubscription | null>(null);
  const [busy, setBusy] = useState('');
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (blocked) return;
    let cancelled = false;
    Promise.all([
      api.get<Config>('/api/v1/push/config'),
      navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()),
    ])
      .then(([data, sub]) => {
        if (cancelled) return;
        setConfig(data);
        if (sub && data.endpoints.includes(sub.endpoint)) setSubscription(sub);
      })
      .catch(() => {
        if (!cancelled) setBlocked('Vérification impossible. Rechargez cette page pour réessayer.');
      });
    return () => {
      cancelled = true;
    };
  }, [blocked]);
  async function act(action: 'enable' | 'disable' | 'test') {
    setBusy(action);
    setMessage('');
    try {
      if (action === 'enable' && config?.publicKey) {
        if ((await Notification.requestPermission()) !== 'granted') {
          setBlocked(unavailable());
          setMessage('Autorisation non accordée.');
          return;
        }
        await navigator.serviceWorker.register('/sw.js');
        const { pushManager } = await navigator.serviceWorker.ready;
        const previous = await pushManager.getSubscription();
        if (previous) await previous.unsubscribe();
        const sub = await pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: config.publicKey,
        });
        try {
          await api.post('/api/v1/push/subscribe', sub.toJSON());
        } catch (error) {
          await sub.unsubscribe();
          throw error;
        }
        setSubscription(sub);
      } else if (subscription) {
        const endpoint = subscription.endpoint;
        if (action === 'disable') {
          await api.post('/api/v1/push/unsubscribe', { endpoint });
          setSubscription(null);
          await subscription.unsubscribe();
        } else {
          await api.post('/api/v1/push/test', { endpoint });
          setMessage('Notification de test envoyée.');
        }
      }
    } catch {
      setMessage('Opération impossible. Vérifiez vos autorisations et réessayez.');
    } finally {
      setBusy('');
    }
  }
  return (
    <Card>
      <CardHeader
        title={
          <span className="flex items-center gap-2">
            <Bell aria-hidden className="text-slate-900 size-5" />
            Notifications sur cet appareil
          </span>
        }
        subtitle="Recevez une alerte quand un client répond à un devis, pour toutes les entreprises auxquelles vous avez accès. Ce réglage concerne uniquement ce navigateur."
      />
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
        <p role="status" className="mr-auto text-sm text-slate-600">
          {blocked ||
            (!config
              ? 'Vérification…'
              : subscription
                ? 'Notifications activées'
                : config.publicKey
                  ? 'Notifications désactivées'
                  : 'Notifications non configurées sur ce serveur.')}
        </p>
        {!blocked && subscription && (
          <>
            <Button disabled={!!busy} loading={busy === 'test'} onClick={() => act('test')}>
              Envoyer un test
            </Button>
            <Button
              variant="secondary"
              disabled={!!busy}
              loading={busy === 'disable'}
              onClick={() => act('disable')}
            >
              Désactiver
            </Button>
          </>
        )}
        {!blocked && !subscription && config?.publicKey && (
          <Button disabled={!!busy} loading={busy === 'enable'} onClick={() => act('enable')}>
            Activer les notifications
          </Button>
        )}
      </div>
      {message && (
        <p role="status" className="mt-3 text-sm text-slate-700">
          {message}
        </p>
      )}
    </Card>
  );
}
