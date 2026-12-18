import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ACTIVE_COMPANY_KEY, ApiError, api, SESSION_EXPIRED_EVENT, userMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { PLACEHOLDER_COMPANY_NAME } from '@/lib/onboarding';
import type { Company, Membership, PaymentMethod, Plan, Role, User } from '@/types';
import type { TradeId } from '@/lib/trades';
import { AuthContext, type AuthContextValue, type LoginResponse, type NewCompanyInput } from './auth-context';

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
  customActivity?: string | null;
  metiers?: string[];
  plan: Plan;
  legalForm?: string | null;
  shareCapital?: string | null;
  rcsRm?: string | null;
  apeCode?: string | null;
  vatNumber?: string | null;
  vatExempt?: boolean | null;
  invoiceReminders?: boolean;
  reminderPenalties?: boolean;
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

type Session = { user: User; memberships: Membership[]; activeCompanyId: string };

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
    customActivity: c.customActivity,
    metiers: (c.metiers ?? (c.metier ? [c.metier] : [])) as TradeId[],
    plan: c.plan,
    // Mentions légales : sans elles, Réglages > Entreprise se vidait après l'enregistrement.
    legalForm: c.legalForm ?? undefined,
    shareCapital: c.shareCapital ?? undefined,
    rcsRm: c.rcsRm ?? undefined,
    apeCode: c.apeCode ?? undefined,
    vatNumber: c.vatNumber ?? undefined,
    vatExempt: c.vatExempt ?? false,
    invoiceReminders: c.invoiceReminders ?? false,
    reminderPenalties: c.reminderPenalties ?? false,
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

function preferredCompany(): string | null {
  try {
    return localStorage.getItem(ACTIVE_COMPANY_KEY);
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);
  const sessionLoad = useRef(0);

  const persist = useCallback((next: Session | null) => {
    setState(next);
    if (next) localStorage.setItem(ACTIVE_COMPANY_KEY, next.activeCompanyId);
    else localStorage.removeItem(ACTIVE_COMPANY_KEY);
  }, []);

  const loadSession = useCallback(
    async (keepActive: string | null = preferredCompany()) => {
      const currentLoad = ++sessionLoad.current;
      const me = await api.get<MeResponse>('/api/v1/auth/me');
      if (sessionLoad.current !== currentLoad) return;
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
      persist({ user, memberships, activeCompanyId });
    },
    [persist],
  );

  const handleLoginResponse = useCallback(async (response: LoginResponse) => {
    if (response.two_factor_required && response.challenge_token) return response.challenge_token;
    await loadSession();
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
    await api.post<LoginResponse>('/api/v1/auth/login/2fa', {
      challenge_token: challengeToken,
      code,
    });
    await loadSession();
  }, [loadSession]);

  const register = useCallback(
    async ({ email, password }: { email: string; password: string }) => {
      await api.post('/api/v1/auth/register', {
        email,
        password,
        company_name: PLACEHOLDER_COMPANY_NAME,
        // Le formulaire bloque sans la case cochée ; le serveur trace version + date.
        accept_terms: true,
      });
      // Pas de session : elle s'ouvre à la connexion, une fois l'adresse confirmée.
    },
    [],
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

  const refreshSession = useCallback(async () => loadSession(), [loadSession]);

  const logout = useCallback(async () => {
    try {
      await api.post('/api/v1/auth/logout');
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 401) {
        toast.error(userMessage(error));
        return false;
      }
    }
    sessionLoad.current++;
    persist(null);
    return true;
  }, [persist]);

  useEffect(() => {
    localStorage.removeItem('quotra-auth');
    let active = true;
    void loadSession().catch(() => undefined).finally(() => {
      if (active) setInitializing(false);
    });
    return () => {
      active = false;
    };
  }, [loadSession]);

  useEffect(() => {
    const onExpired = () => {
      sessionLoad.current++;
      persist(null);
    };
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, [persist]);

  const switchCompany = useCallback((companyId: string) => {
    setState((prev) => {
      if (!prev) return prev;
      const next = { ...prev, activeCompanyId: companyId };
      localStorage.setItem(ACTIVE_COMPANY_KEY, companyId);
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
      await loadSession(created.id);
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
      isAuthenticated: Boolean(state?.user),
      initializing,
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
  }, [state, initializing, login, handleLoginResponse, verifyLoginCode, register, loginAsDev, loginAsDemo, logout, switchCompany, addCompany, refreshSession]);

  return <AuthContext value={value}>{children}</AuthContext>;
}
