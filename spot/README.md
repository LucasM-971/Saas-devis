# Quottra • 24 secondes

Les fichiers Quottra-Paysage.mp4 et Quottra-Vertical.mp4 utilisent la même piste française et les mêmes sous-titres externes (Quottra-FR.srt).

Pour refaire les rendus sur ce Mac avec Chrome et FFmpeg installés, exécuter npm ci puis bash render.sh dans ce dossier. Le script export.mjs adapte la composition React de film.tsx à Chrome et encode les images à 60 i/s. La piste mix.wav est déjà prête.

Le portrait provient de Runway Gen-4. Le logo vient de dashboard/public/favicon.svg. Les écrans sont des illustrations du parcours client. Les tarifs sont fictifs.

La narration utilise Kokoro 82M v1.0, voix ff_siwis. Pour la régénérer, voice.mjs utilise le modèle model_quantized.onnx de onnx-community/Kokoro-82M-v1.0-ONNX sous le nom model.onnx et les poids ff_siwis/data/0 de hexgrad/Kokoro-82M/voices/ff_siwis.pt extraits sous le nom voice.bin. Ces poids restent locaux. Le script mix.cjs crée la musique et mixe les prises en mono à 24 kHz. Pour refaire le mixage, lancer les commandes suivantes.

```sh
node voice.mjs
node mix.cjs
ffmpeg -y -f f32le -ar 24000 -i mix.raw -af 'highpass=f=40,loudnorm=I=-15:TP=-1.5:LRA=7' -ar 48000 mix.wav
```
