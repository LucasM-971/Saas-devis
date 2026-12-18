# Console plateforme

Ouvrir `/dashboard/admin` après validation de l’e-mail, activation de l’authentification à deux facteurs dans Paramètres → Profil et reconnexion avec le code. L’identifiant du compte doit figurer dans `SUPERADMIN_USER_IDS` sur le serveur de cet environnement. Vérifier l’identifiant sur chaque base avant de le configurer. Après expiration de la session privilégiée, se reconnecter.

## Clôturer un mois

1. Dans Comptabilité, sélectionner l’année puis saisir une écriture par mouvement réel en euros. Utiliser une catégorie stable et la référence du justificatif. Pour un versement net de commissions, éviter de cumuler le versement net et les recettes brutes.
2. Choisir le mois et vider la recherche pour obtenir tous les mouvements. Les totaux reflètent les filtres et excluent les annulations. Le solde est la différence entre recettes et dépenses TTC sur la sélection. Il ne comprend aucun solde initial.
3. Vérifier les montants avec les relevés. En cas d’erreur, annuler puis ressaisir. Le journal conserve la ligne initiale.
4. Exporter le CSV et conserver les justificatifs séparément. Le fichier contient toutes les pages filtrées. Pour refaire les totaux, retenir les lignes validées et soustraire les dépenses. Les montants HT sont calculés par différence entre TTC et TVA saisie.

Le journal est partagé entre les superadministrateurs. Les sources sont la saisie manuelle, les échéances programmées, les imports CSV et les événements Stripe. Les montants de TVA sont indicatifs et aucune déclaration ni écriture en partie double n’est générée.

## Lire les statistiques

Les inscriptions comptent les entreprises créées. Chaque autre série compte les enregistrements créés dans le mois, toutes entreprises confondues, selon les dates de la base en UTC. Les factures incluent les avoirs. Les suppressions peuvent modifier les séries passées. Le MRR de la synthèse est une estimation aux tarifs mensuels des abonnements actifs. Les factures et encaissements de l’explorateur appartiennent aux entreprises clientes.

## Déploiement

Appliquer la migration Alembic 048 (après 047) avec le backend avant de publier le dashboard. Inclure la table `platform_entries` dans les sauvegardes. Elle conserve les montants en centimes et les dates et auteurs de création et d’annulation.

## Démarrage local

Sur http://localhost:5173/login, choisir « Accès dev (Atelier Dupont) » puis ouvrir http://localhost:5173/dashboard/admin. Sur cette machine, `LOCAL_DEV_ADMIN_ID` dans backend/.env correspond à l’identifiant vérifié de lucas@atelier-dupont.fr. La dérogation locale exige une session, cet identifiant et cette adresse, un hôte local et l’environnement dev. Pour la retirer, supprimer la variable et recréer le backend. Conserver les ports Docker sur 127.0.0.1 et ne pas exposer cette instance via un tunnel. Le compte dev utilise des identifiants de test connus. Utiliser uniquement des données fictives en dev.

## Automatisation

- **Stripe** — Sur le webhook de facturation signé `/api/v1/billing/webhook`, ajouter `invoice.payment_succeeded`, `charge.refunded` et `refund.updated` aux événements d’abonnement. Les clés locales ne garantissent pas la livraison. Pour le développement, utiliser un relais Stripe de test et le secret de signature correspondant. Seuls les abonnements en EUR rattachables à une entreprise sont comptés. Pas de reprise historique. Les remboursements réussis sont des sorties avec TVA au prorata. Vérifier séparément les avoirs, paiements fractionnés, frais et écarts de TVA.
- **Banque** — Fichier UTF-8 limité à 1 Mio et 1 000 lignes. Colonnes Date, Libellé, Montant signé en euros, Référence facultative. Une référence bancaire stable distingue deux paiements identiques le même jour. Les catégories sont proposées à partir du libellé. Vérifier la TVA qui vaut zéro par défaut. Les doublons exacts restent bloqués même après annulation. Les rapprochements possibles et virements Stripe sont décochés par défaut. Pour éviter les doublons, programmer les charges avant l’import et exclure les virements de règlement Stripe déjà comptabilisés en brut.
- **Coûts** — Créer une règle par dépense fixe, avec une date de début et une fin facultative. Les échéances sont inscrites automatiquement dans le journal dès leur date, sans confirmation du débit par la banque. Le traitement tourne toutes les heures dans le service local platform-costs et quotidiennement dans la tâche de production. Vérifier les prix variables sur facture avant de les importer. Arrêter une règle conserve son historique.
- **Pièces** — Chaque écriture accepte un PDF, PNG ou JPEG de 4 Mio maximum, conservé dans la base et téléchargeable par les administrateurs. Sauvegarder aussi les tables platform_cost_rules, platform_finance_settings et platform_subscription_changes.

## Pilotage

Le solde initial précède la première écriture. L’objectif mensuel TTC est commun à toutes les périodes. La projection part du solde courant, déduit les échéances restantes du mois puis utilise sur six mois le MRR estimé actuel, les charges programmées et la moyenne des autres dépenses des trois derniers mois calendaires complets. Elle ne modélise ni saisonnalité ni variations de clients.

La marge par entreprise est la différence HT entre ses recettes et ses dépenses affectées, avant charges communes. Les conversions comptent les inscrits d’un mois ayant été observés actifs à ce jour. Les pertes comptent les abonnés présents en début de mois ayant quitté l’abonnement durant ce mois, une seule fois. Un simple retard de paiement ne suffit pas. L’historique commence avec les abonnés actifs à la migration et dépend ensuite des événements reçus. Une suppression d’entreprise retire son historique et détache ses écritures.

