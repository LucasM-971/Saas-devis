import { NAV_ITEMS } from '@/lib/nav';

function chapter(path: string, target: string, title: string, body: string) {
  const route = path ? '/dashboard/' + path : '/dashboard';
  const { label, icon } = NAV_ITEMS.find((item) => item.to === route)!;
  return { route, section: label, icon, target, title, body };
}

export const chapters = [
  chapter(
    '',
    'stats',
    'Votre activité en un coup d’œil',
    'Suivez les chiffres de votre entreprise, comparez les encaissements et retrouvez vos derniers devis.',
  ),
  chapter(
    'leads',
    'leads-list',
    'Transformez une demande en devis',
    'Sur la ligne du prospect, « Créer un devis » ouvre un brouillon. Si un devis existe déjà, utilisez « Suivre le devis » pour reprendre le dossier.',
  ),
  chapter(
    'quotes',
    'new-quote',
    'Préparez un devis',
    'Pour une demande reçue par téléphone, partez de « Nouveau devis ». Renseignez le client, ajoutez les prestations et vérifiez les quantités, la TVA et le total TTC.',
  ),
  chapter(
    'invoices',
    'invoice-stats',
    'Distinguez ventes et règlements',
    '« Reste à facturer » concerne les devis signés encore à facturer. « À encaisser » correspond aux sommes déjà facturées que les clients doivent encore régler.',
  ),
  chapter(
    'entreprise',
    'company-form',
    'Identifiez votre entreprise',
    'Vérifiez la raison sociale, le SIRET et l’adresse qui figurent sur vos documents. Contrôlez aussi la TVA proposée par défaut pour les nouvelles prestations.',
  ),
  chapter(
    'catalogue',
    'catalog-prices',
    'Fixez vos tarifs',
    'Pour chaque prestation, associez un prix hors taxes à une unité. Par exemple, avec un prix de 30 € par m², une quantité de 10 donne 300 € HT sur le devis.',
  ),
  chapter(
    'quote-template',
    'template-style',
    'Créez un modèle à vos couleurs',
    'Si votre offre inclut la personnalisation, ajoutez votre logo et choisissez la couleur principale. Vérifiez que les titres restent lisibles sur fond blanc.',
  ),
  chapter(
    'zone',
    'zone-editor',
    'Délimitez votre secteur',
    'Dans « Ajouter un lieu », recherchez une commune ou un code postal. Vérifiez la liste des lieux retenus pour éviter les homonymes.',
  ),
  chapter(
    'assistant',
    'page-header',
    'Repérez les devis à relancer',
    'Demandez « Prépare les relances après 10 jours ». Vérifiez les devis proposés, puis ouvrez le brouillon dans votre messagerie pour le personnaliser.',
  ),
  chapter(
    'chat',
    'chat-tabs',
    'Partagez votre assistant',
    'Dans « Partager & intégrer », copiez le lien à envoyer à un client ou récupérez le code du widget pour afficher le chat sur votre site.',
  ),
  chapter(
    'members',
    'page-header',
    'Invitez un collaborateur',
    'Si vous gérez les accès, ouvrez « Inviter un membre ». Vérifiez son e-mail et choisissez le rôle adapté à ses missions avant d’envoyer l’invitation.',
  ),
  chapter(
    'audit',
    'audit-filters',
    'Retracez une action',
    'Saisissez un nom ou une référence de document, puis filtrez par type d’action. Consultez les résultats par date pour reconstituer la chronologie.',
  ),
  chapter(
    'subscription',
    'plans',
    'Suivez votre consommation',
    'Retrouvez votre offre et le nombre de devis créés ce mois-ci. Pendant un essai, vérifiez aussi la date de fin affichée.',
  ),
  chapter(
    'settings',
    'profile-form',
    'Gérez votre compte',
    'Dans « Profil », vérifiez votre nom et votre adresse e-mail. Plus bas, vous pouvez configurer la double authentification pour protéger votre connexion.',
  ),
  chapter(
    'contact',
    'contact-form',
    'Expliquez votre demande',
    'Choisissez un sujet et résumez la question dans l’objet. Dans le message, indiquez la page concernée, les étapes suivies et le résultat obtenu.',
  ),
];
