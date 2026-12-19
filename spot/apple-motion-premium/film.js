// Quottra — film 20 s. Composition vectorielle fondée sur les maquettes Apple.
// Une surface continue devient document, conversation, calcul, téléphone, facture et CTA.
const canvas=document.querySelector('canvas');canvas.width=2560;canvas.height=1440;
let ctx=canvas.getContext('2d',{alpha:false});
const W=1280,H=720,BG='#f5f5f7',INK='#1d1d1f',GRAY='#86868b',BLUE='#0077ed',PURPLE='#5141eb',GREEN='#168b3d';
const cuts=[0,1.8,5.1,7.3,9.9,12.7,15.7,17.4,20];
const boxes=[{x:200,y:244,w:500,h:365,r:20},{x:300,y:190,w:470,h:420,r:24},{x:240,y:240,w:800,h:310,r:26},{x:260,y:197,w:760,h:430,r:22},{x:770,y:90,w:270,h:555,r:48},{x:260,y:197,w:760,h:430,r:22},{x:340,y:300,w:600,h:198,r:25},{x:510,y:474,w:260,h:60,r:30}];
const clamp=x=>Math.max(0,Math.min(1,x)),mix=(a,b,p)=>a+(b-a)*p;
const ease=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10)};
const E=(t,a,b)=>ease((t-a)/(b-a));
const out=x=>1-Math.pow(1-clamp(x),4);
function save(f){ctx.save();f();ctx.restore()}
const pool=[];let depth=0;
function alpha(a,f){if(a<=.00001)return;if(a>=.99999){save(f);return}let par=ctx,layer=pool[depth];if(!layer){let c=document.createElement('canvas');c.width=2560;c.height=1440;pool[depth]=layer={c,g:c.getContext('2d')}}depth++;let g=layer.g;g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,2560,1440);g.save();g.setTransform(par.getTransform());ctx=g;try{f()}finally{g.restore();ctx=par;depth--}par.save();par.setTransform(1,0,0,1,0,0);par.globalAlpha*=a;par.drawImage(layer.c,0,0);par.restore()}
function rr(x,y,w,h,r=0,fill='#fff',stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.lineWidth=1;ctx.strokeStyle=stroke;ctx.stroke()}}
function clip(x,y,w,h,r,f){save(()=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.clip();f()})}
function txt(s,x,y,size=18,color=INK,weight=400,align='left'){ctx.font=`${weight} ${size}px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif`;ctx.textAlign=align;ctx.textBaseline='alphabetic';ctx.fillStyle=color;ctx.fillText(s,x,y)}
function rule(x,y,w,color='#e8e8ed'){ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+w,y);ctx.stroke()}
function line(x1,y1,x2,y2,color=GRAY,width=2){ctx.strokeStyle=color;ctx.lineWidth=width;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke()}
function circ(x,y,r,fill,stroke,width=1){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.lineWidth=width;ctx.strokeStyle=stroke;ctx.stroke()}}
function zoom(cx,cy,s,dx,dy,f){save(()=>{ctx.translate(cx+dx,cy+dy);ctx.scale(s,s);ctx.translate(-cx,-cy);f()})}
function shadow(x,y,w,h,r,fill='#fff',a=1){save(()=>{ctx.shadowColor=`rgba(18,18,30,${.16*a})`;ctx.shadowBlur=65;ctx.shadowOffsetY=25;rr(x,y,w,h,r,fill)})}
function check(x,y,s,p=1,color=GREEN){const a=clamp(p*2),b=clamp(p*2-1);line(x,y,x+5*s*a,y+5*s*a,color,2.4*s);if(b>0)line(x+5*s,y+5*s,x+(5+10*b)*s,y+(5-12*b)*s,color,2.4*s)}
function icon(x,y,size){let k=size/20;save(()=>{ctx.translate(x,y);ctx.scale(k,k);rr(0,0,20,20,5,PURPLE);line(5,6,12.5,6,'#fff',1.7);line(5,10,14,10,'#fff',1.7);line(5,14,10.7,14,'#fff',1.7)})}
function logo(x,y,size,color=INK){icon(x,y,size);txt('Quottra',x+size*1.25,y+size*.83,size*.87,color,650)}
function badge(label,x,y,w,color=GREEN,bg='#e8f7ec',a=1){alpha(a,()=>{rr(x,y,w,30,15,bg);txt(label,x+w/2,y+20,13,color,550,'center')})}
function cursor(x,y,a=1,press=0){alpha(a,()=>zoom(x,y,1-.08*press,0,0,()=>{ctx.shadowColor='#0003';ctx.shadowBlur=3;ctx.shadowOffsetY=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+1,y+22);ctx.lineTo(x+6,y+17);ctx.lineTo(x+10,y+25);ctx.lineTo(x+14,y+23);ctx.lineTo(x+10,y+15);ctx.lineTo(x+18,y+14);ctx.closePath();ctx.fillStyle='#171719';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.stroke()}))}
const tap=(t,a)=>Math.sin(Math.PI*clamp((t-a)/.18))**2;
function head(lines,x,y,size,t,start=0,align='center',color=INK){lines.forEach((s,j)=>{let p=out((t-start-j*.07)/.4);clip(x-(align==='center'?580:0),y+j*size*1.06-size*.95,1160,size*1.12,0,()=>alpha(p,()=>txt(s,x,y+j*size*1.06+45*(1-p),size,j===1?GRAY:color,680,align)))})}
function topbar(w,label){rr(0,0,w,37,0,'#f1f1f4');[ '#ff6057','#ffbd2e','#28c840'].forEach((c,j)=>circ(18+j*16,18.5,4.2,c));txt(label,w/2,23,11,'#6e6e73',450,'center');rule(0,37,w)}
function button(label,x,y,w,h=40,fill=BLUE,color='#fff',scale=1){zoom(x+w/2,y+h/2,scale,0,0,()=>{rr(x,y,w,h,10,fill);txt(label,x+w/2,y+h/2+5,15,color,600,'center')})}
function miniDocument(x,y,w,h,invoice=false){shadow(x,y,w,h,18);clip(x,y,w,h,18,()=>{save(()=>{ctx.translate(x,y);topbar(w,invoice?'Tableur factures.xlsx':'Logiciel de devis');txt(invoice?'Facture F-042':'Devis D-042',27,83,24,INK,650);txt('Camille Martin',27,114,14,GRAY);rule(27,140,w-54);txt('Isolation des combles',27,170,15,INK,500);txt('80 m²',w-27,170,15,GRAY,450,'right');rule(27,190,w-54);txt('Total HT',27,223,13,GRAY);txt('2 000 €',w-27,225,22,INK,650,'right');rule(27,245,w-54);txt('Total TTC',27,275,14,INK,600);txt('2 110 €',w-27,277,24,INK,650,'right');})})}
function bubble(s,x,y,w,h,color=BLUE,ink='#fff',size=17){rr(x,y,w,h,17,color);let lines=s.split('\n');lines.forEach((v,j)=>txt(v,x+17,y+27+j*23,size,ink,500))}
function paperData(w,mode,l,withHeader=true){
 if(withHeader)topbar(w,'app.quottra.fr');
 const left=34,right=w-34;
 const isInvoice=mode==='invoice';
 txt(isInvoice?'Facture':'Devis',left,70,12,GRAY,500);
 txt(isInvoice?'Facture F-042':'Devis D-042',left,100,26,INK,650);
 txt('Camille Martin',left,134,15,INK,550);txt('Lyon',left+130,134,14,GRAY);
 let p=E(l,.1,.36);if(mode==='quote')button('Envoyer au client',w-202,62,168,41,BLUE,'#fff',1-.035*tap(l,1.79));
 else {let q=E(l,.82,1.12);if(l<1.12){alpha(1-q,()=>button('Créer la facture',w-196,62,162,41,BLUE,'#fff',1-.035*tap(l,.73)))}alpha(q,()=>button('✓ Facture créée',w-196,62,162,41,'#e8f7ec',GREEN));}
 const ys=[174,214,273,308,355];
 txt('Désignation',left,ys[0],12,GRAY);txt('Qté',w-264,ys[0],12,GRAY);txt('P.U.',w-184,ys[0],12,GRAY);txt('Total',right,ys[0],12,GRAY,400,'right');rule(left,186,w-68);
 let entries=[()=>{txt('Isolation des combles',left,ys[1],17,INK,500);txt('80 m²',w-264,ys[1],16,GRAY);txt('25 €',w-184,ys[1],16,GRAY);txt('2 000 €',right,ys[1],17,INK,550,'right');rule(left,235,w-68)},()=>{txt('Total HT',w-245,ys[2],16,GRAY);txt('2 000 €',right,ys[2],18,INK,550,'right')},()=>{txt('TVA 5,5 %',w-245,ys[3],16,GRAY);txt('110 €',right,ys[3],17,INK,500,'right');rule(w-245,326,211)},()=>{txt('Total TTC',w-245,ys[4],20,INK,650);txt('2 110 €',right,ys[4],25,INK,700,'right')}];
 entries.forEach((f,j)=>{let a=mode==='quote'?(j===1?(l>=.2?1:0):out((l-.14-j*.06)/.3)):1;alpha(a,()=>{save(()=>{ctx.translate(0,12*(1-a));f()})});if(isInvoice){let q=E(l,1.18+j*.07,1.5+j*.07);alpha(Math.sin(Math.PI*q)*.12,()=>rr(left,ys[j+1]-23,w-68,33,5,BLUE))}});
}
function sceneContent(i,t,b){let l=t-cuts[i],w=boxes[i].w,h=boxes[i].h;
 if(i===0){topbar(w,'Logiciel de devis');txt('Devis D-042',30,86,26,INK,650);txt('Camille Martin',30,119,15,GRAY);rule(30,145,w-60);txt('Isolation des combles',30,177,16,INK,500);txt('80 m²',w-30,177,16,GRAY,500,'right');rule(30,201,w-60);txt('Total HT',30,235,16,GRAY);txt('2 000 €',w-30,235,25,INK,650,'right');rule(30,263,w-60);txt('Total TTC',30,301,17,INK,600);txt('2 110 €',w-30,302,27,INK,650,'right');}
 if(i===1){icon(23,23,25);txt('Assistant Quottra',61,43,17,INK,650);circ(w-83,35,3.5,GREEN);txt('En ligne',w-71,40,12,GREEN);rule(0,65,w);let shift=E(l,.64,1.02)*47;
 let a=out((l-.06)/.28);alpha(a,()=>bubble('Je veux isoler mes combles.',w-349,132-shift+20*(1-a),325,48));
 let q=out((l-.75)/.3);alpha(q,()=>bubble('Quelle surface, et dans quelle ville ?',23,151+20*(1-q),w-46,49,'#f2f2f5',INK,16));
 let r=out((l-1.32)/.3);alpha(r,()=>bubble('80 m², à Lyon',w-213,216+20*(1-r),189,48));
 rr(23,h-63,w-46,42,21,'#fff','#e0e0e6');txt('Écrivez votre message…',39,h-36,15,'#a0a0a6');
 alpha(E(l,2.1,2.42),()=>{rr(23,269,w-46,62,14,'#f5f5f7');circ(50,300,15,'#e8f7ec');check(43,300,.8,1);txt('Camille Martin',77,295,15,INK,600);txt('Nouveau prospect qualifié',77,315,13,GRAY);});}
 if(i===2){txt('CHIFFRAGE AUTOMATIQUE',w/2,40,12,GRAY,600,'center');let a=out((l+.05)/.36),q=out((l-.18)/.36);alpha(a,()=>{txt('Surface client',70,84,14,GRAY);txt('80 m²',70,135+18*(1-a),44,INK,650)});alpha(q,()=>{txt('Votre tarif',w-280,84,14,GRAY);txt('25 € / m²',w-280,135+18*(1-q),44,INK,650)});txt('×',w/2,125,32,GRAY,350,'center');rule(34,161,w-68);txt('Total HT',34,219,16,GRAY);const k=out((l-.43)/.66);txt(Math.round(k*2000).toLocaleString('fr-FR')+' €',w/2,260,72,INK,700,'center');}
 if(i===3){paperData(w,'quote',l);let c=E(l,1.2,1.65);alpha(E(l,1.15,1.32)*(1-E(l,2.06,2.24)),()=>cursor(mix(505,w-120,c),mix(300,85,c),1,tap(l,1.79)));}
 if(i===4){rr(88,13,94,25,13,'#000');txt('[VOTRE ENTREPRISE]',26,76,10,GRAY);txt('Devis D-042',26,103,23,INK,650);txt('Pour Camille Martin',26,126,13,GRAY);rule(26,146,w-52);let rows=[['Isolation des combles','80 m²'],['Prix unitaire','25 € / m²'],['Total HT','2 000 €'],['TVA 5,5 %','110 €']];rows.forEach((r,j)=>{txt(r[0],26,174+31*j,12,GRAY);txt(r[1],w-26,174+31*j,13,INK,450,'right');rule(26,185+31*j,w-52)});txt('Total TTC',26,313,17,INK,650);txt('2 110 €',w-26,313,20,INK,650,'right');ctx.setLineDash([3,3]);rr(26,355,w-52,69,12,'#fff','#cdced5');ctx.setLineDash([]);let p=E(l,.32,1.0);save(()=>{ctx.translate(30,365);signature(p,1.28)});let q=E(l,1.43,1.63);let sc=1-.035*tap(l,1.31);button('Accepter et signer',26,441,w-52,43,BLUE,'#fff',sc);alpha(q,()=>button('✓ Devis accepté',26,441,w-52,43,'#e8f7ec',GREEN));rr(19,501,w-38,29,14,'#f2f2f5');txt('quottra.fr/d/D-042',w/2,520,11,'#6e6e73',400,'center');if(l>1.0&&l<1.75){let p=E(l,1.0,1.2);cursor(mix(220,142,p),mix(410,461,p),1-E(l,1.54,1.75),tap(l,1.31));}}
 if(i===5){let q=E(l,.87,1.14);paperData(w,'invoice',l);rr(30,49,330,63);clip(30,49,330,30,0,()=>{txt('Devis accepté',34,70-32*q,12,GREEN);txt('Facture',34,70+32*(1-q),12,GRAY)});clip(30,78,350,34,0,()=>{txt('Devis D-042',34,100-38*q,26,INK,650);txt('Facture F-042',34,100+38*(1-q),26,INK,650)});let p=E(l,.22,.59);cursor(mix(500,w-120,p),mix(260,83,p),E(l,.16,.3)*(1-E(l,.98,1.16)),tap(l,.73));}
 if(i===6){txt('FACTURE F-042',30,39,12,GRAY,600);txt('Camille Martin',30,79,22,INK,600);txt('2 110 €',w-30,87,44,INK,700,'right');rule(30,111,w-60);let p=E(l,.03,.35);alpha(1-p,()=>badge('En attente',30,135,118,'#ac6100','#fff3e4'));alpha(p,()=>{badge('✓ Payée',30,135,101);txt('Paiement reçu',150,155,15,GRAY)});}
 if(i===7){txt('Créer mon compte',w/2,38,19,'#fff',600,'center');}
}
// Signature dessinée, sans image de main ou vidéo réelle.
let path=[];
function bz(a,b,c,d){for(let j=0;j<=32;j++){let p=j/32,z=1-p;path.push([z*z*z*a[0]+3*z*z*p*b[0]+3*z*p*p*c[0]+p*p*p*d[0],z*z*z*a[1]+3*z*z*p*b[1]+3*z*p*p*c[1]+p*p*p*d[1]])}}
bz([26,9],[5,-7],[-8,40],[28,24]);bz([28,24],[34,19],[32,22],[34,25]);bz([40,26],[52,5],[54,-7],[51,26]);bz([51,26],[64,0],[76,-1],[66,26]);bz([66,26],[85,6],[91,11],[82,24]);bz([82,24],[72,31],[75,15],[84,17]);bz([84,17],[83,39],[95,6],[98,17]);bz([98,17],[112,0],[94,32],[108,23]);bz([108,23],[120,2],[119,0],[112,25]);bz([112,25],[109,38],[127,6],[125,16]);bz([125,16],[118,37],[139,6],[138,16]);bz([138,16],[133,35],[148,23],[154,17]);
function signature(p,s){let len=Math.floor(clamp(p)*path.length);if(len<2)return;ctx.beginPath();ctx.moveTo(path[0][0]*s,path[0][1]*s);for(let j=1;j<len;j++)ctx.lineTo(path[j][0]*s,path[j][1]*s);ctx.strokeStyle='#283c5c';ctx.lineWidth=1.65;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke()}
function locationCard(t,a=1){let l=t-1.8,p=out((l-1.62)/.42);if(p<=0)return;let away=E(t,4.9,5.3);alpha(a*p*(1-away),()=>zoom(971,407,mix(.8,1,p)*(1-.2*away),40*(1-p),35*(1-p),()=>{shadow(836,265,280,284,24);clip(836,265,280,284,24,()=>{rr(836,265,280,284,0,'#f1eee8');rr(851,284,67,61,7,'#cbe6bb');ctx.fillStyle='#a7d6e0';ctx.beginPath();ctx.moveTo(1077,265);ctx.lineTo(1120,265);ctx.lineTo(1030,550);ctx.lineTo(984,550);ctx.closePath();ctx.fill();line(836,409,1116,409,'#fff',9);line(943,265,943,549,'#fff',9);line(835,501,1116,501,'#fbd77c',8);let r=E(l,1.77,2.2);circ(977,408,87*r,'#007aff1c',BLUE,1.5);circ(977,408,11,BLUE,'#fff',3);rr(851,279,117,29,14,'#fff');txt('Lyon · 25 km',910,298,12,INK,500,'center');badge('Dans votre zone',861,502,229,GREEN,'#fff',E(l,2.05,2.4));});}));}
function secondary(t){let p=out((t-.18)/.4),end=E(t,1.48,1.98);alpha(p*(1-end),()=>zoom(897,445,mix(.86,1,p),-220*end,14*(1-p),()=>miniDocument(710,287,374,315,true)));let a=out((t-.56)/.3)*(1-end);alpha(a,()=>{rr(580,625,150,32,16,'#e9e9ee');txt('Copier · Coller',655,647,13,GRAY,500,'center');});}
function titles(i,t,a=1){let l=t-cuts[i];alpha(a,()=>{
 if(i===0){head(['Encore à recopier ?'],640,145,65,l);alpha(out((l-.15)/.35),()=>txt('Vos devis. Puis vos factures. Les mêmes infos.',640,190,21,GRAY,400,'center'));}
 if(i===1)head(['Une demande. Tout démarre.'],640,130,54,l);
 if(i===2)head(['Le devis se chiffre.'],640,145,64,l,0,'center','#f5f5f7');
 if(i===3)head(['Vérifiez. Envoyez.'],640,130,63,l);
 if(i===4){head(['Votre client','signe en ligne.'],105,310,59,l,.03,'left');alpha(out((l-.22)/.35),()=>txt('Depuis son téléphone.',108,445,22,GRAY));}
 if(i===5)head(['Un clic. La facture.'],640,130,63,l);
 if(i===6)head(['Et c’est payé.'],640,204,76,l,0,'center','#f5f5f7');
 if(i===7){let p=out((l-.08)/.4);alpha(p,()=>logo(529,207+18*(1-p),46,'#f5f5f7'));head(['14 jours gratuits.'],640,365,82,l,.14,'center','#f5f5f7');alpha(out((l-.25)/.4),()=>txt('Sans carte bancaire.  quottra.fr',640,416,21,'#a1a1a6',400,'center'));}
 });}
