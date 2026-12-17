import numpy as np,subprocess,sys
from scipy.io.wavfile import read,write
from scipy.signal import butter,sosfilt,resample_poly
R,x=read('fond.wav')
r,voice=read(sys.argv[1])
v=np.zeros(len(x))
cuts=list(map(float,sys.argv[2:]))
starts=[0,1.08,2.13,4.14,7.06,9.4,12.23,13.55,14.89,16.46,20]
for l,h,a,b in zip(cuts,cuts[1:],starts,starts[1:]):
 if a==7.06:l=7.87
 if a==12.23:l=13.72
 if a==9.4:h=13.12
 if a==4.14:l=4.58
 y=voice[round(l*r):round(h*r)]
 active=np.where(abs(y)>np.max(abs(y))*.025)[0]
 y=y[max(0,active[0]-round(.075*r)):active[-1]+round(.12*r)]
 speed=max(1.0,len(y)/r/(b-a-.045))
 y=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-f','f32le','-ar',str(r),'-i','-','-af',f'atempo={speed}','-ar',str(R),'-f','f32le','-'],input=y.astype('float32').tobytes()),dtype='f').copy()
 y=sosfilt(butter(2,75,fs=R,btype='high',output='sos'),y)
 y*=np.clip(np.minimum(np.arange(len(y)),np.arange(len(y))[::-1])/550,0,1)
 y*=.14/np.mean(y*y)**.5
 print(a,round(len(y)/R,2),round(speed,2))
 v[round(a*R):round(a*R)+len(y)]=y
write('voix.wav',R,v.astype('float32'))
write('final.wav',R,(np.tanh(1.19*(x+v[:,None]))*np.clip((20-np.arange(len(x))/R)[:,None]*1.3,0,1)*31500).astype('int16'))
