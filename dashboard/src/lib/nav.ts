import { Sparkles, Bot, Building2, MapPin, CreditCard, FileText, Receipt, ScrollText, UsersRound, Package, ShieldCheck, LayoutDashboard, LifeBuoy, SwatchBook, Settings, ContactRound } from '@/lib/icons';
import type { IconComponent } from './icons';

export type NavItem = { to: string; label: string; icon: IconComponent; end?: boolean };

// Navigation principale du dashboard.
export const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Accueil', icon: LayoutDashboard, end: true },
  { to: '/dashboard/quotes', label: 'Devis', icon: FileText },
  { to: '/dashboard/invoices', label: 'Factures', icon: Receipt },
  { to: '/dashboard/quote-template', label: 'Personnaliser le devis', icon: SwatchBook },
  { to: '/dashboard/leads', label: 'Prospects', icon: ContactRound },
  { to: '/dashboard/members', label: 'Membres', icon: UsersRound },
  { to: '/dashboard/audit', label: "Journal d'activité", icon: ScrollText },
  { to: '/dashboard/assistant', label: 'Assistant interne', icon: Sparkles },
  { to: '/dashboard/chat', label: 'Chat AI', icon: Bot },
  { to: '/dashboard/subscription', label: 'Abonnement', icon: CreditCard },
  { to: '/dashboard/entreprise', label: 'Entreprise', icon: Building2 },
  { to: '/dashboard/catalogue', label: 'Catalogue', icon: Package },
  { to: '/dashboard/zone', label: 'Secteur d’action', icon: MapPin },
  { to: '/dashboard/settings', label: 'Réglages', icon: Settings },
  { to: '/dashboard/contact', label: 'Contact', icon: LifeBuoy },
];

// Console plateforme : affichée seulement aux superadmins (le serveur revérifie).
export const ADMIN_NAV_ITEM: NavItem = {
  to: '/dashboard/admin',
  label: 'Console plateforme',
  icon: ShieldCheck,
};
