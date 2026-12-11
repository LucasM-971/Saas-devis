import { createContext } from 'react';
import type { Company, Membership, User } from '@/types';

// Données saisies dans le formulaire « Ajouter une entreprise ».
export type NewCompanyInput = {
  name: string;
  address?: string;
  contactEmail?: string;
  contactPhone?: string;
};

export type LoginResponse = {
  access_token: string | null;
  two_factor_required?: boolean;
  challenge_token?: string | null;
};

export type AuthContextValue = {
  user: User | null;
  memberships: Membership[];
  activeCompanyId: string | null;
  activeMembership: Membership | null;
  isAuthenticated: boolean;
  initializing?: boolean;
  // Session ouverte sur le compte démo public (fermée en revenant à l'accueil).
  isDemo: boolean;
  login: (email: string, password: string) => Promise<string | null>;
  handleLoginResponse: (response: LoginResponse) => Promise<string | null>;
  verifyLoginCode: (challengeToken: string, code: string) => Promise<void>;
  register: (data: { email: string; password: string }) => Promise<void>;
  // Compte propriétaire seedé, réservé au dev (bouton « Accès dev »).
  loginAsDev: () => Promise<void>;
  // Compte de démonstration public en lecture seule (parcours /demo).
  loginAsDemo: () => Promise<void>;
  logout: () => Promise<boolean>;
  switchCompany: (companyId: string) => void;
  // Crée un nouvel espace entreprise via l'API et bascule dessus.
  addCompany: (input: NewCompanyInput) => Promise<Company>;
  // Recharge le profil /me (après modification de l'entreprise ou du profil).
  refreshSession: () => Promise<void>;
};

export const AuthContext = createContext<AuthContextValue | null>(null);
