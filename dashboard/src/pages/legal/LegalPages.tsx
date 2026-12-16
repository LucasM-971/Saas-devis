import { ArrowLeft } from 'lucide-react';
import { Logo } from '@/components/Logo';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

// Version des CGU : doit rester alignée sur TERMS_VERSION (backend/app/core/legal.py).
export const TERMS_VERSION = '2026-12-02';

// ⚠️ Les champs entre crochets [À COMPLÉTER] doivent être remplis avant la mise en ligne,
// et l'ensemble des textes relu par un juriste.

function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas px-4 pb-10">
      <header className="mx-auto flex max-w-3xl items-center justify-between py-5">
        <Logo />
        <Link to="/" className="inline-flex min-h-10 items-center gap-2 text-sm text-slate-600 hover:text-brand-600">
          <ArrowLeft className="size-4" /> Retour à l'accueil
        </Link>
      </header>
      <article className="mx-auto max-w-3xl space-y-4 rounded-3xl border border-slate-200 bg-white p-5 text-[15px] leading-7 text-slate-700 shadow-card [overflow-wrap:anywhere] sm:p-10 [&_a]:text-brand-600 [&_a]:underline-offset-4 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900 sm:text-3xl">{title}</h1>
        <p className="border-b border-slate-200 pb-6 text-sm text-slate-500">Version du <time dateTime={TERMS_VERSION}>{TERMS_VERSION.split('-').reverse().join('/')}</time></p>
        {children}
      </article>
    </div>
  );
}

export function MentionsLegales() {
  return (
    <LegalLayout title="Mentions légales">
      <h2>Éditeur du site</h2>
      <ul>
        <li>
          Raison sociale : [À COMPLÉTER] — forme juridique : [À COMPLÉTER], capital de [À COMPLÉTER]
          €
        </li>
        <li>Siège social : [À COMPLÉTER]</li>
        <li>RCS : [ville] [n° SIREN À COMPLÉTER] — TVA intracommunautaire : [À COMPLÉTER]</li>
        <li>Contact : [email À COMPLÉTER] — [téléphone À COMPLÉTER]</li>
        <li>Directeur de la publication : [nom À COMPLÉTER]</li>
      </ul>
      <h2>Hébergeur</h2>
      <p>[Nom, adresse et téléphone de l'hébergeur À COMPLÉTER] (LCEN, art. 6-III).</p>
      <h2>Propriété intellectuelle</h2>
      <p>
        Les contenus du site (textes, logos, interfaces) sont la propriété de l'éditeur. Toute
        reproduction sans autorisation est interdite.
      </p>
      <h2>Données personnelles</h2>
      <p>
        Voir notre{' '}
        <Link to="/confidentialite" className="underline">
          politique de confidentialité
        </Link>
        .
      </p>
    </LegalLayout>
  );
}

export function Confidentialite() {
  return (
    <LegalLayout title="Politique de confidentialité">
      <h2>1. Qui traite vos données ?</h2>
      <ul>
        <li>
          <b>Professionnels inscrits sur Quottra</b> : l'éditeur ([À COMPLÉTER], voir les{' '}
          <Link to="/mentions-legales" className="underline">
            mentions légales
          </Link>
          ) est responsable du traitement de vos données de compte.
        </li>
        <li>
          <b>Particuliers utilisant le chat d'un artisan</b> : l'artisan est responsable du
          traitement. Quottra agit pour son compte en tant que sous-traitant (RGPD art. 28).
        </li>
      </ul>
      <h2>2. Données collectées et finalités</h2>
      <ul>
        <li>
          Compte professionnel : email, nom, mot de passe (haché), informations de l'entreprise —
          exécution du contrat (art. 6.1.b).
        </li>
        <li>
          Chat : messages échangés, nom, prénom, email, téléphone, code postal, description des
          travaux — établissement d'un devis à votre demande (mesures précontractuelles, art.
          6.1.b).
        </li>
        <li>
          Journal de sécurité des actions sur le compte — intérêt légitime (sécurité, art. 6.1.f).
        </li>
      </ul>
      <p>Ne communiquez pas d'informations de santé ou d'autres données sensibles dans le chat.</p>
      <h2>3. Intelligence artificielle</h2>
      <p>
        Le chat est un assistant automatisé (IA). Les messages sont transmis à un fournisseur de
        modèle de langage pour générer les réponses. Le prix du devis est calculé par la grille
        tarifaire de l'artisan, jamais par l'IA. Vos données ne servent pas à entraîner les modèles.
      </p>
      <h2>4. Destinataires et sous-traitants</h2>
      <ul>
        <li>L'artisan auquel vous adressez votre demande.</li>
        <li>
          Fournisseur d'IA : [Anthropic PBC, États-Unis — À CONFIRMER], encadré par [Data Privacy
          Framework / clauses contractuelles types À CONFIRMER].
        </li>
        <li>Hébergement : [À COMPLÉTER, pays].</li>
        <li>Envoi d'emails : [À COMPLÉTER, pays].</li>
        <li>
          Suivi des erreurs : Sentry (Functional Software Inc., hébergement UE à Francfort), si
          activé.
        </li>
      </ul>
      <h2>5. Durées de conservation</h2>
      <ul>
        <li>Conversation sans suite (ni demande ni devis) : 30 jours.</li>
        <li>Demandes de devis, conversations et devis non acceptés : 3 ans.</li>
        <li>Devis accepté : 10 ans (obligations comptables).</li>
        <li>Journal de sécurité : 12 mois.</li>
        <li>
          Compte professionnel : jusqu'à sa suppression, possible à tout moment depuis Réglages ›
          Données.
        </li>
      </ul>
      <p>Une purge automatique supprime chaque jour les données arrivées à échéance.</p>
      <h2>6. Cookies</h2>
      <p>
        Aucun cookie publicitaire ni de mesure d'audience. Le site stocke seulement dans votre
        navigateur le jeton de connexion, nécessaire au fonctionnement du compte (exempté de
        consentement, loi Informatique et Libertés art. 82).
      </p>
      <h2>7. Vos droits</h2>
      <p>
        Vous disposez des droits d'accès, de rectification, d'effacement, de limitation,
        d'opposition et de portabilité. Particuliers : adressez-vous d'abord à l'artisan concerné ;
        vous pouvez aussi nous écrire à [email À COMPLÉTER], nous transmettrons. Vous pouvez
        introduire une réclamation auprès de la CNIL (www.cnil.fr).
      </p>
    </LegalLayout>
  );
}

