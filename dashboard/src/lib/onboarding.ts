import type { Membership } from '@/types';

// Rôles autorisés à configurer l'entreprise.
const ADMIN_ROLES = new Set(['owner', 'admin']);

// Raison sociale provisoire posée à l'inscription, remplacée à l'étape 2 de l'onboarding.
export const PLACEHOLDER_COMPANY_NAME = 'Mon entreprise';

// Vrai tant que l'onboarding n'a pas été fait : ni métier, ni vraie raison sociale.
// Le nom compte aussi car « Autre métier » ne pose aucun métier côté serveur.
export function needsOnboarding(membership: Membership | null | undefined): boolean {
  if (!membership) return false;
  if (!ADMIN_ROLES.has(membership.role)) return false;
  return !membership.company.metier && membership.company.name === PLACEHOLDER_COMPANY_NAME;
}