function blendBox(a,b,p){let r={};for(let k of ['x','y','w','h','r'])r[k]=mix(a[k],b[k],p);return r}
function surface(b,phone,cta,t){let entry=out(t/.5);let x=b.x,y=b.y+45*(1-entry),w=b.w,h=b.h,r=b.r;let fill=cta>0?`rgb(${mix(255,0,cta)},${mix(255,119,cta)},${mix(255,237,cta)})`:'#fff';alpha(entry,()=>{shadow(x,y,w,h,r,phone>.001?'#29292b':fill,1);if(phone>.001){let k=8*phone;rr(x+k,y+k,w-2*k,h-2*k,r-k,fill)}else rr(x,y,w,h,r,fill)});return{x,y,w,h,r};}
function content(i,t,b,a){alpha(a,()=>{const z=boxes[i],x=b.x+(b.w-z.w)/2,y=b.y+(b.h-z.h)/2;clip(b.x+7*(i===4),b.y+7*(i===4),b.w-14*(i===4),b.h-14*(i===4),Math.max(1,b.r-5),()=>save(()=>{ctx.translate(x,y);sceneContent(i,t,b)}))})}
function moneyCarry(t){if(t<7.1||t>7.5)return;let p=E(t,7.1,7.5);txt('2 000 €',mix(640,954,p),mix(500,470,p),mix(72,18,p),INK,mix(700,550,p),'center')}
function sendCarry(t){if(t<9.7||t>10.23)return;let p=E(t,9.7,10.23);let x=mix(902,905,p)+190*Math.sin(Math.PI*p),y=mix(279,200,p)-70*Math.sin(Math.PI*p),w=mix(168,48,E(p,0,.4));alpha(1-E(p,.72,1),()=>{rr(x-w/2,y-20,w,40,11,BLUE);alpha(1-E(p,0,.3),()=>txt('Envoyer au client',x,y+5,15,'#fff',600,'center'));alpha(E(p,.15,.4),()=>{line(x-13,y-7,x,y+3,'#fff',1.8);line(x,y+3,x+13,y-7,'#fff',1.8);rr(x-14,y-10,28,21,3,null,'#fff')})});}
function surfaceCarry(t){
 if(t<4.9||t>5.3)return;let p=E(t,4.9,5.3),x=mix(557,293,p),y=mix(406,329,p),w=mix(189,182,p),h=mix(48,61,p);
 alpha(1-E(p,.55,1),()=>rr(x,y,w,h,17,BLUE));
 let c=E(p,.3,1),color=`rgb(${mix(255,29,c)},${mix(255,29,c)},${mix(255,31,c)})`;
 txt('80 m²',mix(574,310,p),mix(433,375,p),mix(17,44,p),color,mix(500,650,p));
 alpha(1-E(p,0,.4),()=>txt(', à Lyon',mix(624,390,p),mix(433,375,p),17,'#fff',500));
}
// Nouvelle réalisation : caméras indépendantes, détails en plein cadre et raccords de matière.
const N=[0,1.35,4.15,6.4,8.5,11.55,14.95,17.1,20];
const D=N.slice(1).map((v,i)=>v-N[i]);
const cam=(x,y,s,tx=640,ty=420)=>({x,y,s,tx,ty});
function camMix(a,b,p){let c={};for(const k of ['x','y','s','tx','ty'])c[k]=mix(a[k],b[k],p);return c}
function camera(i,l){
 if(i===0)return camMix(cam(640,430,.94,640,460),cam(675,450,1.18,640,445),E(l,.05,1.0));
 if(i===1){const a=cam(635,390,1.36,620,450),b=cam(650,430,2.12,640,425);return camMix(a,b,E(l,1.75,2.56));}
 if(i===2){return camMix(cam(640,360,1.3,640,395),cam(640,490,2.05,640,430),E(l,.85,1.63));}
 if(i===3){return camMix(cam(954,470,2.08,640,415),cam(902,279,2.12,760,365),E(l,.17,1.05));}
 if(i===4){let a=cam(905,365,.94,940,390),b=cam(905,505,2.48,940,435);let c=camMix(a,b,E(l,.12,.87));return camMix(c,cam(905,540,2.48,940,435),E(l,1.35,1.8));}
 if(i===5){let a=cam(640,280,1.65,640,365),b=cam(640,410,1.04,640,430);let c=camMix(a,b,E(l,1.19,1.98));return camMix(c,cam(954,552,1.68,920,450),E(l,2.43,3.2));}
 if(i===6)return camMix(cam(640,400,1.22,640,420),cam(640,400,1.42,640,420),E(l,.15,1.55));
 return cam(640,360,1,640,360);
}
function project(c,x,y){return{x:c.tx+(x-c.x)*c.s,y:c.ty+(y-c.y)*c.s}}
function world(c,f){save(()=>{ctx.translate(c.tx,c.ty);ctx.scale(c.s,c.s);ctx.translate(-c.x,-c.y);f()})}
function phase(i,l){if(i===0)return l;if(i===1)return l*1.1;if(i===2)return l*1.05;if(i===3)return l*1.28;if(i===4)return Math.max(0,(l-.57)*1.45);if(i===5)return l*1.03;if(i===6)return l*.9;return l}
function odometer(l){
 ctx.font='700 72px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
 const chars=['2',' ','0','0','0',' ','€'],widths=chars.map(c=>ctx.measureText(c).width),total=widths.reduce((a,b)=>a+b,0);let x=400-total/2,digit=0;
 clip(x-2,195,total+4,75,0,()=>{chars.forEach((ch,k)=>{let cx=x+widths[k]/2;if(ch==='€')txt(ch,cx,260,72,INK,700,'center');else if(ch!==' '){let j=digit++,p=out((l-.38-j*.045)/(.43+j*.035)),dest=Number(ch),pos=mix((3+j)*10,dest,p),num=Math.floor(pos),f=pos-num;txt(String(num%10),cx,260-f*88,72,INK,700,'center');txt(String((num+1)%10),cx,348-f*88,72,INK,700,'center');}x+=widths[k];});});
}

