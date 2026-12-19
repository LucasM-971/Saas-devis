# Quottra — réalisation Premium, 20 secondes

Nouvelle version fondée sur les maquettes Apple fournies, avec des cadrages rapprochés et des transitions spécifiques à chaque fonctionnalité.

## Export

- `Quottra-Apple-Premium-20s.mp4`
- 20 secondes exactement, 1 200 images.
- 2560 × 1440, 60 images/seconde.
- H.264 MP4, aucune piste audio.
- Dessin vectoriel, sans photographie ni vidéo réelle.

## Réalisation

- Plans rapprochés avec mouvements de caméra sur la conversation, le montant du devis, le bouton d’envoi, la signature et l’en-tête de facturation.
- Chiffres roulants pour le calcul.
- La surface du chantier quitte la conversation et rejoint le calcul.
- Le montant du calcul est conservé pendant le passage au devis.
- Le bouton d’envoi se contracte en enveloppe et rejoint le téléphone.
- La signature se trace en gros plan ; la validation rejoint le devis accepté.
- L’en-tête Devis / Facture change dans un masque vertical ; les lignes conservées se valident une à une.
- Le total TTC se détache du document et rejoint le paiement.
- Le badge de paiement se transforme en icône Quottra pour conclure sur l’inscription.

## Timeline

| Début | Fin | Étape |
| --- | --- | --- |
| 0 s | 1,35 s | Recopie des informations |
| 1,35 s | 4,15 s | Assistant, qualification et zone |
| 4,15 s | 6,4 s | Chiffrage automatique |
| 6,4 s | 8,5 s | Vérification et envoi |
| 8,5 s | 11,55 s | Signature et acceptation |
| 11,55 s | 14,95 s | Facture et données conservées |
| 14,95 s | 17,1 s | Paiement |
| 17,1 s | 20 s | Essai gratuit |

## Reproduction

Depuis ce dossier, lancer `node render.mjs`.
Images de contrôle : `node render.mjs stills 3.7,5.9,7.8,9.8,12.4,13.4,16.6,18.4`.

Les sources sont dans `film.js` ; le moteur de rendu est dans `render.mjs`.
Le rendu utilise esbuild et puppeteer-core depuis `../node_modules`, Chrome installé dans Applications, et FFmpeg dans le PATH.
