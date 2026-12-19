# Quottra — Une seule saisie

Le film est composé à 60 images par seconde sur un repère de 1280 × 720, puis calculé en 2560 × 1440. Le fichier MP4 contient uniquement la vidéo.

- Ouvrir `index.html` dans Chrome. La touche espace lance ou suspend la lecture. Les flèches permettent d’avancer ou de reculer image par image.
- Modifier les scènes et les instants dans `film.js`. Le temps y est exprimé en images. La composition repose sur Motionmaxxing, GSAP et Canvas. Les mouvements rapides du master utilisent quatre échantillons de temps par image.
- Depuis le dossier source, exécuter `node render.mjs draft` pour la copie de contrôle, puis `node render.mjs master` pour le MP4 final. Le script utilise puppeteer-core depuis le projet parent, Google Chrome et FFmpeg. Pour une autre installation, indiquer le chemin du navigateur dans CHROME_PATH.
- Le fichier `STORYBOARD.md` détaille le découpage. `NOTE.md` décrit les références et les contrôles du film livré.

La version de travail se trouve dans spot/quottra-cinetic. Les maquettes sources restent dans spot/apple-motion/assets. Leur présence n’est pas nécessaire au rendu.

Pour travailler à partir de l’archive, extraire le dossier et exécuter `npm install` pour restaurer la dépendance indiquée dans package.json. Le lecteur HTML local utilise le moteur et la fonte inclus. Le rendu de référence utilise la police Inter de Rasmus Andersson (licence SIL OFL incluse), le moteur Motionmaxxing et GSAP. Les éléments d’interface et le graphisme ont été redessinés en code d’après les maquettes. La commande `npm run render` crée un nouveau MP4 et son relevé d’événements.