function drawAsset(i,l,hide){let b=boxes[i],ph=phase(i,Math.max(0,l));
 if(i===0){miniDocument(190,245,500,365,false);miniDocument(710,285,374,315,true);let q=E(l,.18,.55);alpha(q,()=>{rr(569,618,150,33,16,'#e9e9ee');txt('Copier · Coller',644,640,13,GRAY,500,'center')});return;}
 if(i===7)return;
 shadow(b.x,b.y,b.w,b.h,b.r,i===4?'#252527':'#fff');
 if(i===4)rr(b.x+7,b.y+7,b.w-14,b.h-14,b.r-7,'#fff');
 clip(b.x+(i===4?8:0),b.y+(i===4?8:0),b.w-(i===4?16:0),b.h-(i===4?16:0),b.r-(i===4?8:0),()=>save(()=>{ctx.translate(b.x,b.y);sceneContent(i,cuts[i]+ph,b);
  if(i===2){rr(190,184,510,111,0,'#fff');if(hide!=='money')odometer(ph);if(hide==='area')rr(63,96,200,53,0,'#fff');alpha(E(l,.82,1.3),()=>{rr(0,0,800,184,0,'#fff');rr(0,184,180,105,0,'#fff');if(hide!=='money')txt('Votre devis · Total HT',400,184,15,GRAY,500,'center')});}
  if(i===1)alpha(E(l,1.75,2.25),()=>rr(0,0,b.w,65,0,'#fff'));
  if(i===1&&hide==='area')rr(255,215,193,51,0,'#fff');
  if(i===3&&hide==='money')rr(b.w-116,251,87,28,0,'#fff');
  if(i===3&&hide==='send')rr(b.w-204,60,172,46,0,'#fff');
  if(i===4&&hide==='accepted')rr(24,438,b.w-48,48,0,'#fff');
  if(i===5){
   if(hide==='accepted')rr(32,52,150,23,0,'#fff');
   if(hide==='paid')rr(b.w-150,330,118,35,0,'#fff');
   [214,273,308,355].forEach((y,j)=>{let p=E(ph,1.2+j*.075,1.48+j*.075);let x=j===0?19:b.w-265;alpha(p,()=>{circ(x,y-6,9,'#e8f7ec');check(x-4,y-6,.5,p)})});
  }
  if(i===6&&hide==='paid')rr(b.w-224,43,199,57,0,'#fff');
  if(i===6&&hide==='brand')rr(27,131,112,39,0,'#fff');
 }));

}
function shot(i,l,hide,dx=0,dy=0,s=1,a=1){alpha(a,()=>zoom(640,420,s,dx,dy,()=>{world(camera(i,clamp(l/D[i])*D[i]),()=>drawAsset(i,l,hide));if(i===1){zoom(977,407,.9,95,-140,()=>locationCard(cuts[1]+Math.min(3,phase(1,l)+.35)));}}))}

