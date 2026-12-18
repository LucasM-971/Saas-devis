import { resetConsent } from '@/lib/consent';
import { ArrowLeft } from '@/lib/icons';
import { Logo } from '@/components/Logo';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

// Version des CGU : doit rester alignée sur TERMS_VERSION (backend/app/core/legal.py).
export const TERMS_VERSION = '2026-12-18';

// ⚠️ Les champs entre crochets [À COMPLÉTER] doivent être remplis avant la mise en ligne,
// et l'ensemble des textes relu par un juriste.

function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-canvas px-4 pb-10">
      <header className="mx-auto flex max-w-3xl items-center justify-between py-5">
        <Logo />
        <Link to="/" className="inline-flex min-h-10 items-center gap-2 text-sm text-slate-600 hover:text-slate-900">
          <ArrowLeft className="size-4" /> Retour à l'accueil
        </Link>
      </header>
      <article className="mx-auto max-w-3xl space-y-4 rounded-3xl border border-slate-200 bg-white p-5 text-[15px] leading-7 text-slate-700 shadow-card [overflow-wrap:anywhere] sm:p-10 [&_a]:text-slate-900 [&_a]:underline-offset-4 [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-slate-900 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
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
      <p>Le site quottra.fr présente le service Quottra et donne accès à l'espace professionnel.</p>
      <ul>
        <li>Éditeur (nom et prénom ou dénomination sociale) : [À COMPLÉTER]</li>
        <li>Statut juridique : [À COMPLÉTER]. Capital social, le cas échéant : [À COMPLÉTER]</li>
        <li>Adresse professionnelle ou siège social : [À COMPLÉTER]</li>
        <li>SIREN : [À COMPLÉTER]. Ville du greffe du RCS, si applicable : [À COMPLÉTER]</li>
        <li>Numéro de TVA intracommunautaire, si applicable : [À COMPLÉTER]</li>
        <li>Contact : <a href="mailto:support@quottra.fr" className="underline">support@quottra.fr</a> — [téléphone À COMPLÉTER]</li>
        <li>Directeur de la publication : [nom À COMPLÉTER]</li>
      </ul>
      <h2>Hébergeur</h2>
      <p>
        Quottra est hébergé sur un serveur privé virtuel (VPS) fourni par{' '}
        <a href="https://www.ovhcloud.com/fr/terms-and-conditions/" className="underline">OVH SAS</a>,
        2 rue Kellermann, 59100 Roubaix, France. Téléphone depuis la France : 1007.
        Depuis l'étranger : <a href="tel:+33972101007" className="underline">+33 9 72 10 10 07</a>.
      </p>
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
          <b>Professionnels inscrits sur Quottra</b> : l'éditeur identifié dans les{' '}
          <Link to="/mentions-legales" className="underline">
            mentions légales
          </Link>
          est responsable du traitement de vos données de compte.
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
          travaux et photos éventuellement jointes — établissement d'un devis à votre demande (mesures précontractuelles, art.
          6.1.b).
        </li>
        <li>
          Abonnement : offre choisie, coordonnées de facturation et état des paiements pour
          gérer le contrat. Les factures sont conservées au titre des obligations comptables.
        </li>
        <li>
          Journal de sécurité des actions sur le compte — intérêt légitime (sécurité, art. 6.1.f).
        </li>
      </ul>
      <p>Ne communiquez pas d'informations de santé ou d'autres données sensibles dans le chat.</p>
      <h2>3. Intelligence artificielle</h2>
      <p>
        Lorsque le chat utilise un modèle d’IA, il lui transmet les messages nécessaires pour
        comprendre votre demande et préparer une réponse. Les montants estimatifs sont calculés
        à partir des tarifs du professionnel. Vérifiez avec lui les prestations et les prix proposés.
      </p>
      <h2>4. Destinataires et sous-traitants</h2>
      <ul>
        <li>Le professionnel reçoit votre demande et les coordonnées que vous lui communiquez.</li>
        <li>OVH SAS héberge Quottra. Pays du serveur : [À COMPLÉTER].</li>
        <li>Intelligence artificielle : Anthropic fournit Claude et traite les messages transmis pour générer les réponses. Des traitements peuvent avoir lieu hors de l'Espace économique européen, notamment aux États-Unis.</li>
        <li>Resend assure l'envoi des emails de compte, devis et factures, ainsi que la réception des réponses par email. Ses traitements principaux et le stockage des données ont lieu aux États-Unis.</li>
        <li>
          Stripe traite les paiements en ligne des abonnements et, lorsque le professionnel
          propose cette option, ceux des factures via Stripe Connect.
        </li>
        <li>Sentry reçoit les rapports techniques d'erreur lorsque ce suivi est activé. Les événements sont hébergés dans sa région européenne à Francfort, en Allemagne. Certains traitements annexes peuvent avoir lieu aux États-Unis.</li>
      </ul>
      <p>
        Stripe peut traiter les données dans plusieurs pays, dont les États-Unis, selon sa{' '}
        <a href="https://stripe.com/fr/privacy" className="underline">politique de confidentialité</a>.
        Les transferts hors de l'Espace économique européen sont encadrés par les mécanismes
        décrits dans les documents des prestataires, notamment les clauses contractuelles types
        de la Commission européenne et, lorsqu'il s'applique, le cadre de protection des données
        UE–États-Unis. Vous pouvez consulter les garanties publiées par{' '}
        <a href="https://www.anthropic.com/legal" className="underline">Anthropic</a>,{' '}
        <a href="https://resend.com/legal/dpa" className="underline">Resend</a>,{' '}
        <a href="https://stripe.com/fr/privacy" className="underline">Stripe</a> et{' '}
        <a href="https://sentry.io/legal/dpa/" className="underline">Sentry</a>,
        ou demander des précisions à{' '}
        <a href="mailto:support@quottra.fr" className="underline">support@quottra.fr</a>.
      </p>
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
      <p>
        Les factures doivent être conservées pendant dix ans à compter de la clôture de
        l'exercice comptable concerné. Le professionnel reste responsable de cette conservation
        et doit exporter ses documents avant de supprimer son compte. Cette obligation ne
        constitue pas une garantie d'archivage des factures par Quottra après la suppression du compte.
      </p>
      <p>
        Les sauvegardes techniques sont chiffrées et leur rotation est prévue quotidiennement.
        Le délai de rotation configuré par défaut est de quatorze jours à compter de leur création.
        [Délai effectivement appliqué sur le serveur de production À CONFIRMER.]
      </p>
      <h2>6. Cookies</h2>
      <p>
        Le navigateur conserve les informations nécessaires à votre connexion et mémorise
        votre choix de suivi des erreurs pendant six mois. Avec votre accord, le site peut
        transmettre des rapports techniques à Sentry depuis votre navigateur. Vous pouvez
        modifier votre choix à tout moment.
      </p>
      <p>
        <button type="button" className="underline" onClick={resetConsent}>
          Gérer les cookies
        </button>
      </p>
      <h2>7. Vos droits</h2>
      <p>
        Vous disposez des droits d'accès, de rectification, d'effacement, de limitation,
        d'opposition et de portabilité, selon les conditions prévues par le RGPD. Pour votre
        compte professionnel, écrivez à <a href="mailto:support@quottra.fr" className="underline">support@quottra.fr</a>. Pour une demande de devis,
        contactez le professionnel concerné ou écrivez-nous à cette même adresse pour que
        nous lui transmettions votre demande. Vous pouvez déposer une réclamation auprès de la{' '}
        <a href="https://www.cnil.fr/fr/plaintes" className="underline">CNIL</a>.
      </p>
    </LegalLayout>
  );
}

