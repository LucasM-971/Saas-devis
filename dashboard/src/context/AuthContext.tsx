import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, SESSION_EXPIRED_EVENT } from '@/lib/api';
import { PLACEHOLDER_COMPANY_NAME } from '@/lib/onboarding';
import type { Company, Membership, PaymentMethod, Plan, Role, User } from '@/types';
import type { TradeId } from '@/lib/trades';
import { AuthContext, type AuthContextValue, type LoginResponse, type NewCompanyInput } from './auth-context';

const STORAGE_KEY = 'quotra-auth';
// Compte démo public en lecture seule.
const DEMO_CREDENTIALS = { email: 'demo@quotra.com', password: 'demo1234' };

// Fiche entreprise renvoyée par l'API (camelCase, cf. CompanyDetailOut).
type ApiCompany = {
  id: string;
  publicId: string;
  name: string;
  siret: string | null;
  address: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  defaultVatRate: number;
  metier: string | null;
  metiers?: string[];
  plan: Plan;
  legalForm?: string | null;
  shareCapital?: string | null;
  rcsRm?: string | null;
  apeCode?: string | null;
  vatNumber?: string | null;
  vatExempt?: boolean | null;
  insuranceName?: string | null;
  insuranceContract?: string | null;
  insuranceCoverage?: string | null;
  mediatorName?: string | null;
  mediatorUrl?: string | null;
  paymentMethods?: string[];
  bankHolder?: string | null;
  iban?: string | null;
  bic?: string | null;
  checkPayableTo?: string | null;
  paymentLinkUrl?: string | null;
  paymentInstructions?: string | null;
};

type MeResponse = {
  id: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  email_verified: boolean;
  two_factor_enabled: boolean;
  is_superadmin?: boolean;
  memberships: { company: ApiCompany; role: Role }[];
};

type Persisted = { token: string; user: User; memberships: Membership[]; activeCompanyId: string };

function toCompany(c: ApiCompany): Company {
  return {
    id: c.id,
    publicId: c.publicId,
    name: c.name,
    siret: c.siret ?? undefined,
    address: c.address ?? undefined,
    contactEmail: c.contactEmail ?? undefined,
    contactPhone: c.contactPhone ?? undefined,
    defaultVatRate: c.defaultVatRate,
    metier: (c.metier as TradeId | null) ?? undefined,
    metiers: (c.metiers ?? (c.metier ? [c.metier] : [])) as TradeId[],
    plan: c.plan,
    // Mentions légales : sans elles, Réglages > Entreprise se vidait après l'enregistrement.
    legalForm: c.legalForm ?? undefined,
    shareCapital: c.shareCapital ?? undefined,
    rcsRm: c.rcsRm ?? undefined,
    apeCode: c.apeCode ?? undefined,
    vatNumber: c.vatNumber ?? undefined,
    vatExempt: c.vatExempt ?? false,
    insuranceName: c.insuranceName ?? undefined,
    insuranceContract: c.insuranceContract ?? undefined,
    insuranceCoverage: c.insuranceCoverage ?? undefined,
    mediatorName: c.mediatorName ?? undefined,
    mediatorUrl: c.mediatorUrl ?? undefined,
    paymentMethods: (c.paymentMethods ?? []) as PaymentMethod[],
    bankHolder: c.bankHolder ?? undefined,
    iban: c.iban ?? undefined,
    bic: c.bic ?? undefined,
    checkPayableTo: c.checkPayableTo ?? undefined,
    paymentLinkUrl: c.paymentLinkUrl ?? undefined,
    paymentInstructions: c.paymentInstructions ?? undefined,
  };
}

function load(): Persisted | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Persisted) : null;
  } catch {
    return null;
  }
}

