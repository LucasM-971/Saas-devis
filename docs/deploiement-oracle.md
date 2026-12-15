# Déploiement sur Oracle Cloud Always Free

Coût : 0 € (hors nom de domaine, environ 10 €/an).

## 1. Créer la VM

1. Créer un compte sur cloud.oracle.com (région **Frankfurt** ou **Paris**).
2. Compute → Instances → Create :
   - Image : **Ubuntu 24.04**
   - Shape : **VM.Standard.A1.Flex** (Ampere ARM), 4 OCPU / 24 Go (gratuit)
   - Ajouter ta clé SSH publique
   - Si « Out of capacity » : réessayer plus tard ou prendre 2 OCPU / 12 Go.
3. Networking → VCN → Security List → ajouter des règles d'entrée :
   TCP **80** et **443**, et UDP **443**, depuis `0.0.0.0/0`.

## 2. Préparer le serveur

```bash
ssh ubuntu@IP_DE_LA_VM
```

```bash
# Ubuntu d'Oracle bloque tout via iptables en plus de la Security List
sudo iptables -I INPUT 6 -p tcp -m multiport --dports 80,443 -j ACCEPT
sudo iptables -I INPUT 6 -p udp --dport 443 -j ACCEPT
sudo netfilter-persistent save

# Docker
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu && newgrp docker
```

## 3. DNS (Cloudflare, gratuit)

Ajouter ton domaine sur Cloudflare puis créer 3 enregistrements **A** vers l'IP de la VM :
`@`, `api`, `cdn` (plus `www` si tu veux).
**Proxy désactivé (nuage gris)** au début, pour que Caddy obtienne les certificats.

## 4. E-mails (Brevo)

1. Créer un compte Brevo → Expéditeurs & domaines → **Authentifier le domaine**.
2. Copier les enregistrements DKIM/SPF/DMARC proposés dans Cloudflare DNS.
3. Créer les identifiants SMTP pour l’API et les relances, puis les inscrire dans leurs fichiers respectifs.

## 5. Déployer

```bash
git clone <ton-repo> quotra && cd quotra
```

Créer les six fichiers d’environnement sous `backend/` à partir des blocs
de `.env.prod.example`. Leur attribuer le mode `0600`. Après avoir démarré
MySQL pour la première fois, provisionner des comptes distincts sur
`devis_ai`. Sur une instance existante, créer ces comptes avant la bascule.

| Service | Variables de connexion | Droits MySQL |
|---|---|---|
| API | `.env.prod` | `SELECT, INSERT, UPDATE, DELETE` |
| Relances et purge | `.env.relances.prod` | `SELECT, INSERT, UPDATE, DELETE` |
| Migrations | `.env.migrations.prod` | DDL et DML sur le schéma `devis_ai` uniquement |
| Sauvegarde | `.env.backup.prod` | Lecture et inspection des vues, déclencheurs et routines du schéma |
| MySQL | `.env.db.prod` | Compte d’initialisation MySQL et nom du schéma |
| Caddy | `.env.caddy.prod` | Domaine public uniquement |

Si tu modifies `DAILY_QUOTE_EMAILS_PER_COMPANY` (100 par défaut), reporte la même
valeur dans les fichiers de l’API et des relances. Les deux services partagent
le compteur MySQL. La clé de signature `SECRET_KEY` reste réservée à l’API.
La limite d’appels IA simultanés est de 2 par entreprise et de 8 au total par
défaut. Les répliques de l’API doivent utiliser le même serveur MySQL pour
partager les verrous et les compteurs.

Générer les secrets : `openssl rand -hex 32`.

Construire le dashboard (sur ton Mac ou sur la VM avec Node 20+) :

```bash
cd dashboard && npm ci && VITE_API_URL=https://api.votre-domaine.fr npm run build && cd ..
```

Si tu le construis sur ton Mac, copie `dashboard/dist` vers la VM (`scp -r`).

```bash
docker compose -f docker-compose.prod.yml up -d --wait db
docker compose -f docker-compose.prod.yml build backend
docker compose -f docker-compose.prod.yml run --rm migrations
docker compose -f docker-compose.prod.yml up -d --wait
docker compose -f docker-compose.prod.yml logs -f caddy backend
```

Vérifier : `https://api.votre-domaine.fr/health`, puis `https://votre-domaine.fr`.

## 6. Widget

Le widget est servi tel quel depuis `cdn.<DOMAIN>` :

```html
<script type="module" src="https://cdn.votre-domaine.fr/embed.js"
        data-api="https://api.votre-domaine.fr" ...></script>
```

## 7. Mises à jour

```bash
git pull
docker compose -f docker-compose.prod.yml build backend
docker compose -f docker-compose.prod.yml run --rm migrations
docker compose -f docker-compose.prod.yml up -d --wait
```