function label(lines,x,y,size,color=INK,align='center',a=1){alpha(a,()=>lines.forEach((v,j)=>txt(v,x,y+j*size*1.05,size,j===1?GRAY:color,680,align)))}
function hud(i,l,a=1){let on=out((l+.05)/.25);alpha(a*on,()=>{
 if(i===0){label(['Encore à recopier ?'],640,125,65);txt('Les mêmes infos. Encore et encore.',640,171,21,GRAY,450,'center');}
 if(i===1)label(['Une demande. Déjà qualifiée.'],640,113,51,INK,'center',1-E(l,1.58,1.95));
 if(i===2)label(['Chiffré. Automatiquement.'],640,132,54,'#f5f5f7','center',1-E(l,.85,1.3));
 if(i===3)label(['Un devis. Prêt à partir.'],640,108,52,INK,'center',E(l,.7,1.03));
 if(i===4){label(['Signé.','En ligne.'],64,306,74,INK,'left');txt('Depuis son téléphone.',68,496,22,GRAY);}
 if(i===5){const p=E(l,1.4,1.67);alpha(1-p,()=>label(['Un clic. Facturé.'],640,118-25*p,60));alpha(p*(1-E(l,2.4,2.8)),()=>label(['Rien à ressaisir.'],640,118+25*(1-p),60));}
 if(i===6)label(['Payé.'],640,180,88,'#f5f5f7');
 });}
