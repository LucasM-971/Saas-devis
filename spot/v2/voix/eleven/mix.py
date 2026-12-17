import numpy as np,subprocess,sys
from scipy.io.wavfile import read,write
from scipy.signal import butter,sosfilt,resample_poly
R,x=read('../fond.wav')
r,voice=read(sys.argv[1])
v=np.zeros(len(x))
cuts=list(map(float,sys.argv[2:]))
starts=[0,2.38,4.14,7.11,9.24,12.25,13.55,14.95,16.71,20]
for l,h,a,b in zip(cuts,cuts[1:],starts,starts[1:]):
 y=voice[round(l*r):round(h*r)]
 active=np.where(abs(y)>np.max(abs(y))*.025)[0]
 y=y[max(0,active[0]-round(.075*r)):active[-1]+round(.12*r)]
 speed=1; y=resample_poly(y,160,147)
 y=sosfilt(butter(2,75,fs=R,btype='high',output='sos'),y)
 y*=np.clip(np.minimum(np.arange(len(y)),np.arange(len(y))[::-1])/550,0,1)
 y*=.14/np.mean(y*y)**.5
 print(a,round(len(y)/R,2),round(speed,2))
 v[round(a*R):round(a*R)+len(y)]=y
write('voix.wav',R,v.astype('float32'))
write('final.wav',R,(np.tanh(1.19*(x+v[:,None]))*np.clip((20-np.arange(len(x))/R)[:,None]*1.3,0,1)*31500).astype('int16'))
