# Pilote Quottra — Carnet de terrain

## 07 · Choisir un métier et préparer les tarifs

La peinture sert d’exemple dans les tests. Les prix et taux des scénarios sont fictifs. Aucun entretien ou tarif réel n’est attesté ici.

Pour chaque entretien, attribuer un code à l’artisan et relever les réponses suivantes sur un devis simple et un cas difficile.

1. Quelles informations avez-vous demandées avant de donner un prix ?
2. Quelles réponses permettent un devis à distance et lesquelles imposent une visite ?
3. Quelles unités utilisez-vous, avec quels minima, forfaits et frais de déplacement ?
4. Quelles informations déterminent la zone, le taux de TVA et les exceptions ?
5. En lisant le brouillon, quel poste corrigeriez-vous en premier ? Quel montant attendiez-vous ?

Après trois entretiens, comparer les questions communes, les unités et les cas à orienter vers un rappel. Après dix, faire valider l’ordre des questions et les tarifs par un artisan. Rejouer au moins un petit chantier, un chantier courant et un cas hors zone. Reporter les écarts dans une copie de la [grille](pilote-grille.csv).

## 08 et 09 · Chat hébergé

Essai local sur Chromium, fenêtre de 375 × 780 px, API réelle et IA simulée. La saisie libre a produit un devis de 20 m² à 45 € HT, soit 900 € HT et 1 080 € TTC. Les anciens boutons sont désactivés. Le formulaire de rappel du second compte a créé un seul prospect et laissé le compteur à 50 devis. Après correction du motif, le test API rejoue la même demande sans nouvelle extraction et vérifie les coordonnées et le motif quota_exceeded.

## 10 · Vérifier un dossier commercial

- Tests locaux sur l’import de documents, la franchise et la TVA. En cas de taux multiples ambigus, l’import laisse le taux global vide. Vérifier les lignes avec l’artisan avant envoi.
- Le test de PDF contrôle le logo, le total et chacun des 60 postes sur plusieurs pages. Inspecter le rendu d’un modèle réel avec les libellés les plus longs.
- Le test de réponse utilise un courriel simulé. Le test de rapprochement suit le devis accepté jusqu’au règlement. Le CSV doit indiquer 1 080 € HT, 216 € de TVA et 1 296 € encaissés. Les journaux de vente et de banque du FEC doivent chacun équilibrer 1 296 € au débit et au crédit.
- Sur une boîte de test dédiée, confirmer réception, pièce jointe et arrêt des relances après réponse. Rejouer le refus sur un dossier distinct.

## 11 · Évaluer la qualification

Depuis backend, avec une base MySQL de test jetable configurée comme dans la CI, lancer `python -m pytest -m eval tests/test_pilot_eval.py -q`. Les dix cas vérifient le chiffrage après extraction simulée, y compris les décimales, la franchise, la TVA du chantier et la zone. Ils ne mesurent pas la précision du modèle.

Pour 10 à 15 conversations réelles anonymisées, conserver séparément un identifiant de cas, les tours expurgés, la prestation attendue, les quantités, le taux validé et la décision devis ou rappel. Ôter noms, coordonnées, adresses et identifiants avant revue. Comparer les résultats à la décision de l’artisan et noter les erreurs par champ. Conserver les données de terrain hors du dépôt.

## 12 · Mesurer sur deux semaines

Faire une copie du [modèle d’avis](pilote-avis.csv) par entreprise et période, hors du dépôt. Une ligne par référence, avec OK si le premier brouillon était envoyable tel quel, KO sinon. Laisser les dossiers sans retour hors du fichier. Utiliser un motif court comme quantité, tarif, TVA ou prestation, sans donnée client.

Depuis backend, remplacer le nom et le chemin par ceux de l’entreprise suivie.

```sh
python -m scripts.pilot_metrics --company atelier-exemple --days 14 --avis /chemin/avis.csv
```

À J+7 puis J+14, conserver la date, la période et les effectifs. La fenêtre glisse avec la date d’exécution. Le script refuse les références hors période ou en double.

| Indicateur | Calcul | Cible |
| --- | --- | --- |
| Conversations terminées | Terminées parmi les conversations terminées ou abandonnées | ≥ 30 % |
| Brouillons envoyables | OK parmi les avis reçus, à lire avec le nombre d’avis sur le total des devis | ≥ 50 % |
| Délai | Médiane entre ouverture du chat et création du devis, avec le 90e percentile en complément | < 5 min |

Sans avis, le résultat reste indéterminé. Les envois sans modification sont un indicateur séparé. À chaque point, examiner les trois principaux motifs de correction et choisir une amélioration à retester.

## 13 · Valider Stripe avant ouverture payante

Les tests locaux simulent les prestataires. En mode test Stripe, suivre un abonnement du paiement initial à l’impayé puis à la résiliation. Relever les droits après chaque événement. Sur Connect, régler une facture de test, rejouer la notification puis vérifier un seul encaissement, le solde nul et la fermeture du lien. Conserver date, référence de test et résultat sans secret ni lien de paiement.
