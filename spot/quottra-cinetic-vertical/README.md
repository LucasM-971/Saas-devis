# Quottra • TikTok et Reels

La composition verticale dure 20 secondes en 1080 × 1920, à 60 images par seconde. Elle reprend la démonstration du montage horizontal et dispose de ses propres cadrages. Aucune piste son.

Ouvrir index.html dans Chrome. Cliquer sur le cadre ou appuyer sur Espace pour démarrer et mettre en pause. Les flèches permettent d’inspecter chaque image.

- Modifier film.js pour le dessin, les textes et la chronologie.
- Exécuter npm install depuis ce dossier après extraction des sources. Le rendu utilise Chrome et FFmpeg. Pour un emplacement de Chrome différent, définir CHROME_PATH.
- Exécuter npm run draft pour la copie de contrôle, puis npm run render pour le master.
- Consulter STORYBOARD.md pour le cadrage et NOTE.md pour les vérifications.

La surface de travail de 720 × 1280 est dessinée à 150 % dans le master. L’export utilise quatre échantillons de temps par image sur les déplacements rapides. L’aperçu HTML permet de contrôler le placement, le MP4 conserve cet effet de mouvement.

Réalisation avec Cinetic Studio et Motionmaxxing. Police Inter de Rasmus Andersson sous licence SIL OFL incluse, GSAP et runtime Motionmaxxing. Les dessins sont produits par le code, sans dépendance aux captures externes.
