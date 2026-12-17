# Quottra V2

Spot de 20 secondes en 60 images par seconde. Les deux cadrages utilisent le même fichier de sous-titres externe Quottra-V2-FR.srt. Les boutons et tarifs illustrent la démo.

Pour refaire les deux exports sur ce Mac, installer les dépendances du dossier spot avec npm ci puis lancer dans ce dossier :

    node export.mjs

Le script utilise la composition React film.tsx, Chrome et FFmpeg. La musique originale et la voix sont déjà mixées dans mix.wav. Les prises 0.mp3 à 6.mp3 ont été générées avec edge-tts et la voix fr-FR-VivienneMultilingualNeural. Le script narration.py régénère les prises en ligne et remplace les fichiers. Le script music.py synthétise la musique et mixe les prises locales avec Python 3.12 et les paquets de requirements.txt. Recaler les répliques si la durée de la voix change.
