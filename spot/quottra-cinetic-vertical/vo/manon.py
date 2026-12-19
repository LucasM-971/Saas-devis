from pathlib import Path
import numpy as np
from scipy.signal import butter,sosfilt
from scipy.io.wavfile import write
import subprocess as sp
r=48000
source=np.frombuffer(sp.check_output(['ffmpeg','-v','error','-i','../../v4/Manon.mp3','-ac','1','-ar',str(r),'-f','f32le','-']),dtype='<f4')
out=np.zeros(20*r)
def cut(a,b,start):
    y=source[round(a*r):round(b*r)].copy()
    edge=np.sin(np.linspace(0,np.pi/2,int(.010*r)))**2
    y[:len(edge)]*=edge
    y[-len(edge):]*=edge[::-1]
    j=round(start*r)
    out[j:j+len(y)]+=y
# Phrasing in source time; keep original timing within clauses.
cut(.040,1.816,.0)
cut(3.313,7.550,1.780)
cut(8.617,14.535,5.992)
cut(14.560,17.177,11.948)
cut(17.220,18.417,15.224)
cut(18.477,21.237,17.104)
out=sosfilt(butter(2,65,'highpass',fs=r,output='sos'),out)
write('edit.wav',r,out.astype('float32'))
