# Registre des traitements — Quottra

Registre tenu au titre de l'article 30 du RGPD. À relire et compléter (champs `[À COMPLÉTER]`),
puis à mettre à jour à chaque nouveau traitement, sous-traitant ou changement de durée.

Dernière mise à jour : 2026-12-02.

## Identité

- Responsable de traitement / sous-traitant : [raison sociale, adresse, SIREN — À COMPLÉTER]
- Contact RGPD : [email — À COMPLÉTER] — DPO : [désigné ou non — À COMPLÉTER]

## Partie A — Traitements dont Quottra est responsable (art. 30.1)

### A1. Gestion des comptes clients (artisans)

| | |
|---|---|
| Finalité | Création et gestion des comptes, authentification, support |
| Base légale | Exécution du contrat (art. 6.1.b) |
| Personnes | Utilisateurs professionnels et membres invités |
| Données | Email, nom, prénom, mot de passe haché (Argon2id, anciens hachages bcrypt), rôle, préférences, version et date d'acceptation des CGU |
| Destinataires | Équipe Quottra ; hébergeur ; prestataire email |
| Durée | Durée du contrat ; suppression à la demande (Réglages › Données) |
| Sécurité | Voir section C |

### A2. Journal de sécurité (audit)

| | |
|---|---|
| Finalité | Traçabilité des actions sur les comptes, détection d'abus |
| Base légale | Intérêt légitime (sécurité, art. 6.1.f) |
| Données | Auteur, action, cible, date |
| Durée | 12 mois (purge automatique `scripts/purge_donnees.py`) ; nom de l'auteur anonymisé à la suppression de son compte |

### A3. Prospection commerciale B2B de Quottra

[À COMPLÉTER si des emails commerciaux sont envoyés aux artisans — sinon supprimer.]

## Partie B — Traitements réalisés pour le compte des artisans (art. 30.2, sous-traitant)

### B1. Chat de qualification et devis des particuliers

| | |
|---|---|
| Responsable | Chaque artisan client |
| Catégories de traitement | Conversation avec un assistant IA, extraction des coordonnées, génération et envoi du devis |
| Personnes | Particuliers et professionnels demandant un devis |
| Données | Messages, prénom, nom, email et/ou téléphone, code postal, adresse, description des travaux |
| Sous-traitants ultérieurs | Voir tableau ci-dessous |
| Transferts hors UE | Fournisseur d'IA [Anthropic, États-Unis — garantie DPF/CCT À CONFIRMER] ; Sentry si activé |
| Durées | Conversation sans suite : 30 jours ; prospects et devis non acceptés : 3 ans ; devis acceptés : 10 ans (`app/services/retention.py`) |

## Sous-traitants ultérieurs

| Sous-traitant | Rôle | Localisation | Garantie |
|---|---|---|---|
| [Hébergeur — À COMPLÉTER] | Serveur, base de données, sauvegardes | [pays] | Contrat art. 28 |
| Anthropic PBC (par défaut) | Modèle de langage (chat) | États-Unis | [DPF / CCT — À CONFIRMER] ; pas d'entraînement sur les données |
| Mistral AI (option) | Modèle de langage | France | Contrat art. 28 |
| Google Gemini (option) | Modèle de langage | États-Unis | [DPF / CCT] |
| Resend (ou autre SMTP — À CONFIRMER) | Envoi des emails | [pays] | [À CONFIRMER] |
| Sentry (si `SENTRY_DSN` / `VITE_SENTRY_DSN`) | Suivi des erreurs de l’API et du dashboard | UE (de.sentry.io, Francfort) | Les requêtes, URL et historiques de navigation sont retirés des rapports. Le dashboard exclut les pages ouvertes par un lien à jeton. L’enregistrement de sessions est désactivé. |

## C. Mesures de sécurité (art. 32)

- Mots de passe : 15 caractères minimum dont un caractère spécial, hachage Argon2id avec mise à niveau des anciens hachages bcrypt, blocage 15 min après 5 échecs. Les sessions durent par défaut 60 minutes. Les exports et suppressions exigent une authentification datant de moins de 30 minutes par défaut.
- Sessions : jeton de 12 h, révocable (réinitialisation du mot de passe, « déconnecter partout »).
- Cloisonnement des données par entreprise (`company_id`), testé (`tests/test_isolation_entreprises.py`).
- HTTPS (reverse proxy), en-têtes de sécurité, CORS limité au dashboard hors chat public.
- Sauvegardes quotidiennes chiffrées AES-256, rotation 14 jours ; copie hors site [À METTRE EN PLACE].
- Emails réels uniquement en production (mode console interdit).
- Purge automatique quotidienne des données échues.
