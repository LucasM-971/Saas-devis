from mlx_audio.tts.utils import load_model
import mlx.core as mx, numpy as np,sys
from scipy.io.wavfile import write
m=load_model('mlx-community/Qwen3-TTS-12Hz-1.7B-VoiceDesign-4bit')
text="Vingt-deux heures… Encore des devis ? Et si vous retrouviez vos soirées ? Avec Cotra, tout commence par une conversation. L'assistant pose les bonnes questions. Et votre devis se prépare, avec vos tarifs. Vous vérifiez, vous envoyez, c'est fait ! Essayez Cotra gratuitement pendant quatorze jours."
for seed in map(int,sys.argv[1:]):
 mx.random.seed(seed)
 prompt="A French woman from Paris in her early thirties speaking native metropolitan French, natural spontaneous conversational delivery, warm and close to the microphone with a subtle smile, clear bright mid register, playful questioning inflections then confident upbeat brisk pace, high fidelity studio recording."
 for result in m.generate(text=text,instruct=prompt,lang_code='french',temperature=.75,max_tokens=390):
  print(seed,result.sample_rate,len(result.audio)/result.sample_rate,flush=True)
  write(f'take{seed}.wav',result.sample_rate,np.array(result.audio).astype('float32'))
