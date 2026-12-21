# Quottra — Contrôles P2 du 21 décembre 2026

## 14 · Widget depuis un autre site

Le site de test local sur localhost et l’API sur 127.0.0.1 ont des origines différentes. Chromium a exécuté les requêtes OPTIONS puis les appels de session, message et devis. Le contrôle automatisé de CORS vérifie aussi que la liste privée des devis ne reçoit pas cette autorisation publique.

| Essai | 375 × 740 | 1 366 × 850 |
| --- | --- | --- |
| Photo, demande de 20 m², devis | 1 080 € TTC | 1 080 € TTC |
| Au quota | Rappel après photo | Rappel après message |
| Démo embarquée | Aucun appel à l’API | Aucun appel à l’API |

Les deux photos de devis sont reliées en base aux bonnes conversations. Les deux rappels donnent deux prospects distincts au motif quota_exceeded. L’IA est simulée. La saisie se bloque au quota, comme sur le chat hébergé. En cas d’échec réseau, le widget indique que l’envoi reste à confirmer et permet un nouvel essai.

## 15 · Démonstration isolée

Le widget avec `data-company="demo"` utilise des réponses locales. Le compte du tableau de bord reste suspendu sur le site public. Le [Compose de démo](../docker-compose.demo.yml) sert au contrôle local de l’API. Il ne publie aucun port et utilise un réseau interne, une base MySQL sur mémoire temporaire et un compte SQL dédié. Le démarrage de l’API réinitialise les exemples dans une transaction. Ne pas y placer de données réelles.

**Essai réalisé sur Docker et MySQL 8.4.** Contrôle réussi au démarrage puis après redémarrage du service API. Réseau interne, IPv6 désactivé et aucune liaison de port sur les deux conteneurs. Les trois scripts montés en lecture seule ont été copiés dans un répertoire temporaire accessible à la machine de test. La machine et les données de test ont été supprimées après vérification.

**Avant réouverture publique**, raccorder une interface dédiée à cette API limitée, vérifier les parcours de lecture dans le navigateur sur la cible et valider les P0. La route publique actuelle reste suspendue.

Depuis la racine du dépôt, sur un moteur Docker de test sans projet homonyme, lancer les commandes suivantes dans le même terminal.

```sh
export DEMO_DB_PASSWORD="$(openssl rand -hex 24)"
export DEMO_SECRET_KEY="$(openssl rand -hex 32)"
docker compose -f docker-compose.demo.yml up -d --build
docker compose -f docker-compose.demo.yml exec -T api python - < backend/scripts/check_demo.py
docker compose -f docker-compose.demo.yml restart api
docker compose -f docker-compose.demo.yml exec -T api python - < backend/scripts/check_demo.py
docker compose -f docker-compose.demo.yml down
unset DEMO_DB_PASSWORD DEMO_SECRET_KEY
```

Attendre la disponibilité de l’API après chaque démarrage. La vérification contrôle la lecture de huit devis et quatre prospects, le refus des écritures, du chat, des paiements et de l’inscription, ainsi que l’absence de route IPv4 par défaut. Un essai local séparé sur MySQL 9.6 a également vérifié la révocation de la session précédente après réinitialisation avec SMTP et connexions externes simulés en échec.

## 16 · Mesures avant et après pagination

Mesure locale avec FastAPI TestClient et MySQL 9.6 sur socket, sans réseau ni compression. Pour chaque volume, un appel de chauffe puis médiane de trois lectures. Chaque devis fictif contient trois lignes. La page affiche dix résultats, ordonnés par date puis identifiant décroissant.

| Volume | Ressource | Liste complète | Page de dix | Médiane complète | Médiane paginée |
| ---: | --- | ---: | ---: | ---: | ---: |
| 100 | Devis | 82 065 o | 8 412 o | 8,7 ms | 4,5 ms |
| 1 000 | Devis | 826 567 o | 8 476 o | 54,6 ms | 6,9 ms |
| 3 000 | Devis | 2 488 567 o | 8 506 o | 227,2 ms | 11,2 ms |
| 100 | Prospects | 16 073 o | 1 729 o | 3,4 ms | 3,3 ms |
| 1 000 | Prospects | 163 674 o | 1 762 o | 11,2 ms | 3,4 ms |
| 3 000 | Prospects | 497 674 o | 1 791 o | 41,7 ms | 4,5 ms |

Les vues Devis et Prospects utilisent les routes paginées. Les compteurs de statut restent globaux et le total TTC suit le filtre. Les routes complètes restent disponibles pour les consommateurs existants, notamment l’accueil, les factures et les graphiques détaillés. Chromium a vérifié la deuxième page sur 25 éléments, la recherche d’un élément hors page et l’ouverture directe du devis DEV-0.

Quatre processus Python ont effectué chacun 25 réservations sur un compteur MySQL partagé limité à 25 sur deux minutes. Le total accepté est de 25 (7, 6, 6, 6), les 75 autres réservations ont été refusées. Ce test local vérifie le partage du compteur. Il ne mesure pas la capacité maximale du serveur de production.
