# Quottra — Contrôles P0 du 21 décembre 2026

Base locale c86be3d avec correctif de conservation. Aucun déploiement. Ce relevé complète le [plan du 14 décembre](391D5B7E-A8A9-4088-90BE-AA40E65A9011_plan.md).

## Résultats locaux

- Backend sur MySQL 9.6 temporaire limité à un socket local. 668 tests réussis, deux avertissements de dépréciation. Après synchronisation des versions des textes, 20 tests de conformité et d’authentification rejoués avec succès. Sur ce Mac, WeasyPrint nécessite `DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib`. Ruff validé pour E9, F63, F7 et F82.
- Dashboard avec dépendances déjà installées. 139 tests réussis, typage valide, ESLint sans erreur avec 36 avertissements. Build local réussi avec l’URL API du README et sans envoi à Sentry. Avertissement de taille de bundle. Syntaxe des scripts du widget validée.
- Compose de production validé par `docker compose --env-file .env.prod.example -f docker-compose.prod.yml config --no-env-resolution -q`. Moteur Docker indisponible. Ce contrôle ne démarre aucun service et ne vérifie pas les fichiers d’environnement réels.

## Audit du 17 décembre

- C1 — Contrôle d’accès au dossier présent. Tests de transcription, rôles et séparation des entreprises réussis.
- C2 — Ouvert. L’inscription confirme une adresse déjà utilisée par HTTP 409, comportement explicitement choisi le 18 décembre et testé dans test_auth_flow.py. Décider si cette divulgation reste acceptable ou passer à une réponse neutre.
- C3 — Tests de contact réussis, dont le rejet d’un exécutable déguisé et les limites de poids et de nombre.

## Rapprochement des lots A à E

**A — Isolation et reprise.** Garde-fou SQL dans scripts/disposable.py, tests et initialisation exclus de l’image API, dépendances verrouillées, deux fichiers locaux d’environnement en 0600. Connexion et chat de la démo bloqués en production dans le code. Garder la démo suspendue. Vérifier permissions, rôles SQL et images réellement livrées sur la cible.

**B — Comptes.** Version de récupération contrôlée dans auth.py, test de consommation concurrente réussi. audit_service.py revérifie les destinataires après validation de la transaction. Registre aligné sur 8 caractères et 60 minutes. Confirmer cette politique et vérifier en préproduction les courriels et journaux.

**C — Conservation et accès.** Après trois ans sans activité, les conversations et photos sont supprimées, même si le devis reste en base. Les références sont détachées par SET NULL. Test avec devis accepté, refusé, expiré, récent et second passage de purge. Avant déploiement, chiffrer le volume concerné en lecture seule et valider la règle. Vérifier droits sur les archives, sort des factures et clés de lecture de la migration 033. Le filtrage de llm/privacy.py couvre courriels et téléphones reconnaissables. La suppression systématique des noms et adresses dans les textes libres reste à traiter ou à encadrer.

**D — Paiements et fichiers.** Tests locaux réussis pour Stripe Connect simulé, concurrence, exports, imports et limites de chat. Protection des cellules dans services/export_cells.py. Vérifier les événements et les anciennes sessions de paiement sur le compte de test cible avant toute bascule.

**E — Reprise et livraison.** Avec PYTHONPATH=. depuis backend, Alembic a migré une base vierge vers son unique tête c52e3f4a5b79. Sauvegarde avec SELECT et SHOW VIEW, chiffrement age, contrôle par verify_backup.sh et restauration dans une autre base vide. 46 tables restaurées et devis fictif P0-001 retrouvé accepté pour 123,45. Test séparé de données binaires réussi. Une archive tronquée a été rejetée sans SQL en sortie.

Avant ouverture, répéter sur MySQL 8.4 avec une sauvegarde récente sur hôte isolé, chronométrer la reprise et vérifier les documents et champs chiffrés. Confirmer copie hors site, rotation, alertes, HTTPS, ports, tâches quotidiennes, parcours navigateur et procédure de retour arrière. Consigner la révision déployée et le responsable de validation.