// Authentification réelle contre l'API (token JWT + profil /me, persistés en localStorage).
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Persisted | null>(() => load());

  const persist = useCallback((next: Persisted | null) => {
    setState(next);
    if (next) localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    else localStorage.removeItem(STORAGE_KEY);
  }, []);

  // Charge /me ; `keepActive` conserve l'entreprise active.
  const loadSession = useCallback(
    async (token: string, keepActive?: string | null) => {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ token }));
      const me = await api.get<MeResponse>('/api/v1/auth/me');
      const user: User = {
        id: String(me.id),
        name: [me.first_name, me.last_name].filter(Boolean).join(' ') || me.email,
        email: me.email,
        emailVerified: me.email_verified,
        twoFactorEnabled: me.two_factor_enabled,
        isSuperadmin: me.is_superadmin ?? false,
      };
      const memberships: Membership[] = me.memberships.map((m) => ({
        company: toCompany(m.company),
        role: m.role,
      }));
      const activeCompanyId =
        (keepActive && memberships.some((m) => m.company.id === keepActive) && keepActive) ||
        memberships[0]?.company.id ||
        '';
      persist({ token, user, memberships, activeCompanyId });
    },
    [persist],
  );

  const handleLoginResponse = useCallback(async (response: LoginResponse) => {
    if (response.two_factor_required && response.challenge_token) return response.challenge_token;
    if (!response.access_token) throw new Error('Impossible d’ouvrir la session.');
    await loadSession(response.access_token);
    return null;
  }, [loadSession]);

  const login = useCallback(
    async (email: string, password: string) => {
      const response = await api.post<LoginResponse>('/api/v1/auth/login', { email, password });
      return handleLoginResponse(response);
    },
    [handleLoginResponse],
  );

  const verifyLoginCode = useCallback(async (challengeToken: string, code: string) => {
    const response = await api.post<LoginResponse>('/api/v1/auth/login/2fa', {
      challenge_token: challengeToken,
      code,
    });
    if (!response.access_token) throw new Error('Impossible d’ouvrir la session.');
    await loadSession(response.access_token);
  }, [loadSession]);

  const register = useCallback(
    async ({ email, password }: { email: string; password: string }) => {
      const { access_token } = await api.post<{ access_token: string }>('/api/v1/auth/register', {
        email,
        password,
        company_name: PLACEHOLDER_COMPANY_NAME,
        // Le formulaire bloque sans la case cochée ; le serveur trace version + date.
        accept_terms: true,
      });
      await loadSession(access_token);
    },
    [loadSession],
  );

  // Parcours public « Voir la démo » : compte viewer en lecture seule.
  const loginAsDemo = useCallback(
    async () => {
      if (await login(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password)) {
        throw new Error('Impossible d’ouvrir la session de démonstration.');
      }
    },
    [login],
  );

  // Connexion dev sur le compte owner seedé (retiré du build de prod).
  const loginAsDev = useCallback(async () => {
    if (import.meta.env.DEV) {
      if (await login('lucas@atelier-dupont.fr', 'motdepasse')) {
        throw new Error('Connectez-vous avec le formulaire pour saisir le code reçu par e-mail.');
      }
      return;
    }
    throw new Error('Accès dev indisponible en production');
  }, [login]);

  const refreshSession = useCallback(async () => {
    const current = load();
    if (current?.token) await loadSession(current.token, current.activeCompanyId);
  }, [loadSession]);

  const logout = useCallback(() => {
    persist(null);
  }, [persist]);

  // Token expiré ou invalide côté API : on ferme la session au lieu d'afficher
  // « Réessayer » ; ProtectedRoute redirige alors vers /login.
  useEffect(() => {
    const onExpired = () => {
      if (load()?.token) persist(null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [persist]);

  const switchCompany = useCallback((companyId: string) => {
    // Miroir dans quotra-auth pour l'en-tête X-Company-Id des appels API.
    setState((prev) => {
      if (!prev) return prev;
      const next = { ...prev, activeCompanyId: companyId };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const addCompany = useCallback(
    async (input: NewCompanyInput): Promise<Company> => {
      const created = await api.post<ApiCompany>('/api/v1/companies', {
        name: input.name.trim(),
        address: input.address?.trim() || null,
        contactEmail: input.contactEmail?.trim() || null,
        contactPhone: input.contactPhone?.trim() || null,
      });
      // Recharge les appartenances puis bascule sur le nouvel espace.
      const current = load();
      if (current?.token) await loadSession(current.token, created.id);
      return toCompany(created);
    },
    [loadSession],
  );

  const value = useMemo<AuthContextValue>(() => {
    const memberships = state?.memberships ?? [];
    const activeMembership =
      memberships.find((m) => m.company.id === state?.activeCompanyId) ?? memberships[0] ?? null;
    return {
      user: state?.user ?? null,
      memberships,
      activeCompanyId: activeMembership?.company.id ?? null,
      activeMembership,
      isAuthenticated: Boolean(state?.token && state?.user),
      isDemo: state?.user?.email === DEMO_CREDENTIALS.email,
      login,
      handleLoginResponse,
      verifyLoginCode,
      register,
      loginAsDev,
      loginAsDemo,
      logout,
      switchCompany,
      addCompany,
      refreshSession,
    };
  }, [state, login, handleLoginResponse, verifyLoginCode, register, loginAsDev, loginAsDemo, logout, switchCompany, addCompany, refreshSession]);

  return <AuthContext value={value}>{children}</AuthContext>;
}
