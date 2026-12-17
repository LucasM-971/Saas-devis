import numpy as np,subprocess
from scipy.signal import butter,sosfilt
from scipy.io.wavfile import write
R=48000
x=np.zeros((20*R,2))
rng=np.random.default_rng(42)
def put(a,w,p=0):
 i=round(a*R);w=w[:len(x)-i];x[i:i+len(w)]+=w[:,None]*np.sqrt([1-p,1+p])
def times(d):return np.arange(int(d*R))/R
def sin(t):return np.sin(np.pi*2*t)
def f(n):return 440*2**((n-69)/12)
def note(a,n,l=.06,d=.7,p=0):
 t=times(d);y=f(n)*t;put(a,l*(sin(y+.22*sin(y*2)*np.exp(-15*t))+.22*sin(y*2.003))*np.exp(-6*t/d)*np.minimum(1,t*200),p)
for j in range(10):
 c=[[38,57,64,66,73],[35,54,61,62,69],[31,55,59,66,69],[33,57,61,64,71]][j%4]
 if j==9:c=[38,57,62,66,73]
 a=j*2
 t=times(2.4)
 for z in c[1:]:
  y=t*f(z);put(a,.016*(sin(y)+sin(y*1.004))*np.minimum(1,np.minimum(t,.001+2.4-t)*4)*(.55+.45*np.minimum(1,t%.5*6)),rng.uniform(-.7,.7))
 for k in range(8):
  b=a+k/4
  if b>=18.5 or 3.5<=b<4:continue
  if j>=2 or k%2==0:
   note(b,c[[1,3,2,4,3,1,4,2][k]]+12,.027 if k%2 else .043,.68,(-1)**k*.45)
  if k%2==0:
   t=times(.45);put(b,.15*sin(50*t-3.6*np.exp(-36*t))*np.exp(-13*t))
   t=times(.43);put(b+.045,.074*(sin(f(c[0])*t)+.24*sin(2*f(c[0])*t))*np.sin(np.pi*t/.43)**.65)
  if j>=2:
   t=times(.15);put(b,sosfilt(butter(2,3500,fs=R,btype='high',output='sos'),rng.normal(size=len(t)))*np.exp(-40*t)*(.041 if k%4==2 else .014),.2)
for a in [2,4,5.45,9.45,12.25,14.4,16.25]:
 t=times(.72);w=sosfilt(butter(2,1800,fs=R,output='sos'),rng.normal(size=len(t)))
 put(a-.43,.12*w*np.exp(-52*(t-.38)**2))
for a,n in [(.75,79),(1,83),(1.25,86),(4,74),(4.13,81),(5.75,74),(7.22,78),(8.33,81),(9.5,74),(10.25,78),(11,81),(13.65,78),(14.95,81),(15.1,86),(16.5,74),(16.65,78),(16.82,81),(18.25,86)]:
 note(a,n,.078,.94);note(a+.18,n,.023,.8,.55)
for i,a,l,h in [('0',0,0,1.08),('0',1,1.72,2.7),('1',2,0,1.87),('2',4,0,3.15),('3',7,0,2),('4',9.4,0,2.8),('5',12.22,0,1),('5',13.49,1.7,2.6),('5',14.86,3.22,4),('6',16.46,0,3)]:
 v=np.frombuffer(subprocess.check_output(['ffmpeg','-loglevel','error','-i',i+'.mp3','-ar',str(R),'-f','f32le','-']),dtype='f')[int(l*R):int(h*R)]
 put(a,v*.147/np.mean(v**2)**.5)
write('mix.wav',R,(np.tanh(1.19*x)*np.clip((20-times(20))[:,None]*1.3,0,1)*31500).astype('int16'))
