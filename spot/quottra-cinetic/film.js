const M=Motion.film({fps:60,duration:20,width:2560,height:1440,clock:'smooth'});
const C=document.querySelector('canvas'),g=C.getContext('2d',{alpha:false,willReadFrequently:true});
const ink='#19191d',sub='#73747e',blue='#0674e8',violet='#5146ea',green='#108943',white='#fff';
const clamp=x=>Math.min(1,Math.max(0,x)),mix=(a,b,u)=>a+(b-a)*u;
let f=0;
const t=(a,b)=>clamp((f-a)/(b-a)),snap=(a,b)=>M.ease.softLand(t(a,b)),go=(a,b)=>M.ease.accelExit(t(a,b)),s=(a,b)=>{let p=t(a,b);return p*p*p*(10+p*(-15+6*p))};
function save(cb){g.save();cb();g.restore()}
function tr(x,y,z,cb){save(()=>{g.translate(x,y);g.scale(z,z);cb()})}
function focus(x,y,z,cb){tr(x,y,z,()=>{g.translate(-x,-y);cb()})}
function alpha(a,cb){if(a>0)save(()=>{g.globalAlpha*=clamp(a);cb()})}
function box(x,y,w,h,r,c,stroke,l=1){g.beginPath();g.roundRect(x,y,w,h,r);if(c){g.fillStyle=c;g.fill()}if(stroke){g.lineWidth=l;g.strokeStyle=stroke;g.stroke()}}
function clip(x,y,w,h,r,cb){save(()=>{box(x,y,w,h,r);g.clip();cb()})}
function path(d,c,stroke,l=1){let p=new Path2D(d);if(c){g.fillStyle=c;g.fill(p)}if(stroke){g.strokeStyle=stroke;g.lineWidth=l;g.stroke(p)}}
function line(x,y,X,Y,c='#dedee5',l=1){g.strokeStyle=c;g.lineWidth=l;g.beginPath();g.moveTo(x,y);g.lineTo(X,Y);g.stroke()}
function circ(x,y,r,c,st,l=1){if(r>0)box(x-r,y-r,2*r,2*r,r,c,st,l)}
function font(size,w=530){g.font=w+' '+size+'px Inter, sans-serif';g.letterSpacing=(-size*(size>42?.054:.029))+'px'}
function tx(v,x,y,z,c=ink,w=530,a='left'){font(z,w);g.textAlign=a;g.fillStyle=c;g.fillText(v,x,y)}
function mid(v,x,y,z,c,w){tx(v,x,y,z,c,w,'center')}
function right(v,x,y,z,c,w){tx(v,x,y,z,c,w,'right')}
function grad(x,y,X,Y,...cs){let a=g.createLinearGradient(x,y,X,Y);cs.forEach((v,j)=>a.addColorStop(j/(cs.length-1),v));return a}
function ground(dark=0){let a=g.createRadialGradient(550,250,10,580,230,880);a.addColorStop(0,dark?'#1a1b22':'#ffffff');a.addColorStop(1,dark?'#030305':'#e6e8f0');g.fillStyle=a;g.fillRect(0,0,1280,720)}
function paper(x,y,w,h,r=28,depth=1,c=white){save(()=>{g.shadowColor='rgba(15,24,51,'+.15*depth+')';g.shadowBlur=C.width/1280*35*depth;g.shadowOffsetY=C.width/1280*16*depth;box(x,y,w,h,r,c)});box(x,y,w,h,r,c,'#11153612',1.25)}
function check(x,y,p=1,r=1,c=green){if(!p)return;tr(x,y,r,()=>{line(-9,0,-9+7*clamp(p*3),7*clamp(p*3),c,3.8);if(p>.333)line(-2,7,-2+13*clamp((p-.333)*1.5),7-16*clamp((p-.333)*1.5),c,3.8)})}
function icon(x,y,z){tr(x,y,z/24,()=>{box(-12,-12,24,24,6,grad(-10,-12,9,12,'#655af7','#493de2'));[11,13,8].forEach((w,i)=>line(-6,i*5-5,w-6,i*5-5,white,2))})}
function pointer(x,y,a,b){if(f<a||f>=b+15)return;let p=snap(a,b-6),press=Math.sin(Math.PI*t(b-3,b+4))**2;tr(x+166*(1-p)+68*go(b+4,b+15),y+202*(1-p)-58*Math.sin(Math.PI*p)+190*go(b+4,b+15),1.22*(1-.12*press)*(1-go(b+5,b+15)),()=>{g.shadowBlur=6;g.shadowColor='#0003';path('M0 0 L1 36 L11 27 L19 43 L26 39 L18 24 L32 23Z',ink,white,2)})}
function control(x,y,w,h,str,tap,c=blue){let p=Math.sin(Math.PI*t(tap-4,tap+4))**2;tr(x,y,1-.045*p,()=>{box(-w/2,-h/2,w,h,h*.29,grad(0,-h/2,0,h/2,'#1485ff',c));mid(str,0,10,29,white,580)})}
function rows(y=0){let data=[['Isolation des combles','80 m²','25 €','2 000 €'],['TVA à 5,5 %','','','110 €'],['Total TTC','','','2 110 €']];
data.forEach(([a,b,c,d],j)=>{let p=s(772+j*4,793+j*4)-s(813+j*4,834+j*4),k=j*91+y;
tr(640,k,1+.054*p,()=>{if(p)paper(-522,-41,1044,83,17,p,grad(-510,0,511,0,'#fafbff','#fff'));line(-500,43,500,43,'#15193119');tx(a,-491,12,j===2?36:31,j===1?sub:ink,j===2?650:510);right(b,58,12,30,ink);right(c,247,12,30,ink);if(j!==2||f<875)right(d,491,12,j===2?42:32,ink,j===2?680:580);if(f>798+j*4){let q=snap(798+j*4,815+j*4);circ(-452-67*q,0,16,'#e1f6ea');check(-452-67*q,0,q,.76)}})
})}
function documentShot(){
ground();let p=s(766,797),pull=s(807,847),e=s(862,912),enter=1-snap(689,718);
let z=1.28-.28*snap(688,728)+.13*s(725,761)-.13*pull+.25*e;
tr(640+enter*98-42*s(728,758)+42*s(769,798)-360*e,360+35*s(728,758)-35*s(769,798)-285*e,z,()=>{g.translate(-640,-360);
function page(dx,title,back){tr(dx,0,1,()=>{paper(75,65,1130,694,37,1.3);icon(161,146,50);tx(title,208,163,50,ink,650);tx('Camille Martin',148,246,33);tx('Lyon',408,246,31,sub,430);line(148,274,1130,274);['Prestation','Quantité','Prix unitaire','Montant'].forEach((v,j)=>tx(v,[148,698,887,1130][j],334,24,sub,480,j?'right':'left'));line(148,354,1130,354);
if(back){box(797,107,337,76,21,'#e5f7ea');check(848,145,snap(793,810),1.2);tx('Facture créée',880,156,30,green,585)}
else{control(965,146,336,78,'Créer une facture',764);pointer(1027,155,720,764)}})}
if(p<1)page(-1350*p,'Devis D-042',false);if(p>0)page(1350*(1-p),'Facture F-042',true);
rows(401);
if(f>=822&&f<895){let q=snap(822,847);clip(100,626,1100,76,0,()=>mid('Sans rien ressaisir.',640,675+68*(1-q)+78*go(870,895),46,violet,590))}
})}