Si le `Caddyfile` ou `backend/scripts/backup_mysql.sh` a changé, redémarrer les
conteneurs qui les montent (sinon ils gardent l'ancienne version du fichier) :

```bash
docker compose -f docker-compose.prod.yml restart caddy backup
```

Le dashboard est servi avec une CSP stricte (`Content-Security-Policy` dans le
`Caddyfile`). Tout nouveau service tiers chargé par le navigateur (paiement, mesure
d'audience, polices ou images externes) doit y être ajouté, sinon le navigateur le
bloque : l'erreur apparaît dans la console.

## 8. Déploiement automatique (GitHub Actions, optionnel)

Le workflow CD vérifie que le SHA correspond à la tête de la branche cible et
à un push validé par la CI. Pour la production, la promotion depuis `main`
est également reconnue. Chaque déploiement prépare un dossier `releases/`
contenant le dashboard, le widget, Caddy et la configuration. L’image backend
est sélectionnée par son empreinte OCI. Si une vérification échoue après le
démarrage, le script réactive la version précédente. Les migrations déjà
appliquées doivent rester compatibles avec la version précédente de l’API.

Configurer `VITE_API_URL` et, pour le staging, `VITE_STAGING_API_URL` dans les
variables du dépôt. Configurer les secrets `DEPLOY_HOST`, `DEPLOY_USER`,
`DEPLOY_SSH_KEY`, `DEPLOY_PATH` et `DEPLOY_KNOWN_HOSTS` dans les
environnements GitHub `production` et `staging`. Cette dernière valeur doit
contenir une entrée `known_hosts` vérifiée depuis la console du serveur ou
une autre source de confiance. Restreindre les branches et les validations
dans chaque environnement GitHub. Les déclenchements manuels sont réservés
à `main` ou à la branche de destination. Restreindre l’environnement
`production` à `main` et `prod`, et `staging` à `main` et `staging` si utilisé.
Le workflow `workflow_run` s’exécute depuis la branche par défaut. Protéger
`main` par revue et contrôles CI obligatoires et limiter les mises à jour de
`prod` à la promotion autorisée. Vérifier que la promotion fonctionne après
activation des règles, avant la prochaine livraison.

Placer les six fichiers de service sous `DEPLOY_PATH/backend` avant la
première mise à jour par CD. Le lien `current` pointe sur la dernière version
validée. Conserver au minimum cette version et la précédente. Le passage au CD
se fait sur les artefacts versionnés, via le workflow, avec les volumes Compose
existants. Le dossier de projet Compose reste `DEPLOY_PATH`.

## Sauvegardes hors serveur

Générer une identité avec `age-keygen` sur l’hôte isolé. Conserver la clé privée
dans un coffre indépendant et ne fournir au serveur que le destinataire public
`BACKUP_AGE_RECIPIENT`. Le dump utilise SELECT et SHOW VIEW sans tablespaces,
GTID exportés, routines ni déclencheurs. Inventorier ces objets avant activation.
Si la cible en contient, suspendre la bascule et adapter la sauvegarde.

Transférer les fichiers `devis_ai-*.sql.gz.age` sur un stockage indépendant.
Alerter sur arrêt, redémarrage ou état unhealthy du service et sur l’âge de la
copie distante. Le seuil local proposé de 1 560 minutes reste à valider.
Configurer séparément le transfert et la supervision distante.

Sur une cible vierge isolée, placer TMPDIR sur un volume chiffré puis exécuter
`BACKUP_IDENTITY=/coffre/identite backend/scripts/verify_backup.sh copie.age > reprise.sql`.
N’importer le fichier qu’après succès complet. Comparer les lignes et empreintes
des documents, puis vérifier leur lecture avec les clés applicatives restaurées.
Pour les anciennes copies CBC, conserver le lecteur OpenSSL hors ligne dans
l’ancienne révision bcec3a4 et vérifier une empreinte de confiance indépendante.
Ne jamais envoyer le flux déchiffré directement à MySQL.

## Mise à niveau des accès et documents

- Renseigner `SUPERADMIN_USER_IDS` avec les identifiants internes des comptes
  provisionnés et vérifiés. Les titulaires se reconnectent après activation de
  l’A2F. L’ancienne variable `SUPERADMIN_EMAILS` n’accorde plus d’accès.
- La migration `026` transforme les anciens liens de devis encore ouverts en
  empreintes à durée limitée et efface les jetons en clair. Les liens encore
  valides avec un PDF d’origine et un e-mail client passent par le parcours de
  code. Pour un ancien lien sans e-mail associé ou sans PDF, créer un nouveau
  lien depuis le dashboard. Si le client n’a pas d’e-mail associé, transmettre
  le code séparément du lien. Les deux versions sont archivées séparément pour
  les nouvelles acceptations. Pour les anciennes, la migration conserve le PDF
  existant. Si l’ancienne génération l’avait remplacé, chercher l’original
  dans l’e-mail d’envoi ou les sauvegardes.
- Demander aux propriétaires d’archiver le PDF original de leurs factures
  historiques via **Factures → Archiver le PDF original**. Le PDF demeure
  inchangé lors des téléchargements et envois. Les relances reprennent une fois
  l’original archivé. Les nouvelles factures sont archivées dès leur émission.
- Examiner la rétention des anciens journaux et de Sentry. Révoquer les liens
  encore actifs concernés par une exposition. Le formatage actuel des
  journaux ne retire pas les valeurs des données déjà exportées.
- Faire une sauvegarde avant migration et éviter d’exécuter un downgrade
  Alembic après l’émission de nouveaux documents, car il retire leurs colonnes
  d’archivage. Un retour à l’image applicative précédente conserve ces colonnes
  mais réintroduit ses anciens parcours.