export function Cgu() {
  return (
    <LegalLayout title="Conditions générales d'utilisation et de vente">
      <h2>1. Objet</h2>
      <p>
        Les présentes conditions lient l'éditeur de Quottra, identifié dans les{' '}
        <Link to="/mentions-legales" className="underline">mentions légales</Link>, et le
        professionnel qui souscrit au service pour son activité (« le Client »). Quottra permet
        au Client de recueillir des demandes via un assistant en ligne, de préparer des devis,
        d'émettre des factures et de suivre les paiements. Le Client reste le cocontractant de
        ses propres clients pour les prestations proposées.
      </p>
      <h2>2. Accès et compte</h2>
      <p>
        Le Client garantit l'exactitude des informations fournies, notamment les mentions légales de
        son entreprise (SIRET, assurance décennale, médiateur de la consommation), dont il reste
        seul responsable sur les devis émis.
      </p>
      <h2>3. Prix et facturation</h2>
      <p>
        Les prix des abonnements sont indiqués en euros hors taxes dans la rubrique{' '}
        <a href="/#tarifs" className="underline">Tarifs</a>. Selon la formule choisie, le Client
        est facturé chaque mois ou chaque année. Pour un abonnement annuel, le prix mensuel
        affiché est un équivalent. Stripe traite les paiements en ligne.
      </p>
      <p>
        Échéance de paiement : [À COMPLÉTER]. Conditions d'escompte : [À COMPLÉTER].
        Pénalités de retard : trois fois le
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
        Pour les données de ses prospects et clients traitées dans le chat, les devis et les
        factures, le Client est responsable du
        traitement et Quottra sous-traitant. Quottra s'engage à : ne traiter les données que sur
        instruction documentée du Client ; garantir leur confidentialité et leur sécurité ; ne recourir qu'aux
        sous-traitants listés dans la{' '}
        <Link to="/confidentialite" className="underline">
          politique de confidentialité
        </Link>{' '}
        et informer le Client de tout changement ; l'aider à répondre aux demandes d'exercice de
        droits ; lui notifier toute violation de données dans les meilleurs délais ; supprimer ou
        restituer les données en fin de contrat (RGPD art. 28.3). [À COMPLÉTER : accord de sous-traitance détaillé,
        notamment les mesures de sécurité, les audits et les modalités de restitution.]
      </p>
      <h2>7. Droit applicable</h2>
      <p>Les présentes conditions sont soumises au droit français. En cas de litige, les
        juridictions compétentes sont déterminées selon les règles de droit commun.</p>
    </LegalLayout>
  );
}
