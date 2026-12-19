// Les formulaires intégrés passent par le même client que le dashboard.
// Ne jamais afficher le corps brut (mot de passe, coordonnées bancaires, jetons).
const resources:Record<string,string>={
  quotes:'devis',invoices:'factures',leads:'prospects',members:'équipe',invitations:'invitations',
  companies:'entreprise',pricing:'catalogue',widget:'chat public',zones:'zones d’intervention',
  billing:'abonnement et paiements',auth:'compte et sécurité',push:'notifications',
  'quote-templates':'modèle de devis','recurring-invoices':'factures récurrentes',
  contact:'contact du support',assistant:'historique des conversations',users:'profil'
};
const operations:Record<string,string>={
  send:'Envoyer au client',payments:'Enregistrer un paiement',convert:'Convertir en devis',
  issue:'Émettre la facture','credit-note':'Émettre un avoir','share-link':'Créer un lien de partage',
  'payment-link':'Créer un lien de paiement',replies:'Envoyer la réponse',read:'Marquer comme lu',
  import:'Importer le document',status:'Modifier le statut',subscribe:'Activer les notifications',
  unsubscribe:'Désactiver les notifications',test:'Envoyer une notification de test'
};

export function confirmAssistantWrite(input:string,init:RequestInit){
  if(!/\/dashboard\/assistant\/?$/.test(window.location.pathname))return true;
  const method=init.method?.toUpperCase()??'GET';
  if(method==='GET'||method==='HEAD')return true;
  const path=new URL(input,window.location.href).pathname.split('/api/v1/').pop()!;
  if (method === 'POST' && path === 'quotes/preview-pdf') return true;
  // Le message ne modifie aucune donnée métier. Ces deux routes exigent déjà
  // un bouton dédié et un identifiant à usage unique du dernier tour.
  if(method==='POST' && /^(assistant|assistant\/threads\/\d+\/(zone\/[a-f0-9]+|actions\/[a-f0-9]+\/(confirm|cancel)))$/.test(path))return true;
  const parts=path.split('/');
  const operation=method==='DELETE'?'Supprimer ou révoquer':operations[parts.at(-1)!]??(method==='POST'?'Exécuter cette action':'Enregistrer les modifications');
  const section=resources[parts[0]]??'tableau de bord';
  const id=parts.find(p=>/^\d+$/.test(p));
  return window.confirm(operation+' · '+section+(id?' n° '+id:'')+' ?\n\nVérifiez les informations du formulaire avant de confirmer.');
}
