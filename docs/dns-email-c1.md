# DNS : arrêter l'usurpation de `@quottra.fr` (constat C1, audit du 17/12/2026)

## État relevé le 17/12/2026

| Nom | Type | Valeur actuelle |
|---|---|---|
| `quottra.fr` | TXT (SPF) | **absent** |
| `_dmarc.quottra.fr` | TXT | `v=DMARC1; p=none;` |
| `send.quottra.fr` | TXT | `v=spf1 include:_spf.forge.rmta.net ~all` (Resend, enveloppe) |
| `resend._domainkey.quottra.fr` | TXT | clé DKIM Resend présente |
| `quottra.fr` | MX | Resend (réception) |
| `quottra.fr` | CAA | **absent** |

Le seul expéditeur connu est Resend (`EMAIL_FROM = no-reply@quottra.fr`). Son
enveloppe passe par `send.quottra.fr`, et il signe en DKIM avec `d=quottra.fr` :
DMARC est donc aligné par DKIM. Rien n'envoie avec une enveloppe sur l'apex.

> Avant l'étape 1 : vérifier qu'aucun autre outil n'envoie en `@quottra.fr`
> (boîte Gmail/Outlook « envoyer en tant que », outil de facturation, CRM…).
> Si c'est le cas, ajouter son `include:` au SPF de l'apex au lieu de `-all` seul.

## Étape 1 (maintenant)

| Nom | Type | Valeur |
|---|---|---|
| `quottra.fr` | TXT | `v=spf1 -all` |
| `_dmarc.quottra.fr` | TXT | `v=DMARC1; p=quarantine; pct=100; adkim=r; aspf=r; rua=mailto:dmarc@quottra.fr` |
| `quottra.fr` | CAA | `0 issue "letsencrypt.org"` |
| `quottra.fr` | CAA | `0 iodef "mailto:support@quottra.fr"` |

- Remplacer l'enregistrement DMARC existant, ne pas en ajouter un second.
- `dmarc@quottra.fr` doit exister (alias vers une boîte lue), sinon mettre une
  autre adresse du domaine, ou un service d'analyse DMARC.
- CAA : `issue "letsencrypt.org"` couvre aussi les sous-domaines (`api`, `cdn`,
  `www`) tant qu'ils n'ont pas leur propre CAA.

## Étape 2 (après 2 à 4 semaines de rapports `rua=` sans échec légitime)

| Nom | Type | Valeur |
|---|---|---|
| `_dmarc.quottra.fr` | TXT | `v=DMARC1; p=reject; adkim=r; aspf=r; rua=mailto:dmarc@quottra.fr` |

## Vérifier

```bash
dig +short TXT quottra.fr
dig +short TXT _dmarc.quottra.fr
dig +short CAA quottra.fr
```

Puis envoyer un e-mail de devis réel vers une boîte Gmail et vérifier, dans
« Afficher l'original », `SPF: PASS`, `DKIM: PASS` et `DMARC: PASS`.

## HSTS preload (C6, facultatif)

Pour s'inscrire sur hstspreload.org, l'en-tête doit devenir
`max-age=63072000; includeSubDomains; preload` (Caddyfile, bloc `securite`).
C'est difficile à annuler : tous les sous-domaines devront rester en HTTPS
pendant des mois. À décider à part.
