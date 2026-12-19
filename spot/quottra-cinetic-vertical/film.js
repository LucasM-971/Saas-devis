const M=Motion.film({fps:60,duration:20,width:1080,height:1920,clock:'smooth'});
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
function ground(dark=0){let a=g.createRadialGradient(332,485,10,345,488,875);a.addColorStop(0,dark?'#1a1b22':'#ffffff');a.addColorStop(1,dark?'#030305':'#e6e8f0');g.fillStyle=a;g.fillRect(0,0,720,1280)}
function paper(x,y,w,h,r=28,depth=1,c=white){save(()=>{g.shadowColor='rgba(15,24,51,'+.15*depth+')';g.shadowBlur=C.width/720*35*depth;g.shadowOffsetY=C.width/720*16*depth;box(x,y,w,h,r,c)});box(x,y,w,h,r,c,'#11153612',1.25)}
function check(x,y,p=1,r=1,c=green){if(!p)return;tr(x,y,r,()=>{line(-9,0,-9+7*clamp(p*3),7*clamp(p*3),c,3.8);if(p>.333)line(-2,7,-2+13*clamp((p-.333)*1.5),7-16*clamp((p-.333)*1.5),c,3.8)})}
function icon(x,y,z){tr(x,y,z/24,()=>{box(-12,-12,24,24,6,grad(-10,-12,9,12,'#655af7','#493de2'));[11,13,8].forEach((w,i)=>line(-6,i*5-5,w-6,i*5-5,white,2))})}
function pointer(x,y,a,b){if(f<a||f>=b+15)return;let p=snap(a,b-6),press=Math.sin(Math.PI*t(b-3,b+4))**2;tr(x+166*(1-p)+68*go(b+4,b+15),y+202*(1-p)-58*Math.sin(Math.PI*p)+190*go(b+4,b+15),1.22*(1-.12*press)*(1-go(b+5,b+15)),()=>{g.shadowBlur=6;g.shadowColor='#0003';path('M0 0 L1 36 L11 27 L19 43 L26 39 L18 24 L32 23Z',ink,white,2)})}
function control(x,y,w,h,str,tap,c=blue){let p=Math.sin(Math.PI*t(tap-4,tap+4))**2;tr(x,y,1-.045*p,()=>{box(-w/2,-h/2,w,h,h*.29,grad(0,-h/2,0,h/2,'#1485ff',c));mid(str,0,10,29,white,580)})}
function bubble(x,y,w,h,rightSide,cb){let c=rightSide?blue:'#eff0f5';box(x,y,w,h,34,c);tr(rightSide?x+w:x,y+h,1,()=>{g.scale(rightSide?1:-1,1);path('M-34 -25 Q-13 0 7 0 Q-3 -8 0 -35Z',c)});cb()}
function mapLayer(){
box(0,-700,1400,2100,0,'#efede7');
tr(900,370,1.4-.4*snap(199,246),()=>{g.translate(-900,-370);
for(let i=-6;i<36;i++){let x=((i+6)%6)*194+320,y=Math.floor(i/6)*211-60;box(x,y,170,184,9,i%7===0?'#c9e6bf':'#e5e2dc');for(let k=1;k<4;k++)line(x,y+46*k,x+170,y+46*k,'#f4f3ef',5)}
path('M1000 -160 C830 170 1190 245 910 470 S780 800 743 970',null,'#9bcee5',63);
path('M1240 -160 C1160 170 1310 310 921 468 S800 840 806 975',null,'#acd8ea',26);
for(let d of ['M300 29 L1410 510','M450 780 L1300 119','M750 -100 L845 352 L814 850','M1150 850 L1155 -80','M255 540 L1360 550']){path(d,null,'#dcd8d0',18);path(d,null,'#fff',14)}
path('M1200 800 Q1190 600 835 580 T650 -80',null,'#fff',22);path('M1200 800 Q1190 600 835 580 T650 -80',null,'#ffdb85',13)
});
let r=snap(202,239);circ(929,346,258*r,'#1680f31c','#0876eb',3);circ(929,346,135*s(201,239),'#127bea11');circ(929,346,23,blue,white,6);mid('Lyon',929,305,36,ink,650);
let p=snap(211,236);if(p)tr(929,457+240*(1-p),1,()=>{paper(-212,-39,424,78,39,.7);check(-164,0,p,1.25);mid('Dans votre zone',23,12,34,ink,570)})
}
const strokes=['M-122 -10 C-182 -79 -263 67 -153 30 Q-139 26 -126 16','M-108 28 l3 -3','M-78 32 Q-57 -65 -43 -35 Q-40 -26 -51 24 Q16 -89 -3 -20 L-17 32 C6 3 35 -2 23 14 C-7 54 -6 15 26 6 Q15 54 48 10 Q37 41 52 16 Q68 -5 72 8 Q57 49 84 21 Q125 -62 99 -15 Q61 64 128 11 Q101 58 154 7 L146 30 Q190 -17 173 18 Q166 41 213 6','M79 -3 L119 -8','M135 -9 l1 -3'];

