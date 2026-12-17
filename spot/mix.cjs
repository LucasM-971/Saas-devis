const fs=require('fs'),N=24000,x=new Float32Array(N*24),sin=t=>Math.sin(6.283185*t)
function add(a,d,f){for(let i=0;i<d*N&&i+a*N<x.length;i++)x[i+Math.round(a*N)]+=f(i/N)}
let notes=[[146.83,220,293.66,349.23,440],[116.54,174.61,293.66,349.23,440],[174.61,220,261.63,329.63,392],[130.81,196,261.63,293.66,329.63]]
for(let j=0;j<12;j++){
let c=notes[j%4]
for(let h of c)add(j*2,2.4,t=>.014*(sin(h*t)+sin(h*1.003*t))*Math.min(1,t*5,(2.4-t)*2))
for(let k=0;k<8;k++){
let a=j*2+k/4,h=c[[2,3,4,1,3,2,4,3][k]]*2
if(j>=3&&a<22.5){
add(a,.7,t=>.038*sin(h*t+.18*sin(2*h*t))*Math.exp(-8*t))
if(k%2==0)add(a,.32,t=>.145*sin(51*t-3*Math.exp(-42*t))*Math.exp(-14*t))
add(a,.12,t=>(Math.random()-.5)*(k%4==2?.094:.037)*Math.exp(-44*t))
add(a,.24,t=>.061*sin(c[0]*t/2)*Math.sin(t*13))
}}
}
for(let a of [3.3,4,4.7,9.6,10.6,11.55,13.4,14,17.85,18,20,20.25])add(a,.55,t=>.084*sin((a==18||a==20.25?880:587)*t)*Math.exp(-10*t))
for(let a of [6.25,9.25,13.25,20])add(a-.4,.65,t=>.045*(Math.random()-.5)*Math.exp(-48*(t-.37)**2))
for(let i=0;i<N*24;i++)x[i]*=Math.min(1,(24-i/N)*1.6)
;[0,3.25,6.25,9.25,13.25,16.5,20].forEach((a,i)=>{
let b=fs.readFileSync(i+'.raw'),v=new Float32Array(b.buffer,b.byteOffset,b.length/4),speed=Math.max(1,v.length/N/[3.18,2.97,2.96,3.97,3.18,3.43,3.85][i])
let rms=Math.sqrt(v.reduce((s,z)=>s+z*z,0)/v.length)
add(a,v.length/N/speed,t=>v[Math.floor(t*N*speed)]*.14/rms)
})
fs.writeFileSync('mix.raw',Buffer.from(x.buffer))
