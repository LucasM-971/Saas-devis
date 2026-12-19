# Quottra — motion Apple, silencieux

Film composé à partir des 15 images fournies et du script de montage.

- Durée : 46 secondes (somme exacte des durées du script).
- Format : 2560 × 1440, 16:9, 60 images/seconde.
- Export : H.264, MP4, yuv420p, lecture progressive.
- Son : aucune piste audio, conformément à la confirmation de Lucas.
- Images : dessins du storyboard conservés ; textes et composants animés séparément.
- Nettoyage : retrait du texte parasite « {sb} » des barres latérales.
- Signature : tracé vectoriel animé « C. Martin ».

## Fichiers

- `Quottra-Apple-silencieux-1440p.mp4` : export final.
- `film.js` : composition et animations, coordonnées de référence 1280 × 720.
- `render.mjs` : export déterministe via Canvas/Chrome et FFmpeg.
- `assets/01.png` à `15.png` : compositions sources en 2560 × 1440.
- `checks/` : images de contrôle.

## Relancer l’export

Depuis ce dossier : `node render.mjs`.
Dépendances utilisées dans le dossier parent `spot/node_modules` : esbuild et puppeteer-core.
Chrome est chargé depuis `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.
FFmpeg doit être disponible dans le PATH.

Pour exporter des images de contrôle : `node render.mjs stills 1.6,14,29.3,37.5,43.7`.

## Découpage

| Plan | Début | Fin | Sujet |
| --- | --- | --- | --- |
| 01 | 0:00 | 0:03,5 | Recopie du devis vers la facture |
| 02 | 0:03,5 | 0:06 | Quottra |
| 03 | 0:06 | 0:09 | Demande du client |
| 04 | 0:09 | 0:12,5 | Questions de qualification |
| 05 | 0:12,5 | 0:15,5 | Zone d’intervention |
| 06 | 0:15,5 | 0:18,5 | Nouveau prospect |
| 07 | 0:18,5 | 0:22 | Calcul automatique |
| 08 | 0:22 | 0:25 | Vérification et envoi |
| 09 | 0:25 | 0:27,5 | Réception du devis |
| 10 | 0:27,5 | 0:31 | Signature en ligne |
| 11 | 0:31 | 0:33,5 | Devis accepté |
| 12 | 0:33,5 | 0:36 | Création de la facture |
| 13 | 0:36 | 0:39 | Reprise des données |
| 14 | 0:39 | 0:42 | Paiement |
| 15 | 0:42 | 0:46 | Essai gratuit |