// The shared quantities use the same coordinates on the last and first frames of a join.
const X=337;
function invoiceView(){
 const a=snap(692,723),b=s(721,759)-s(771,805),e=s(868,912);
 return {y:575+120*(1-a)+94*b-135*e,z:.96+.13*(1-a)+.09*b+.055*e};
}
function documentShot(){
 ground();let {y,z}=invoiceView(),u=s(766,802);
 tr(X,y,z,()=>{
 function page(d,issued){tr(0,d,1,()=>{
 paper(-302,-395,604,878,43,1.2);icon(-227,-312,57);
 tx(issued?'Facture F-042':'Devis D-042',-175,-296,46,ink,650);
 tx('Camille Martin',-250,-225,33);right('Lyon',245,-225,31,sub,450);
 if(issued){box(-244,-171,488,84,24,'#e5f7ea');check(-151,-129,snap(796,811),1.25);mid('Facture créée',22,-118,33,green,585)}
 else {control(0,-129,488,84,'Créer une facture',764);pointer(84,-118,721,764)}
 line(-250,-49,250,-49);
 if(issued){clip(-268,309,536,89,0,()=>mid('Sans rien ressaisir.',0,359+92*(1-snap(818,848))+110*go(865,899),43,violet,610))}
 })}
 if(u<1)page(-1100*u,false);
 if(u>0)page(1100*(1-u),true);
 // A single backing sheet keeps the moving page headers out of the three line gaps.
 if(u>0&&u<1)box(-283,-42,566,325,20,white);
 const data=[['Isolation des combles','2 000 €'],['TVA à 5,5 %','110 €'],['Total TTC','2 110 €']];
 data.forEach(([label,value],j)=>{
 const lift=s(751+j*4,771+j*4)-s(818+j*4,841+j*4),q=snap(797+j*5,813+j*5);
 const y0=[26,136,235][j],h=j?91:134;
 tr(0,y0,1+.034*lift,()=>{
 if(lift)paper(-282,-h/2,564,h,21,lift*.86);
 if(j===0){tx(label,-244+q*42,-9,32,ink,570);tx('80 m² × 25 €/m²',-244+q*42,38,28,sub,460)}
 else tx(label,-244+q*42,12,j===2?34:31,j===2?ink:sub,j===2?650:510);
 if(j!==2||f<875)right(value,240,j?13:38,[33,32,43][j],ink,j===2?665:550);
 if(q){circ(-230,j?0:-20,17*q,'#dcf6e8');check(-230,j?0:-20,q,.82)}
 line(-248,h/2,248,h/2,'#191a2417')
 })
 })
 })
}
function movingTotal(){
 let {y,z}=invoiceView(),p=s(875,940),size=mix(43*z,130,p);
 font(43,665);const start=X+(240-g.measureText('2 110 €').width*.5)*z;
 const px=mix(start,X,p),py=mix(y+248*z,623,p)+83*Math.sin(Math.PI*p);
 if(f<912){let a=s(879,895);alpha(a,()=>paper(px-size*1.93,py-size*1.06,size*3.86,size*1.4,size*.29,.83,ink))}
 mid('2 110 €',px,py,size,f>=887?white:ink,665)
}