function moneyText(s,x,y,size,color=INK,weight=650){txt(s,x,y,size,color,weight,'center')}
function areaTransfer(p){const ca=camera(1,D[1]),cb=camera(2,0),a=project(ca,574,433),b=project(cb,310,375),ra=project(ca,557,406),rb=project(cb,293,329);const x=mix(a.x,b.x,p),lift=35*Math.sin(Math.PI*p),y=mix(a.y,b.y,p)-lift,size=mix(17*2.12,44*1.3,p);let c=E(p,.3,.85);alpha(1-E(p,.6,1),()=>rr(mix(ra.x,rb.x,p),mix(ra.y,rb.y,p)-lift,mix(189*2.12,182*1.3,p),mix(48*2.12,61*1.3,p),mix(36,20,p),BLUE));txt('80 m²',x,y,size,`rgb(${mix(255,29,c)},${mix(255,29,c)},${mix(255,31,c)})`,650);alpha(1-E(p,0,.24),()=>txt(', à Lyon',x+103,y,17*2.12,'#fff',500));}

function amountTransfer(j,p){let a,b,s1,s2,str;
 if(j===3){a=project(camera(2,D[2]),640,500);b=project(camera(3,0),954,470);s1=72*2.05;s2=18*2.08;str='2 000 €';}
 else {a=project(camera(5,D[5]),944.2184,552);b=project(camera(6,0),836.9746,387);s1=25*1.68;s2=44*1.22;str='2 110 €';}
 const x=mix(a.x,b.x,p),y=mix(a.y,b.y,p)-18*Math.sin(Math.PI*p),size=mix(s1,s2,p);if(j===6){alpha(1-E(p,.8,1),()=>shadow(x-155,y-63,310,88,15,'#fff',Math.sin(Math.PI*p)*.6));}moneyText(str,x,y,size,INK,j===3?mix(700,550,p):700);}