## Relais Stripe de développement

Depuis le dossier backend, lancer `.venv/bin/python -m scripts.stripe_local` avec Stripe CLI et Docker disponibles. Vérifier auparavant qu’aucun autre relais n’est actif. La commande exige une clé de test. Elle conserve le secret local dans le fichier .env ignoré par Git et recrée le backend au premier démarrage si nécessaire. Elle écoute les événements de facturation et les transmet au port local 8000. Garder ce processus actif pendant les essais, puis l’arrêter avec Ctrl+C. Ce relais est indépendant de Docker et doit être relancé après redémarrage du Mac. Ne jamais publier les secrets affichés par Stripe CLI.

## Coûts IA par entreprise

Après application de la migration 049, ouvrir [Coûts IA dans Docker OrbStack](https://dashboard.saas-devis.orb.local/dashboard/admin?section=ai) ou [la version localhost](http://localhost:5173/dashboard/admin?section=ai). En développement, le bouton Accès dev utilise le même compte sur ces deux hôtes. La dérogation ne fonctionne pas en production.

Les compteurs sont lus après chaque réponse du fournisseur, avant analyse du texte. Ils couvrent le chat, les extractions et imports de devis, le widget et les deux étapes de l’assistant. Une réponse du cache local ne déclenche aucun appel. Les appels sans réponse exploitable du fournisseur, les tentatives internes du SDK et les usages antérieurs à la migration ne sont pas reconstitués. Le suivi stocke les quantités, le modèle, la fonctionnalité, l’entreprise, l’heure UTC, le coût et la date du cours, sans message ni document.

La marge affichée part des recettes HT affectées à l’entreprise pour la période. Elle déduit ses charges HT hors catégorie IA et le coût calculé des appels. Classer les factures de tokens dans la catégorie exacte « IA » afin de leur substituer la consommation estimée. Les frais communs et les coûts locaux de calcul restent à répartir. Le journal conserve les montants réellement comptabilisés.

Les tarifs standard en USD par million de tokens sont dans `app/services/ai_meter.py`. Vérifier les prix à chaque changement de modèle ou de contrat auprès de [Claude](https://platform.claude.com/docs/en/models/haiku-5-5/overview), [Gemini](https://ai.google.dev/gemini-api/docs/pricing) et [Mistral](https://docs.mistral.ai/models/mistral-small-4-0-26-03/). Ollama est traité comme local sans frais d’API. Les remises et crédits éventuels ne sont pas intégrés. Le service platform-costs récupère le [cours BCE](https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml). En cas de panne, le dernier cours disponible est conservé. Sans prix ou sans cours, la mesure reste signalée comme incomplète. Les coûts historiques sont figés au moment de la mesure. Inclure platform_ai_usage et platform_usd_rates dans les sauvegardes.

## Alertes et plafonds IA

La migration 050 ajoute les réglages, les destinataires et l’historique d’envoi. Ouvrir [Alertes IA dans Docker](https://dashboard.saas-devis.orb.local/dashboard/admin?section=limits) ou [sur localhost](http://localhost:5173/dashboard/admin?section=limits). Le panneau se met à jour chaque minute. Les alertes sont également visibles dans la vue d’ensemble.

Les budgets de départ par entreprise sont de 1 € pour Gratuit, 5 € pour Essentiel et 10 € pour Pro. Par défaut, avertissement à 80 %, alerte critique à 100 %, aucune limite mensuelle de tokens et aucun blocage mensuel. Les protections quotidiennes existantes restent en vigueur.

1. Dans la carte de l’offre, indiquer un budget mensuel en euros, un nombre de tokens ou les deux. Vider un champ désactive le plafond correspondant. Les tokens incluent entrée, sortie, lecture et écriture du cache fournisseur.
2. Choisir le pourcentage de préalerte et activer ou désactiver l’alerte de perte. Enregistrer chaque offre séparément. Les réglages s’appliquent aux entreprises de cette offre dès le prochain contrôle. Une entreprise changeant d’offre conserve la consommation du mois. Pour une offre couvrant plusieurs sociétés, chaque société utilise les seuils de son propre plan enregistré.
3. Le blocage facultatif s’applique quand le premier des plafonds est atteint. Chaque nouvelle demande IA est alors refusée (HTTP 429, code 12429). Les fonctions hors IA restent accessibles. Augmenter le plafond, le retirer ou désactiver le blocage permet de reprendre. Le décompte repart le premier jour du mois à minuit UTC.
4. Si le blocage est actif, un seul traitement IA simultané est accepté par entreprise. Un appel déjà commencé peut dépasser le plafond car le fournisseur communique les quantités après la réponse. Les montants ne sont pas garantis en cas de compteurs manquants ou de prix indisponible. Les alertes utilisent les valeurs mesurées disponibles.
5. Les pertes sont évaluées sur le mois en cours à partir de la marge directe HT décrite dans Coûts IA. Les encaissements tardifs ou annuels peuvent fausser cette lecture. Une dépense sans recette affectée fait l’objet d’un avertissement distinct. La rentabilité ne bloque jamais les appels.
6. L’envoi par e-mail est facultatif. Un superadministrateur vérifié avec double authentification peut l’activer pour sa propre adresse si SMTP est configuré. Le compte dev n’envoie pas d’e-mail. Le serveur vérifie les alertes actives toutes les quinze minutes et mémorise les motifs envoyés par entreprise, destinataire et mois. Le résumé affiche jusqu’à 50 lignes et renvoie à la console. L’alerte de préseuil et celle du plafond atteint sont deux motifs différents.