function intro(){
 ground();let exit=go(65,101),start=snap(-4,19),sel=s(28,53);
 tr(X,614,1+.11*(1-start),()=>{
 for(const j of [3,2,-1,1,0]){
 let dist=Math.abs(j),y=j*151*snap(-2+dist*5,25+dist*6),x=(j===0?0:Math.sign(j)*dist)*(21+940*exit);
 alpha(!j?1:.5/dist,()=>tr(x,y,1-.045*dist,()=>{
 paper(-286,-66,572,132,22,.95);icon(-224,-1,58);tx('Isolation des combles',-173,-8,35,ink,610);tx('25 €/m²',-173,39,32,sub);
 if(j||f<78){if(!j){box(76,4,126*sel,47,6,'#cedeFF');if(sel<1)line(76+126*sel,5,76+126*sel,51,blue,3)}mid('80 m²',138,40,36,ink,635)}
 }))
 }
 });
 tr(X,255-360*exit,1,()=>{
 mid('Encore à',0,40*(1-start),76,ink,660);
 clip(-321,5,642,102,0,()=>mid('recopier ?',0,84+115*(1-snap(2,26)),82,ink,660))
 })
}
function selection(){
 const p=s(78,112),w=mix(126,464,p),h=mix(47,132,p),x=mix(X+138,367,p),y=mix(642,486,p);
 box(x-w/2,y-h/2,w,h,mix(7,32,p),blue);
 alpha(1-s(90,107),()=>mid('80 m²',x,y+12,36,white,620))
}
function chat(){
 const a=s(177,211),leave=go(240,269),y=227-349*a-682*leave;
 ground();
 if(f>=177)clip(0,790-402*a-680*leave,720,1280,0,()=>tr(X,708+461*(1-a)-50*leave,1.08,()=>{g.translate(-929,-346);mapLayer()}));
 tr(X,y,1,()=>{
 paper(-313,-56,626,749,43,1.3);
 icon(-228,32,62);tx('Assistant Quottra',-177,47,44,ink,635);line(-310,112,310,112);
 if(f>=112)bubble(-202,193-42*snap(112,139),464,132,true,()=>{
 tx('Je veux isoler',-168,246-42*snap(112,139),38,white,540);tx('mes combles.',-168,292-42*snap(112,139),38,white,540)});
 let q=snap(126,151),r=snap(152,175);
 clip(-284,293,562,160,0,()=>tr(0,151*(1-q),1,()=>bubble(-265,308,451,130,false,()=>{tx('Quelle surface',-236,358,37);tx('et quelle ville ?',-236,403,37)})));
 if(r)clip(-190,451,478,130,0,()=>tr(0,130*(1-r),1,()=>bubble(-93,464,355,93,true,()=>{
 if(f<240)mid('80 m²',3,525,41,white,620);tx('à Lyon',88,525,40,white,490)})));
 });
}
function transferSurface(){
 let p=s(240,277),x=mix(X+3,X,p),y=mix(403,388,p),sz=mix(41,104,p);
 alpha(1-s(264,277),()=>box(x-91-93*p,y-61-49*p,182+186*p,93+60*p,31,blue));
 mid('80 m²',x,y,sz,white,620)
}
function calc(){
 ground(1);const enter=snap(263,292),exit=s(355,385);
 tr(X,0,1,()=>{
 alpha(1-exit,()=>{
 mid('Surface',0,275,37,'#b3b4be',510);if(f>=277)mid('80 m²',0,388,104,white,620);
 clip(-280,432,560,207,0,()=>tr(0,209*(1-enter),1,()=>{mid('Votre tarif',0,492,37,'#b3b4be',510);mid('25 €/m²',0,595,92,white,600);mid('×',-226,586,60,'#999aa3',400)}));
 line(-253,659,-253+506*enter,659,'#777781',2);mid('Total HT',0,902,38,'#b3b4be',540)
 });
 if(f<367){let v=Math.round(2000*s(285,338)),str=(''+v).replace(/(\d)(\d{3})$/,'$1 $2');
 clip(-316,670,632,177,0,()=>mid(str+' €',0,808+198*(1-snap(282,301)),125,white,645))}
 })
}
function transferPrice(){
 const p=s(367,415);font(42,645);
 let x=X+(238-g.measureText('2 000 €').width/2)*p;
 mid('2 000 €',x,808-191*p+14*Math.sin(Math.PI*p),125-83*p,f<384?white:ink,645)
}
function estimate(){
 ground();let open=snap(379,415),b=s(435,484),fly=s(502,536);
 tr(X,557+105*(1-open)-93*b-1080*fly,1+.059*b,()=>{
 paper(-303,-391,606,884,40,1.2);
 icon(-218,-295,64);tx('Devis D-042',-162,-278,48,ink,655);
 tx('Camille Martin',-235,-198,36,ink,530);line(-234,-151,234,-151);
 tx('Isolation des combles',-235,-79,38,ink,580);tx('80 m² × 25 €/m²',-235,-25,32,sub);
 const settle=snap(397,418);
 alpha(settle,()=>{line(-237,5,237,5);tx('Total HT',-235,60,32,sub)});
 if(f>=415)right('2 000 €',238,60,42,ink,645);
 let show=snap(403,426);
 clip(-246,96,492,113,0,()=>tr(0,125*(1-show),1,()=>{
 line(-237,98,237,98);tx('Total TTC',-235,167,38,ink,600);right('2 110 €',238,167,46,ink,670)}));
 if(f<502){let ready=snap(399,427);alpha(ready,()=>control(0,288+60*(1-ready),463,91,'Envoyer au client',500));pointer(82,299,461,500)}
 })
}
function send(){
 const p=s(502,532),q=s(519,549);
 tr(X,769-247*p-217*q,1-.57*q,()=>{
 const w=mix(490,236,p),h=mix(96,157,p);paper(-w/2,-h/2,w,h,29,1,blue);
 alpha(1-s(502,513),()=>mid('Envoyer au client',0,11,32,white,590));
 alpha(s(510,520),()=>{line(-95,-48,0,21,white,7);line(0,21,95,-48,white,7);line(-93,48,-39,0,white,5);line(93,48,39,0,white,5)})
 })
}