function sendTransfer(p){const a=project(camera(3,D[3]),902,279),b=project(camera(4,0),905,193);let x=mix(a.x,b.x,p)+105*Math.sin(Math.PI*p),y=mix(a.y,b.y,p)-110*Math.sin(Math.PI*p),w=mix(168*2.12,49,E(p,0,.48)),h=mix(41*2.12,42,E(p,0,.48));alpha(1-E(p,.82,1),()=>{shadow(x-w/2,y-h/2,w,h,mix(21,11,p),BLUE,.55);alpha(1-E(p,0,.3),()=>txt('Envoyer au client',x,y+11,31,'#fff',600,'center'));alpha(E(p,.14,.4),()=>{rr(x-15,y-11,30,22,3,null,'#fff');line(x-14,y-10,x,y+1,'#fff',1.8);line(x,y+1,x+14,y-10,'#fff',1.8)})});}
function acceptedTransfer(p){const a=project(camera(4,D[4]),905,552),b=project(camera(5,0),333.97,267);let x=mix(a.x,b.x,p),y=mix(a.y,b.y,p)-85*Math.sin(Math.PI*p),w=mix(218*2.48,210,p),h=mix(43*2.48,36,p);alpha(1-E(p,.82,1),()=>rr(x-w/2,y-h/2,w,h,mix(24,9,p),'#e8f7ec'));txt(p<.7?'✓ Devis accepté':'Devis accepté',x,y+mix(12,6,p),mix(15*2.48,19.8,p),GREEN,600,'center');}
function brandTransfer(p){let a=project(camera(6,D[6]),420,450),x=mix(a.x,568,p),y=mix(a.y,228,p),s=mix(101*1.42,46,p),h=mix(30*1.42,46,p);let c=E(p,.38,.9);rr(x-s/2,y-h/2,s,h,mix(21,12,p),`rgb(${mix(232,81,c)},${mix(247,65,c)},${mix(236,235,c)})`);alpha(1-E(p,.05,.4),()=>txt('✓ Payée',x,y+6,18,GREEN,550,'center'));alpha(E(p,.4,1),()=>{let k=46/20;save(()=>{ctx.translate(x-23,y-23);ctx.scale(k,k);line(5,6,12.5,6,'#fff',1.7);line(5,10,14,10,'#fff',1.7);line(5,14,10.7,14,'#fff',1.7)})});}
function endCard(l,iconOn=true){let p=out((l-.04)/.28);if(iconOn)icon(545,205,46);alpha(p,()=>txt('Quottra',602+28*(1-p),244,42,'#f5f5f7',650));head(['14 jours gratuits.'],640,368,84,l,.13,'center','#f5f5f7');alpha(out((l-.24)/.28),()=>txt('Sans carte bancaire.  quottra.fr',640,419,21,'#a1a1a6',400,'center'));let q=out((l-.32)/.3);alpha(q,()=>{rr(505,477+20*(1-q),270,59,30,BLUE);txt('Créer mon compte',640,515+20*(1-q),20,'#fff',600,'center')});}
function transition(j,p,t){let old=j-1;let lo=Math.min(D[old],Math.max(0,t-N[old])),ln=Math.max(0,t-N[j]);
 if(j===1){shot(0,lo,null,0,-140*p,1-.16*p,1-E(p,.05,.82));shot(1,ln,null,90*(1-p),650*(1-p),.9+.1*p,1);}
 if(j===2){shot(1,lo,'area',-980*p,0,1-.08*p,1);shot(2,ln,'area',0,740*(1-p),.95+.05*p,1);areaTransfer(p);}
 if(j===3){alpha(E(p,0,.25)*(1-E(p,.85,1)),()=>rr(0,0,1280,720,0,'#fff'));shot(2,lo,'money',0,-35*p,1,1-E(p,.63,1));let q=E(p,.1,.9),w=1280*q,h=950*q;clip(640-w/2,420-h/2,w,h,24,()=>shot(3,ln,'money'));amountTransfer(j,p);}
 if(j===4){shot(3,lo,'send',-1380*p,0,1,1);shot(4,ln,null,730*(1-p),0,1,1);sendTransfer(p);}
 if(j===5){shot(4,lo,'accepted',820*p,0,1,1);shot(5,ln,'accepted',-1450*(1-p),0,1,1);acceptedTransfer(p);}
 if(j===6){shot(5,lo,'paid',0,-930*p,1-.1*p,1);shot(6,ln,'paid',0,620*(1-p),.83+.17*p,1);amountTransfer(j,p);}
 if(j===7){shot(6,lo,'brand',0,140*p,1-.3*p,1-E(p,0,.7));brandTransfer(p);alpha(E(p,.5,1),()=>endCard(ln,false));}
 hud(old,lo,1-E(p,0,.32));if(j<7)hud(j,ln,E(p,.7,1));
}

function draw(t){ctx.setTransform(2,0,0,2,0,0);ctx.globalAlpha=1;
 let i=Math.min(7,N.findLastIndex(x=>t>=x)),j=0,p=0;for(let k=1;k<8;k++){if(Math.abs(t-N[k])<=.22){j=k;p=E(t,N[k]-.22,N[k]+.22);break;}}
 const dark=n=>[2,6,7].includes(n)?1:0;let d=j?mix(dark(j-1),dark(j),p):dark(i);ctx.fillStyle=`rgb(${245*(1-d)},${245*(1-d)},${247*(1-d)})`;ctx.fillRect(0,0,1280,720);
 if(j)transition(j,p,t);else if(i===7)endCard(t-N[7]);else{shot(i,t-N[i]);hud(i,t-N[i]);}
 if(t<1.05)alpha(1-E(t,.75,1.05),()=>logo(48,33,23));
 if(t>19.83)alpha(E(t,19.83,20),()=>rr(0,0,1280,720,0,'#000'));
}
window.start=async()=>{};
window.shot=(frame,format='jpeg')=>{draw(frame/60);return canvas.toDataURL('image/'+format,format==='jpeg'?.98:undefined).split(',')[1]};
window.drawTime=draw;
