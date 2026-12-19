import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useApi } from '@/hooks/useApi';
import { BETA_PAGE_PATH, BETA_STATUS_PATH, type BetaStatus } from './api';

// Avant l'onboarding : propose d'abord la saisie du code bêta (une seule fois par espace).
export function BetaGate({ children }: { children: ReactNode }) {
  const { data, loading, error } = useApi<BetaStatus>(BETA_STATUS_PATH);
  if (loading && !data) return <p role="status" className="p-6 text-sm text-slate-600">Chargement…</p>;
  if (!error && data?.enabled && !data.decided) return <Navigate to={BETA_PAGE_PATH} replace />;
  return <>{children}</>;
}