function phone(){
ground(1);const a=snap(523,564),z=.824+.18*s(550,599)-.08*s(655,680);
tr(X,502+1140*(1-a)-125*s(552,603)-35*s(610,645)-1080*go(678,703),z,()=>{
let metal=grad(-340,0,340,0,'#44444a','#eae9ed','#44464b','#15151b','#626268','#f7f8ff','#333339');paper(-348,-393,696,1169,104,1,metal);box(-342,-388,684,1159,99,'#101014');box(-329,-374,658,1130,87,white);
box(-98,-351,196,54,30,'#080809');icon(-244,-219,57);tx('Devis D-042',-188,-202,48,ink,645);line(-270,-146,270,-146);
tx('Isolation des combles',-267,-76,33);right('80 m²',267,-76,32,sub);line(-270,-36,270,-36);
tx('Total TTC',-267,40,38,ink,630);right('2 110 €',267,40,43,ink,660);
tx('Bon pour accord',-264,133,30,sub,510);save(()=>{g.setLineDash([6,7]);box(-269,165,538,158,26,'#fafafd','#c3c4cf',2)});
tr(0,239,1.04,()=>strokes.forEach((v,j)=>{let o=snap([580,593,596,625,629][j],[595,596,627,631,633][j]);if(!o)return;save(()=>{let len=[185,5,727,41,4][j];g.setLineDash([len*o,1000]);path(v,null,'#172443',4)})}));
box(-193,517,386,64,32,"#f1f1f5");mid("quottra.fr/d/D-042",0,558,26,sub);box(-103,730,206,9,5,ink);let p=s(644,659);if(p<1)control(0,406,538,92,'Accepter le devis',643);
clip(-269,360,538*p,92,25,()=>{box(-269,360,538,92,25,'#e2f6e8');mid('Devis accepté',19,418,34,green,610);check(-127,406,snap(651,669),1.25)});
alpha(Math.sin(Math.PI*t(634,652)),()=>circ(143,410,16+26*t(634,652),'#ffffff55','#fff',2))
})}
function paid(){
 ground(1);const p=snap(912,941),q=s(940,966),r=s(985,1020);
 tr(X,0,1,()=>{
 alpha(1-r,()=>{
 mid('Facture F-042',0,405-100*r+110*(1-p),47,'#b4b5c2',510);
 if(f>=940)mid('2 110 €',0,623-56*r,130,white,665);
 alpha(snap(923,939),()=>clip(-246,715,492,110,55,()=>{
 box(-246,715,492,110,55,'#ffffff11');
 mid('En attente',0,785-126*q,46,'#ffc471',520);
 mid('Paiement reçu',26,785+126*(1-q),46,'#71e797',570);check(-164,768+126*(1-q),snap(955,976),1.85,'#71e797')}))
 })
 })
}
function ending(){
 let a=s(1000,1047),b=snap(1046,1085),d=snap(1082,1129);
 tr(X-155*b,605-157*d,1,()=>{
 let size=mix(211,98,b);if(a>.16){let h=size*clamp((a-.16)/.84);box(-h/2,-h/2,h,h,h/4,grad(-65,-65,70,70,'#6960fa','#493edc'))}
 for(let j=0;j<3;j++){let p=s(1000+j*3,1034+j*4),k=size/24,x=mix(-237,-6*k,p),y=mix(252+j*41,(j-1)*5*k,p),w=mix(474,[11,13,8][j]*k,p);
 let reveal=snap(992+j*2,1007+j*2);
 if(reveal)line(x,y,x+w*reveal,y,white,mix(4,k*2,p))}
 clip(size*.62,-72,423,133,0,()=>tx('Quottra',70-365*(1-b),32,87,white,650))
 });
 if(f>1082){
 clip(0,563,720,126,0,()=>mid('14 jours gratuits',X,645+124*(1-d),61,white,590));
 clip(0,705,720,130,0,()=>mid('quottra.fr',X,771+127*(1-snap(1098,1143)),52,'#c4c5d0',550))}
}
function frame(n){
 g.reset();f=n;let k=C.width/720;g.setTransform(k,0,0,k,0,0);g.lineCap='round';g.lineJoin='round';g.textBaseline='alphabetic';
 if(f<96)intro();else if(f<264)chat();else if(f<384)calc();else if(f<526)estimate();else if(f<696)phone();else if(f<912)documentShot();else paid();
 if(f>=78&&f<112)selection();
 if(f>=240&&f<277)transferSurface();
 if(f>=367&&f<415)transferPrice();
 if(f>=502&&f<549)send();
 if(f>=875&&f<940)movingTotal();
 if(f>=992)ending()
}
const originalSeek=window.__seek;window.__seek=v=>{originalSeek(v);if(window.__mdSnap!==false)frame(Math.round(v*60*1000)/1000)};
[96,264,384,526,696,912,1032].forEach((at,i)=>M.mark(at,'cut',['Demande','Calcul','Devis','Accord','Facture','Paiement','Quottra'][i]));
window.__ready=Promise.all([document.fonts.load('550 52px Inter'),document.fonts.load('680 72px Inter')]).then(()=>window.__seek(0));