function intro(){
ground();let q=snap(-4,21),u=s(78,108),a=s(28,53);
tr(640,376,1.08+.07*(1-q)-.08*s(40,82),()=>{
for(let j of [-2,2,-1,1,0]){let k=j<0?-1:1,dist=Math.abs(j),y=j*124*(.1+.9*snap(2+dist*5,31+dist*6)),x=dist*(27*(1-q)+9)*k-k*dist*go(65,102)*1180;
alpha(j===0?1:.54/dist,()=>tr(x,y,1-.045*dist,()=>{
paper(-504,-55,1008,110,21,.78);icon(-447,0,45);tx('Isolation des combles',-393,12,35,ink,570);
right('25 €/m²',459,12,33,sub);if(j||f<78){if(!j){box(51,-30,143*a,61,7,'#cce2ff');if(a<1)line(51+143*a,-30,51+143*a,31,blue,3)}mid('80 m²',123,14,39,j?sub:ink,600)}
}))}
});
let v=snap(-2,22);tr(0,-195*go(67,94),1,()=>{box(0,0,1280,270,0,grad(0,0,0,270,'#f5f6fa','#f5f6faf8','#f5f6fa00'));mid('Encore à recopier ?',640,137+42*(1-v),75,ink,640)});
}
function bubble(x,y,w,h,rightSide,cb){let c=rightSide?blue:'#eff0f5';box(x,y,w,h,34,c);tr(rightSide?x+w:x,y+h,1,()=>{g.scale(rightSide?1:-1,1);path('M-34 -25 Q-13 0 7 0 Q-3 -8 0 -35Z',c)});cb()}
function mapLayer(){
box(0,0,1280,720,0,'#efede7');
tr(900,370,1.4-.4*snap(199,246),()=>{g.translate(-900,-370);
for(let i=0;i<24;i++){let x=i%6*194+320,y=Math.floor(i/6)*211-60;box(x,y,170,184,9,i%7===0?'#c9e6bf':'#e5e2dc');for(let k=1;k<4;k++)line(x,y+46*k,x+170,y+46*k,'#f4f3ef',5)}
path('M1000 -160 C830 170 1190 245 910 470 S780 800 743 970',null,'#9bcee5',63);
path('M1240 -160 C1160 170 1310 310 921 468 S800 840 806 975',null,'#acd8ea',26);
for(let d of ['M300 29 L1410 510','M450 780 L1300 119','M750 -100 L845 352 L814 850','M1150 850 L1155 -80','M255 540 L1360 550']){path(d,null,'#dcd8d0',18);path(d,null,'#fff',14)}
path('M1200 800 Q1190 600 835 580 T650 -80',null,'#fff',22);path('M1200 800 Q1190 600 835 580 T650 -80',null,'#ffdb85',13)
});
let r=snap(202,239);circ(929,346,258*r,'#1680f31c','#0876eb',3);circ(929,346,135*s(201,239),'#127bea11');circ(929,346,23,blue,white,6);mid('Lyon',929,305,36,ink,650);
let p=snap(218,242);if(p)tr(929,457+340*(1-p),1,()=>{paper(-212,-39,424,78,39,.7);check(-164,0,p,1.25);mid('Dans votre zone',23,12,34,ink,570)})
}
function chat(){
let a=s(182,215),z=1+.084*s(115,185)-.384*a,y=s(161,187)*95;
ground();if(f>182)tr(1280*(1-a),0,1,mapLayer);
tr(640-282*a-890*go(239,266),380-y+29*a,z,()=>{paper(-466,-244,932,720,54,1.5);icon(-368,-168,59);tx('Assistant Quottra',-319,-153,41,ink,640);line(-463,-98,463,-98);
let p=snap(104,126),q=snap(127,149),r=snap(151,173);
if(f>=105)tr(0,56*(1-p),1,()=>bubble(-198,-47,593,90,true,()=>tx('Je veux isoler mes combles.',-162,10,37,white,510)));
if(q>0)clip(-446,65,880,107,0,()=>tr(0,110*(1-q),1,()=>bubble(-398,77,620,91,false,()=>tx('Quelle surface et quelle ville ?',-364,134,37,ink,500))));
if(r>0)clip(-60,180,505,130,0,()=>tr(0,119*(1-r),1,()=>bubble(40,203,355,98,true,()=>{if(f<240)tx('80 m²',76,266,41,white,610);tx('à Lyon',218,266,41,white,520)})));
});
}
function calc(){
ground(1);let p=snap(266,293),k=snap(290,324),e=s(358,410);
tr(640,360,1-.068*snap(265,345),()=>{
alpha(1-e,()=>{mid('Votre tarif',214,-197+32*(1-p),35,'#b3b4be',510);mid('Surface',-242,-197,35,'#b3b4be',510);
if(f>=277)mid('80 m²',-242,-72,94,white,590);clip(-72,-173,603,130,0,()=>{mid('×',-32,-82+118*(1-p),67,'#91919c',400);mid('25 €/m²',214,-72+118*(1-p),94,white,590)});
line(-470,-7,-470+940*p,-7,'#505158',2);mid('Total HT',0,235,38,'#b7b7bf',490)});
if(f<367){let v=s(287,342)*2000,n=Math.round(v);let value=String(n).replace(/(\d)(\d{3})$/,'$1 $2');clip(-514,10,1028,175,0,()=>{mid(value+' €',0,155+165*(1-snap(282,301)),147,white,630)})}
});
}
function transferSurface(){let u=s(240,277),x=mix(411,348,u),y=mix(500,292,u)-34*Math.sin(u*Math.PI);alpha(1-s(265,277),()=>box(x-15,y-40-26*u,110+160*u,54+43*u,19,blue));tx('80 m²',x,y,mix(28.7,91,u),white,600)}
function estimate(){
ground();let a=snap(383,420),b=s(440,487),c=s(502,544);
tr(640-157*b,380+132*b-73*(1-a)-820*c,1.08+.27*b,()=>{paper(-543,-310,1086,724,36,1.15);icon(-466+190*b,-230,57);tx('Devis D-042',-411+190*b,-212,49,ink,640);
tx('Camille Martin',-481+176*b,-122,34);line(-481,-79,481,-79);
tx('Isolation des combles',-481+176*b,-9,34);right('80 m²',170,-9,33,sub);right('25 €',481,-9,33,sub);line(-481,33,481,33);
tx('Total HT',-481+176*b,114,34,sub);if(f>=415)right('2 000 €',481,114,46,ink,640);line(-481,155,481,155);tx('Total TTC',-481+176*b,228,39,ink,620);right('2 110 €',481,228,46,ink,650);
if(f<502){control(295,-230,369,81,'Envoyer au client',500);pointer(355,-222,458,500)}
})}
function send(){
let p=s(502,532),q=s(519,549);tr(mix(881,640,p),mix(201,359,p)-44*Math.sin(Math.PI*p)-260*q,1-.4*q,()=>{
let w=mix(498,236,p),h=mix(109,157,p);paper(-w/2,-h/2,w,h,32,1,blue);
alpha(1-s(502,513),()=>mid('Envoyer au client',0,14,39,white,580));
if(p>.25)alpha(s(510,520),()=>{line(-95,-48,0,21,white,7);line(0,21,95,-48,white,7);line(-93,48,-39,0,white,5);line(93,48,39,0,white,5)})
})}

