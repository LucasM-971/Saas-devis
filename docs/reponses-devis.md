# Réponses aux devis par e-mail

Les propriétaires et administrateurs peuvent activer les relances dans Réglages → Relances.
Le suivi des échanges reste disponible même lorsque ces relances sont désactivées.
Vérifier que le suivi des réponses est disponible avant d’envoyer un devis.
Le devis et ses relances utilisent la même adresse de réponse aléatoire sur le domaine de réception.
Les réponses arrivent dans Quottra, sans transfert vers la boîte de l’artisan.
Les anciens e-mails conservent leur adresse de réponse d’origine.

Ouvrir la fiche du devis envoyé puis l’onglet **Échanges**, ou passer par Accueil → Réponses.
Le fil affiche les e-mails du plus récent au plus ancien. Il contient le devis initial, les relances,
les réponses reçues et les messages envoyés depuis cette fiche. Pour les envois antérieurs à la migration
041, seules les dates connues du devis et de sa dernière relance sont reprises.

Choisir **Répondre** ou **Écrire au client**, vérifier l’adresse affichée, modifier l’objet et saisir
le message puis cliquer sur **Envoyer l’e-mail**. L’adresse est celle du client du devis, sans copie.
Une adresse utilisateur vérifiée et le droit d’écriture sont nécessaires. En cas d’échec, le texte
reste dans le formulaire tant que la fiche et l’onglet restent ouverts. **Actualiser** recharge les
messages déjà synchronisés.
Le propriétaire et les membres habilités pour ce document ont accès au texte.
Les pièces jointes ne sont pas importées. Le texte est limité à 15 000 caractères par réponse.
Une réponse interrompt les relances sans changer le statut commercial du devis.
Seuls les messages provenant de l’adresse du client sont retenus. Les notifications automatiques
identifiées comme telles et les échecs d’authentification détectés sont ignorés.

## Notifications du dashboard

La cloche compte les e-mails clients non lus dans l’entreprise active, selon les droits de chacun.
Elle affiche jusqu’à 30 conversations, en donnant la priorité aux messages non lus.
Un clic sur une notification ouvre directement le fil et permet de répondre.
La consultation du fil dans la fiche du devis produit le même effet.
Seuls les messages chargés sont marqués comme lus, indépendamment pour chaque membre.
Les réponses importées avant la mise en place de la cloche sont initialement non lues.

Le dashboard visible vérifie les nouvelles réponses toutes les 30 secondes et au retour sur l’onglet.
Ce délai s’ajoute à celui de la synchronisation Resend. Aucune permission de notification système
n’est nécessaire.

## Exploitation

Activer la réception sur le domaine Resend. Le service dédié lit la liste des e-mails entrants
toutes les deux minutes et ne télécharge que les messages dont l’adresse de destination correspond
à un devis de cette instance. Il n’utilise aucun webhook public.

Configurer uniquement dans le fichier privé du service, avec des droits 600, les deux variables suivantes.

- `QUOTE_REPLY_DOMAIN` désigne le domaine de réception vérifié.
- `RESEND_RECEIVING_KEY` contient une clé Resend dédiée avec accès complet. Ne pas utiliser la clé SMTP limitée à l’envoi.

En local, utiliser `backend/.env.replies.local` et lancer
`docker compose --profile reponses up -d --build backend relances-devis reponses-devis`.
En production, créer une clé distincte dans `backend/.env.replies.prod`, appliquer les migrations
jusqu’à la révision 042 puis activer le profil `reponses` de docker-compose.prod.yml.
Le compte SQL du service doit pouvoir lire les devis, enregistrer les réponses et écrire le journal
ainsi que la dernière synchronisation. Ne jamais partager la clé avec le dashboard.

Contrôler la synchronisation avec `docker compose --profile reponses logs --tail 10 reponses-devis`.
Après cinq minutes sans synchronisation réussie, les relances des devis disposant déjà d’un alias
sont différées. Les nouveaux envois sans alias utilisent la messagerie habituelle.
Au redémarrage, la synchronisation reprend au dernier contrôle réussi avec dix minutes de recouvrement.
Un message déjà enregistré est ignoré grâce à son identifiant Resend.
