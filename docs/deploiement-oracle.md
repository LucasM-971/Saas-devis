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
3. SMTP & API → générer une clé SMTP → la mettre dans `.env.prod`.

## 5. Déployer

```bash
git clone <ton-repo> quotra && cd quotra
cp .env.prod.example backend/.env.prod
nano backend/.env.prod   # remplir DOMAIN, mots de passe, SECRET_KEY, Brevo…
```

Générer les secrets : `openssl rand -hex 32`.

Construire le dashboard (sur ton Mac ou sur la VM avec Node 20+) :

```bash
cd dashboard && npm ci && VITE_API_URL=https://api.votre-domaine.fr npm run build && cd ..
```

Si tu le construis sur ton Mac, copie `dashboard/dist` vers la VM (`scp -r`).

```bash
docker compose -f docker-compose.prod.yml up -d --build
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
docker compose -f docker-compose.prod.yml up -d --build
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

À chaque push sur `staging` ou `prod` dont la CI passe, le workflow `CD` :

- publie l'image du backend sur GHCR et construit le dashboard ;
- envoie au serveur le dashboard, le widget, le `Caddyfile`, `docker-compose.prod.yml`
  et le script de sauvegarde ;
- relance les conteneurs, recharge Caddy et vérifie `/health`.

À configurer dans GitHub (Settings → Secrets and variables → Actions) :

- variable de dépôt `VITE_API_URL` = `https://api.votre-domaine.fr` (sans elle, le build
  échoue) ;
- secrets `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY` (clé privée dédiée au
  déploiement, sa clé publique dans `~/.ssh/authorized_keys` du serveur) et
  `DEPLOY_PATH` (dossier sur le serveur), au niveau du dépôt ou des environnements
  `production` et `staging` ;
- variable optionnelle `HEALTHCHECK_URL` = `https://api.votre-domaine.fr/health`.

Sur le serveur, le dossier `DEPLOY_PATH` n'a besoin que de `backend/.env.prod` : le CD
apporte le reste. Avec le CD, ne fais plus de `git pull` sur le serveur, les deux
méthodes écrivent les mêmes fichiers.

## Sauvegardes hors serveur

Les dumps chiffrés sont dans `./backups`. Les copier régulièrement ailleurs
(Cloudflare R2 ou Backblaze B2, 10 Go gratuits) avec `rclone`.