const strokes=['M-122 -10 C-182 -79 -263 67 -153 30 Q-139 26 -126 16','M-108 28 l3 -3','M-78 32 Q-57 -65 -43 -35 Q-40 -26 -51 24 Q16 -89 -3 -20 L-17 32 C6 3 35 -2 23 14 C-7 54 -6 15 26 6 Q15 54 48 10 Q37 41 52 16 Q68 -5 72 8 Q57 49 84 21 Q125 -62 99 -15 Q61 64 128 11 Q101 58 154 7 L146 30 Q190 -17 173 18 Q166 41 213 6','M79 -3 L119 -8','M135 -9 l1 -3'];
function phone(){
ground(1);let a=snap(523,564),z=.81+.60*s(551,590)-.25*s(651,682),exit=go(677,703);
tr(640+1200*exit,385+750*(1-a)-316*s(551,590)-81*s(605,643)+79*s(658,687),z,()=>{
let metal=grad(-340,0,340,0,'#44444a','#eae9ed','#44464b','#15151b','#626268','#f7f8ff','#333339');paper(-348,-393,696,1169,104,1,metal);box(-342,-388,684,1159,99,'#101014');box(-329,-374,658,1130,87,white);
box(-98,-351,196,54,30,'#080809');icon(-244,-219,57);tx('Devis D-042',-188,-202,48,ink,645);line(-270,-146,270,-146);
tx('Isolation des combles',-267,-76,33);right('80 m²',267,-76,32,sub);line(-270,-36,270,-36);
tx('Total TTC',-267,40,38,ink,630);right('2 110 €',267,40,43,ink,660);
tx('Bon pour accord',-264,133,30,sub,510);save(()=>{g.setLineDash([6,7]);box(-269,165,538,158,26,'#fafafd','#c3c4cf',2)});
tr(0,239,1.04,()=>strokes.forEach((v,j)=>{let o=snap([580,593,596,625,629][j],[595,596,627,631,633][j]);if(!o)return;save(()=>{let len=[185,5,727,41,4][j];g.setLineDash([len*o,1000]);path(v,null,'#172443',4)})}));
let p=s(644,659);if(p<1)control(0,406,538,92,'Accepter le devis',643);
clip(-269,360,538*p,92,25,()=>{box(-269,360,538,92,25,'#e2f6e8');mid('Devis accepté',19,418,34,green,610);check(-127,406,snap(651,669),1.25)});
alpha(Math.sin(Math.PI*t(634,652)),()=>circ(143,410,16+26*t(634,652),'#ffffff55','#fff',2))
})}
function paid(){
ground(1);let p=snap(912,940),q=s(940,963),r=s(985,1020);tr(640,350+100*(1-p),1.07-.07*p,()=>{
alpha(1-r,()=>{mid('Facture F-042',0,-169-95*r,45,'#a8a9b5',510);if(f>=940)mid('2 110 €',0,22-58*r,144,white,645);
clip(-271,88,542,112,54,()=>{box(-271,88,542,112,54,'#ffffff11');mid('En attente',0,161-120*q,48,'#ffc471',520);mid('Paiement reçu',32,161+120*(1-q),46,'#71e797',570);check(-166,145+120*(1-q),snap(955,976),1.9,'#71e797')})})
})}
function ending(){
let a=s(1000,1047),b=snap(1046,1085),d=snap(1095,1151);
tr(640-171*b,365-69*d,1,()=>{
let size=mix(196,99,b);if(a>.16){let h=size*clamp((a-.16)/.84);box(-h/2,-h/2,h,h,h/4,grad(-65,-65,70,70,'#6960fa','#493edc'))}
for(let j=0;j<3;j++){let p=s(1000+j*3,1034+j*4),k=size/24,x=mix(-367,-6*k,p),y=mix(181+j*34,(j-1)*5*k,p),w=mix(734,[11,13,8][j]*k,p);line(x,y,x+w,y,white,mix(4,k*2,p))}
clip(size*.62,-72,433,133,0,()=>tx('Quottra',70-365*(1-b),33,94,white,650))
});
if(f>1067){clip(0,378,1280,124,0,()=>{font(47,490);let w=g.measureText('14 jours gratuits sur').width;font(47,600);let x=640+(w-g.measureText('quottra.fr').width-14)/2;right('14 jours gratuits sur',x,445+108*(1-d),47,'#c9cad3',490);tx('quottra.fr',x+14,445+108*(1-d),47,white,600)})}}
function frame(n){
g.reset();f=n;let k=C.width/1280;g.setTransform(k,0,0,k,0,0);g.lineCap='round';g.lineJoin='round';g.textBaseline='alphabetic';
if(f<96)intro();else if(f<264)chat();else if(f<384)calc();else if(f<526)estimate();else if(f<696)phone();else if(f<912)documentShot();else paid();
if(f>=78&&f<105){let p=s(78,105);tr(763-26*p,390+52*p,1,()=>{let w=145+448*p;box(-w/2,-49,w,70+20*p,10+19*p,blue);alpha(1-s(84,101),()=>mid('80 m²',0,0,41,white,620))})}
if(f>=240&&f<277)transferSurface();
if(f>=367&&f<415){let p=s(367,415);mid('2 000 €',mix(640,1073,p),mix(504,503,p)-81*Math.sin(Math.PI*p),mix(137,49.68,p),f<384?white:ink,635)}
if(f>=502&&f<549)send();
if(f>=875&&f<940){
 let p=s(875,940),e=s(862,912),z=1+.25*e;
 font(42,680);const source=640-360*e+(491-g.measureText('2 110 €').width/2)*z;
 const x=mix(source,640,p), y=mix(360-285*e+235*z,372,p), sz=mix(42*z,144,p);
 if(f<912){let a=s(880,909);alpha(a,()=>paper(x-sz*1.95,y-sz,sz*3.9,sz*1.24,sz*.2,.75,f>=896?ink:white))}
 mid('2 110 €',x,y,sz,f>=896?white:ink,Math.round(mix(680,645,p)))
}
if(f>=992){let q=snap(992,1005);clip(640-q*640,0,q*1280,720,0,ending)}
}
const originalSeek=window.__seek;window.__seek=v=>{originalSeek(v);if(window.__mdSnap!==false)frame(Math.round(v*60*1000)/1000)};
[96,264,384,526,696,912,1032].forEach((at,i)=>M.mark(at,'cut',['Demande','Calcul','Devis','Accord','Facture','Paiement','Quottra'][i]));
const ready=Promise.all([document.fonts.load('550 52px Inter'),document.fonts.load('680 72px Inter')]).then(()=>window.__seek(0));
window.__ready=ready;
