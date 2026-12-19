# Quottra — motion Apple, 20 secondes

Cette version est une nouvelle composition vectorielle inspirée des maquettes fournies : elle ne reprend pas les 15 écrans successivement.

- Durée : exactement 20 secondes.
- Format : 2560 × 1440, 60 images/seconde, H.264 MP4.
- Son : aucune piste audio.
- Style : typographie système Apple, fond clair/noir, surfaces arrondies, bleu d’action et violet Quottra, sans photographie ni vidéo réelle.

## Parcours

| Temps | Action |
| --- | --- |
| 0–1,8 s | Les mêmes informations à recopier entre devis et facture |
| 1,8–5,1 s | Assistant, qualification du prospect et zone d’intervention |
| 5,1–7,3 s | Calcul à partir de la surface et du tarif |
| 7,3–9,9 s | Vérification du devis et envoi |
| 9,9–12,7 s | Signature sur téléphone et acceptation |
| 12,7–15,7 s | Transformation du devis en facture, sans ressaisie |
| 15,7–17,4 s | Suivi du paiement |
| 17,4–20 s | Essai gratuit et inscription |

## Construction

Une même surface change de position, de dimensions et d’arrondi pour relier les étapes.
La surface donnée dans le chat rejoint le calcul ; le montant rejoint le devis ; le bouton d’envoi devient une enveloppe ; le document se transforme en téléphone puis revient en facture. La carte de paiement se réduit en bouton d’inscription.

`film.js` contient la composition, le dessin vectoriel et la timeline.
`render.mjs` rend les 1 200 images puis encode le MP4 silencieux.

Pour exporter à nouveau, depuis ce dossier : `node render.mjs`.
Pour produire des images de contrôle : `node render.mjs stills 0.8,4.3,6.6,8.5,11.8,14.4,16.5,18.5`.
Les dépendances esbuild et puppeteer-core sont dans `../node_modules`.
Le rendu utilise Chrome installé dans Applications et FFmpeg dans le PATH.