export function Cgu() {
  return (
    <LegalLayout title="Conditions générales d'utilisation et de vente">
      <h2>1. Objet</h2>
      <p>
        Les présentes conditions régissent l'utilisation du service Quottra par des professionnels
        (ci-après « le Client »). Le service n'est pas destiné aux consommateurs.
      </p>
      <h2>2. Accès et compte</h2>
      <p>
        Le Client garantit l'exactitude des informations fournies, notamment les mentions légales de
        son entreprise (SIRET, assurance décennale, médiateur de la consommation), dont il reste
        seul responsable sur les devis émis.
      </p>
      <h2>3. Prix et facturation</h2>
      <p>
        Tarifs en euros hors taxes, indiqués sur la page Tarifs. Pénalités de retard : trois fois le
        taux d'intérêt légal ; indemnité forfaitaire pour frais de recouvrement : 40 € (C. com.
        L441-10).
      </p>
      <h2>4. Essai gratuit, durée et résiliation</h2>
      <p>
        Chaque nouvel espace entreprise bénéficie d'un essai gratuit de 14 jours à compter de sa
        création, sans moyen de paiement demandé. Pendant l'essai, le Client peut choisir une offre
        : aucun montant n'est facturé avant la fin de l'essai, et l'abonnement payant ne démarre que
        si un moyen de paiement a été ajouté d'ici là. À défaut, l'abonnement prend fin
        automatiquement, sans frais ni engagement.
      </p>
      <p>
        Sans abonnement en cours à la fin de l'essai, l'espace passe en lecture seule : le Client
        peut toujours consulter et exporter ses données, souscrire une offre ou supprimer son
        espace, mais ne peut plus créer ni modifier de contenu, et son assistant en ligne est
        désactivé. Les données sont conservées et l'accès complet est rétabli dès la souscription.
      </p>
      <p>
        L'abonnement, mensuel ou annuel, est reconduit tacitement pour une durée identique. Il est
        résiliable à tout moment depuis le compte, avec effet à la fin de la période en cours ; la
        période commencée reste due et n'est pas remboursée.
      </p>
      <p>
        Le service est souscrit en ligne par un professionnel pour les besoins de son activité : le
        droit de rétractation prévu par le Code de la consommation ne s'applique pas, son extension
        aux professionnels de cinq salariés au plus ne visant que les contrats conclus hors
        établissement (C. conso. art. L221-3). L'essai gratuit permet d'évaluer le service avant
        tout paiement.
      </p>
      <h2>5. Responsabilités</h2>
      <p>
        Les devis sont générés à partir de la grille tarifaire du Client et doivent être relus par
        lui avant envoi. L'assistant IA peut commettre des erreurs ; il ne calcule pas les prix.
      </p>
      <h2>6. Données personnelles — accord de sous-traitance</h2>
      <p>
        Pour les données des clients finaux collectées via le chat, le Client est responsable du
        traitement et Quottra sous-traitant. Quottra s'engage à : ne traiter les données que sur
        instruction du Client ; garantir leur confidentialité et leur sécurité ; ne recourir qu'aux
        sous-traitants listés dans la{' '}
        <Link to="/confidentialite" className="underline">
          politique de confidentialité
        </Link>{' '}
        et informer le Client de tout changement ; l'aider à répondre aux demandes d'exercice de
        droits ; lui notifier toute violation de données dans les meilleurs délais ; supprimer ou
        restituer les données en fin de contrat (RGPD art. 28.3). [Accord de sous-traitance complet
        À FAIRE RÉDIGER.]
      </p>
      <h2>7. Droit applicable</h2>
      <p>Droit français. Tribunal compétent : [À COMPLÉTER].</p>
    </LegalLayout>
  );
}
