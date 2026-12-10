# Procédure en cas de violation de données

Articles 33 et 34 du RGPD. Une violation est toute perte, fuite, modification ou accès non
autorisé à des données personnelles (ex. : une entreprise voit les devis d'une autre, base
exposée, ordinateur volé avec une sauvegarde, compte administrateur piraté).

## 1. Dans l'heure : contenir

- Couper l'accès en cause (révoquer les sessions : incrémenter `users.token_version`, changer
  `SECRET_KEY` pour révoquer tous les jetons, couper le service si nécessaire).
- Conserver les preuves : logs applicatifs, journal d'audit, logs du reverse proxy.
- Noter l'heure de découverte : le délai de 72 h court à partir de ce moment.

## 2. Sous 24 h : évaluer

Remplir une fiche dans le registre des violations (ci-dessous) :
- quelles données, combien de personnes, quelles entreprises clientes ;
- cause, période concernée ;
- risque pour les personnes (faible / réel / élevé).

## 3. Sous 72 h : notifier

- **Les artisans concernés** (Quottra est leur sous-traitant, art. 33.2) : « dans les meilleurs
  délais », par email au propriétaire de chaque entreprise, avec les éléments de la fiche.
- **La CNIL** pour les données dont Quottra est responsable (comptes artisans), sauf risque
  improbable : téléservice notifications.cnil.fr.
- **Les personnes concernées** si le risque est élevé (art. 34) — pour les particuliers, en
  accord avec l'artisan responsable.

## 4. Après : corriger et documenter

- Correctif, test de non-régression, revue des accès.
- Compléter la fiche (mesures prises), même si aucune notification n'était requise.

## Registre des violations

| Date découverte | Description | Données / personnes | Risque | Notifié (CNIL / clients / personnes) | Mesures |
|---|---|---|---|---|---|
| | | | | | |

Contacts : responsable [À COMPLÉTER] — suppléant [À COMPLÉTER].
