set -e
for i in Vertical Paysage;do
ffmpeg -v error -y -i "../../Quottra-V2-$i.mp4" -i final.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart "Quottra-ElevenLabs-$i.mp4"
done
