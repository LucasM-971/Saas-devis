import { Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/Button';

// États asynchrones partagés par les pages branchées sur l'API.

export function LoadingState({ label = 'Chargement…' }: { label?: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-16 text-slate-600">
      <Loader2 className="text-brand-500 size-6 motion-safe:animate-spin" />
      <p className="text-sm">{label}</p>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message?: string | null;
  onRetry?: () => void;
}) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-16 text-center">
      <span className="bg-danger-wash grid size-12 place-items-center rounded-full text-rose-500">
        <WifiOff className="size-6" />
      </span>
      <div>
        <p className="text-sm font-semibold text-slate-800">Impossible de charger les données</p>
        <p className="mt-1 max-w-sm text-sm text-slate-500">
          {message || "Le serveur ne répond pas. Vérifiez que l'API est démarrée."}
        </p>
      </div>
      {onRetry && (
        <Button size="sm" variant="secondary" onClick={onRetry}>
          <RefreshCw className="size-4" /> Réessayer
        </Button>
      )}
    </div>
  );
}
