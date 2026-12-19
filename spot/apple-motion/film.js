// Quottra — animation déterministe des 15 compositions fournies.
// Coordonnées de mise en page : 1280 × 720 ; export natif : 2560 × 1440.
const DUR=[3.5,2.5,3,3.5,3,3,3.5,3,2.5,3.5,2.5,2.5,3,3,4];
const START=DUR.map((_,i)=>DUR.slice(0,i).reduce((a,b)=>a+b,0));
const BG='#f5f5f7', BLUE='#007aff';
const canvas=document.querySelector('canvas');let ctx=canvas.getContext('2d',{alpha:false});
canvas.width=2560;canvas.height=1440;
let images=[], titles=[], subtitles=[], counters=[], brand, brandIcon, brandWord, brandSub, cta=[];
const clamp=x=>Math.max(0,Math.min(1,x));
const ease=x=>{x=clamp(x);return x*x*x*(x*(x*6-15)+10)};
const prog=(t,a,b)=>ease((t-a)/(b-a));
const lerp=(a,b,p)=>a+(b-a)*p;
function save(f){ctx.save();f();ctx.restore()}
const alphaPool=[];let alphaDepth=0;
function opacity(a,f){
 if(a<=0)return;if(a>=.99999){save(f);return;}
 // Composite a complete actor as one layer: masks stay opaque inside a fading window.
 const parent=ctx;let layer=alphaPool[alphaDepth];
 if(!layer){const c=document.createElement('canvas');c.width=2560;c.height=1440;layer={c,g:c.getContext('2d')};alphaPool[alphaDepth]=layer;}
 alphaDepth++;const g=layer.g;g.setTransform(1,0,0,1,0,0);g.clearRect(0,0,2560,1440);g.save();g.setTransform(parent.getTransform());ctx=g;
 try{f()}finally{g.restore();ctx=parent;alphaDepth--;}
 parent.save();parent.setTransform(1,0,0,1,0,0);parent.globalAlpha*=clamp(a);parent.drawImage(layer.c,0,0);parent.restore();
}
function rect(x,y,w,h,r=0,fill='#fff',stroke){ctx.beginPath();ctx.roundRect(x,y,w,h,r);if(fill){ctx.fillStyle=fill;ctx.fill()}if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke()}}
function clip(x,y,w,h,r,f){save(()=>{ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.clip();f()})}
function patch(n,x,y,w,h,dx=x,dy=y,dw=w,dh=h){ctx.drawImage(images[n-1],x*2,y*2,w*2,h*2,dx,dy,dw,dh)}
function sprite(s,dx=0,dy=0){ctx.drawImage(s.c,s.x+dx,s.y+dy,s.w,s.h)}
function text(s,x,y,size=14,color='#1d1d1f',weight=400,align='left'){ctx.font=`${weight} ${size}px Arial, sans-serif`;ctx.fillStyle=color;ctx.textAlign=align;ctx.textBaseline='alphabetic';ctx.fillText(s,x,y)}
function shadowBox(x,y,w,h,r,fill='#fff',strength=1){save(()=>{ctx.shadowColor=`rgba(0,0,0,${.17*strength})`;ctx.shadowBlur=42;ctx.shadowOffsetY=22;rect(x,y,w,h,r,fill)});}
function transform(cx,cy,s,dx,dy,f){save(()=>{ctx.translate(cx+dx,cy+dy);ctx.scale(s,s);ctx.translate(-cx,-cy);f()})}
function unmatte(n,x,y,w,h){const c=document.createElement('canvas');c.width=w*2;c.height=h*2;const g=c.getContext('2d');g.drawImage(images[n-1],x*2,y*2,w*2,h*2,0,0,w*2,h*2);const d=g.getImageData(0,0,c.width,c.height),p=d.data;const dark=[2,7,14,15].includes(n),bg=dark?[0,0,0]:[245,245,247];for(let j=0;j<p.length;j+=4){let a=0;for(let k=0;k<3;k++){const v=p[j+k],b=bg[k];a=Math.max(a,v<b?(b-v)/b:(b===255?0:(v-b)/(255-b)));}if(a<.045){p[j+3]=0;continue}for(let k=0;k<3;k++)p[j+k]=Math.round((p[j+k]-bg[k]*(1-a))/a);p[j+3]=Math.round(255*a);}g.putImageData(d,0,0);return {c,x,y,w,h};}
function logo(x,y,h,color='#1d1d1f') {const s=h/20;save(()=>{ctx.translate(x,y);ctx.scale(s,s);rect(0,0,20,20,5,'#5141eb');ctx.lineWidth=1.65;ctx.lineCap='round';ctx.strokeStyle='#fff';[ [5.1,6.1,12.5],[5.1,10,14],[5.1,13.8,10.7] ].forEach(([a,b,c])=>{ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,b);ctx.stroke()});text('Quottra',28,15.2,14,color,600)});}
function header(n,a=1){if(n===2||n===15)return;opacity(a,()=>{logo(64,36,20,[7,14].includes(n)?'#f5f5f7':'#1d1d1f');sprite(counters[n-1])})}
function words(n,l,exit=1){if(n===2||n===15)return;let p=prog(l,0,.5),q=prog(l,.12,.62);opacity(p*exit,()=>sprite(titles[n-1],0,20*(1-p)));opacity(q*exit,()=>sprite(subtitles[n-1],0,20*(1-q)));}
function cursor(x,y,a=1,pressed=0){opacity(a,()=>transform(x,y,1-.06*pressed,0,0,()=>{ctx.shadowColor='#0003';ctx.shadowBlur=3;ctx.shadowOffsetY=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+1,y+22);ctx.lineTo(x+6.6,y+17);ctx.lineTo(x+10.5,y+25);ctx.lineTo(x+14,y+23.4);ctx.lineTo(x+10,y+15);ctx.lineTo(x+18,y+14);ctx.closePath();ctx.fillStyle='#202124';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.25;ctx.stroke()}))}
function bezier(p,a,b,c,d){let z=1-p;return z*z*z*a+3*z*z*p*b+3*z*p*p*c+p*p*p*d}
function travel(t,a,b,from,to,bend=-40){let p=prog(t,a,b);return[bezier(p,from[0],from[0]+(to[0]-from[0])*.25,to[0]-(to[0]-from[0])*.2,to[0]),bezier(p,from[1],from[1]+bend,to[1]+bend,to[1])]}
function click(t,at){return Math.sin(Math.PI*clamp((t-at)/.25))**2}
function button(n,box,t,at){let [x,y,w,h]=box;rect(x-1,y-1,w+2,h+2,0,'#fff');transform(x+w/2,y+h/2,1-.03*click(t,at),0,0,()=>patch(n,x,y,w,h));}
function appShell(n=6){shadowBox(470,110,742,500,14);clip(470,110,742,500,14,()=>{patch(n,470,110,742,500);if(n>=6){rect(471,151,179,458,0,'#f2f2f5');patch(n,490,166,90,25);rect(650,151,561,458,0,'#fff');}})}
function appContents(n,l){
 if(n===6){patch(6,670,169,525,72);const p=prog(l,.05,.6);patch(6,670,297,525,94,670,297-55*(1-p));opacity(p,()=>patch(6,670,241,525,55,670+24*(1-p),241-10*(1-p)));}
 if(n===7){patch(7,678,172,510,48);let p=prog(l,.08,.42),q=prog(l,.30,.64);opacity(p,()=>patch(7,678,243,235,71,678,243+12*(1-p)));opacity(q,()=>patch(7,947,243,237,71,947,243+12*(1-q)));opacity(q,()=>patch(7,922,264,16,30));let r=prog(l,.55,.88);opacity(r,()=>{patch(7,678,334,506,110);if(l<1.38){rect(955,347,217,72,0,'#f5f5f7');let c=1-Math.pow(1-clamp((l-.58)/.8),3);let amount=Math.round(2000*c);text(amount.toLocaleString('fr-FR')+' €',1163,407,54,'#1d1d1f',700,'right')}});}
 if([8,12,13].includes(n)){patch(n,670,168,525,297);if(n===8){button(8,[1045,179,138,34],l,2.22);opacity(prog(l,2.62,2.8),()=>rect(1044,178,140,36));}if(n===12)button(12,[1054,179,129,34],l,1.98);if(n===13){for(let j=0;j<4;j++){let p=clamp((l-.18-j*.08)/.42);if(p>0&&p<1){const yy=[243,330,381,433][j],hh=[40,31,43,24][j];opacity(.55*Math.sin(Math.PI*p),()=>{let grad=ctx.createLinearGradient(679+540*p-140,0,679+540*p,0);grad.addColorStop(0,'#fff0');grad.addColorStop(.6,'#fff');grad.addColorStop(1,'#fff0');rect(679,yy,504,hh,0,grad)})}}}}
 if(n===14){patch(14,670,169,525,190);if(l<.95){const p=prog(l,.42,.95);rect(1090,245,90,30,0,'#eff5ff');opacity(1-p,()=>{rect(1093,252,69,20,10,'#fff4e5');text('En attente',1101,266,11,'#aa5200')});opacity(p,()=>patch(14,1090,245,90,30));}}
}
function app(n,l,t){let enter=1,dx=0,dy=0,s=1,fade=1;
 if(n===6){enter=prog(l,-.22,.35);s=lerp(.96,1,enter)}
 if(n===12){enter=prog(l,-.28,.35);dx=-320*(1-enter);s=lerp(.96,1,enter)}
 if(n===14){let out=prog(l,2.7,3.25);s=lerp(1,.9,out);fade=1-out}
 opacity(1,()=>transform(841,360,s,dx,dy,()=>{appShell(6);clip(651,151,560,458,0,()=>{
 if([7,8].includes(n)&&l<.3){let p=prog(l,0,.3);appContents(n-1,4);opacity(p,()=>{rect(651,151,560,458);appContents(n,l)})}
 else if(n===13&&l<.5){appContents(12,4);let p=prog(l,0,.5);rect(678,169,220,48);opacity(1-p,()=>patch(12,678,169,220,48,678,169-9*p));opacity(p,()=>patch(13,678,169,220,48,678,169+9*(1-p)));rect(1049,176,139,41);opacity(1-p,()=>patch(12,1054,179,129,34));opacity(p,()=>patch(13,1052,179,131,34));}
 else if(n===14&&l<.45){let p=prog(l,0,.45);save(()=>{ctx.translate(0,-460*p);appContents(13,4)});save(()=>{ctx.translate(0,460*(1-p));appContents(14,l)});}
 else appContents(n,l);
 });
 if(n===6&&l>1.75){let p=travel(l,1.75,2.35,[1044,465],[810,270],-55);cursor(...p,prog(l,1.75,1.92)*(1-prog(l,2.85,3.1)),click(l,2.5));}
 if(n===8&&l>.48){let p=l<1.35?travel(l,.48,1.15,[785,388],[1017,344],-25):travel(l,1.35,2.05,[1017,344],[1111,196],-20);cursor(...p,prog(l,.48,.68)*(1-prog(l,2.58,2.82)),click(l,2.22));}
 if(n===12){let p=travel(l,.52,1.8,[894,400],[1119,196],-50);cursor(...p,prog(l,.52,.7)*(1-prog(l,2.23,2.5)),click(l,1.98));}
 }));}
function chatShell(){shadowBox(860,317,332,274,18,'#fff',.75);clip(860,317,332,274,18,()=>{patch(3,860,317,332,274);rect(866,359,320,177,0,'#fff')})}
function chat(n,l){appShell(3); // Repaint the site underneath the independently animated chat.
 rect(850,309,350,291,0,'#fff');
 let enter=n===3?prog(l,.28,.7):1;opacity(enter,()=>transform(1192,591,lerp(.9,1,enter),0,0,()=>{chatShell();
 if(n===3){let p=prog(l,.7,1.18);opacity(p,()=>{rect(925,493,250,32,16,'#0074e8');const label='Bonjour, je veux isoler mes combles.';let count=Math.floor(label.length*clamp((l-.74)/.62));text(label.slice(0,count),938,513,13,'#fff',500)})}
 else {let move=prog(l,.18,.7);patch(4,925,398,250,33,925,lerp(493,398,move));let dots=(1-prog(l,.67,.87))*prog(l,.02,.2);opacity(dots,()=>{rect(877,459,57,28,14,'#f2f2f5');for(let j=0;j<3;j++){ctx.beginPath();ctx.arc(892+j*12,473+2*Math.sin(l*8-j*.8),2.3,0,Math.PI*2);ctx.fillStyle='#8c8c91';ctx.fill()}});let a=prog(l,.66,1.03),b=prog(l,1.05,1.42);opacity(a,()=>patch(4,877,437,257,49,877,437+10*(1-a)));opacity(l<3.22?b:0,()=>patch(4,1061,493,114,33,1061,493+10*(1-b)));}
 }));}
function browser(n,l){let p=n===3?prog(l,-.15,.42):1;opacity(1,()=>transform(841,360,lerp(.96,1,p),0,0,()=>chat(n,l)));}
function map(l){let e=prog(l,-.22,.35);opacity(1,()=>transform(841,360,lerp(.96,1,e),0,0,()=>{shadowBox(580,100,522,521,22,'#f1eee8');clip(580,100,522,521,22,()=>{rect(580,100,522,521,0,'#f1eee8');rect(611,150,100,50,4,'#c9e6b9');ctx.fillStyle='#a7d5e0';ctx.beginPath();ctx.moveTo(958,100);ctx.lineTo(1003,100);ctx.lineTo(911,621);ctx.lineTo(866,621);ctx.closePath();ctx.fill();ctx.beginPath();ctx.moveTo(580,439);ctx.lineTo(1102,270);ctx.lineTo(1102,332);ctx.lineTo(580,502);ctx.closePath();ctx.fill();rect(580,500,522,14,0,'#fbd77c');rect(731,100,10,521);rect(1021,100,10,521);rect(580,220,522,10);ctx.strokeStyle='#fff';ctx.lineWidth=8;ctx.beginPath();ctx.moveTo(862,100);ctx.lineTo(808,621);ctx.stroke();
 let p=prog(l,.28,.88);ctx.beginPath();ctx.arc(841,360,170*p,0,Math.PI*2);ctx.fillStyle='#007aff1c';ctx.fill();ctx.strokeStyle=BLUE;ctx.lineWidth=2;ctx.stroke();
 opacity(prog(l,.26,.33),()=>{ctx.shadowColor='#0003';ctx.shadowBlur=8;ctx.shadowOffsetY=3;ctx.beginPath();ctx.arc(844,363,17,0,Math.PI*2);ctx.fillStyle='#0074e8';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=4;ctx.stroke()});
 patch(5,600,118,144,36);let q=prog(l,.88,1.18);opacity(q,()=>patch(5,741,560,200,40,741,560+14*(1-q)));});}));}
function mail(l){let p=prog(l,-.22,.32);let out=prog(l,2.25,2.75);opacity(1,()=>transform(841,360,lerp(1,.48,out),-260*(1-p),0,()=>{shadowBox(540,229,602,263,14);clip(540,229,602,263,14,()=>{patch(9,540,229,602,263);rect(560,406,228,64);let q=prog(l,.2,.6);opacity(q,()=>patch(9,565,410,219,57,565,410+6*(1-q)));button(9,[795,419,116,40],l,1.95);});if(l>.85){let pos=travel(l,.85,1.8,[1017,463],[849,438],-40);cursor(...pos,prog(l,.85,1.05)*(1-prog(l,2.2,2.4)),click(l,1.95))}}));}
// Cursive vector path, revealed by arc length. The same signature stays on both phone states.
const signaturePoints=[];
function curve(a,b,c,d){for(let j=0;j<=40;j++){let p=j/40;signaturePoints.push([bezier(p,a[0],b[0],c[0],d[0]),bezier(p,a[1],b[1],c[1],d[1])])}}
curve([800,477],[779,458],[755,511],[795,494]);curve([795,494],[801,490],[796,492],[799,495]);
curve([807,497],[818,476],[822,463],[817,495]);curve([817,495],[831,469],[841,467],[832,496]);curve([832,496],[851,477],[856,482],[847,494]);curve([847,494],[838,500],[841,485],[850,487]);curve([850,487],[848,508],[861,477],[863,487]);curve([863,487],[877,471],[859,501],[873,493]);curve([873,493],[886,473],[883,470],[877,493]);curve([877,493],[875,505],[891,476],[890,486]);curve([890,486],[882,506],[903,475],[903,486]);curve([903,486],[897,504],[913,494],[920,487]);
function signature(p){let count=Math.floor(signaturePoints.length*clamp(p));if(count<2)return;ctx.beginPath();ctx.moveTo(...signaturePoints[0]);for(let k=1;k<count;k++)ctx.lineTo(...signaturePoints[k]);ctx.strokeStyle='#263a60';ctx.lineWidth=1.8;ctx.lineCap='round';ctx.lineJoin='round';ctx.stroke();return signaturePoints[count-1]}
function phone(n,l){let p=n===10?prog(l,-.15,.45):1;let out=n===11?prog(l,2.22,2.8):0;opacity(1,()=>transform(841,360,lerp(.96,1,p),420*out,40*(1-p),()=>{shadowBox(701,70,280,580,50,'#2b2b2b');clip(701,70,280,580,50,()=>{patch(10,701,70,280,580);rect(750,470,180,35,0,'#fff');let sig=n===10?prog(l,.55,1.35):1;let pen=signature(sig);if(n===10){button(10,[731,526,220,46],l,2.86);if(l>.55&&l<1.5&&pen)cursor(...pen,prog(l,.55,.66)*(1-prog(l,1.35,1.5)));if(l>2.25){let cp=travel(l,2.25,2.7,[922,499],[843,548],-12);cursor(...cp,prog(l,2.25,2.4)*(1-prog(l,3.12,3.4)),click(l,2.86))}}
 else {let q=prog(l,0,.3);opacity(q,()=>{patch(11,731,526,220,46);rect(772,537,25,24,0,'#e8f7ec');let r=prog(l,.05,.45);if(r>0){const points=[[777,549],[782,554],[791,543]];ctx.beginPath();ctx.moveTo(...points[0]);if(r<.4){ctx.lineTo(lerp(777,782,r/.4),lerp(549,554,r/.4))}else{ctx.lineTo(...points[1]);ctx.lineTo(lerp(782,791,(r-.4)/.6),lerp(554,543,(r-.4)/.6))}ctx.strokeStyle='#128b36';ctx.lineWidth=2.2;ctx.lineCap='round';ctx.stroke()}})}
 });}));}
function intro(l){let a=prog(l,0,.5),b=prog(l,.32,.82);let out=prog(l,3.2,3.75);opacity(1,()=>transform(841,360,lerp(1,.9,out),0,0,()=>{
 opacity(a,()=>transform(711,293,lerp(.96,1,a),0,12*(1-a),()=>{shadowBox(470,100,482,385,20);clip(470,100,482,385,20,()=>{rect(470,100,482,385);patch(1,470,100,482,101);patch(1,743,313,435,179,493,203);})}));
 opacity(b,()=>transform(961,403,lerp(.96,1,b),0,16*(1-b),()=>{shadowBox(720,210,482,385,20);clip(720,210,482,385,20,()=>patch(1,720,210,482,385))}));
 let q=prog(l,.85,1.12);if(l>1.3&&l<1.7)q*=1-.38*Math.sin(Math.PI*(l-1.3)/.4)**2;opacity(q,()=>{shadowBox(615,507,123,31,15,'#fff',.4);text('Copier · Coller',676.5,527,12,'#86868b',500,'center')});}));}
function brandScene(l){let end=prog(l,2.2,2.75);let x=lerp(356,64,end),y=lerp(255,36,end),s=lerp(1,20/132,end);let ic=prog(l,0,.5),word=prog(l,.15,.65);save(()=>{ctx.translate(x,y);ctx.scale(s,s);ctx.translate(-356,-255);opacity(ic,()=>transform(422,321,lerp(.8,1,ic),0,0,()=>sprite(brandIcon)));opacity(word,()=>sprite(brandWord,25*(1-word),0));});opacity(prog(l,.3,.8)*(1-end),()=>sprite(brandSub,0,12*(1-prog(l,.3,.8))));}
function endScene(l){const list=cta;list.forEach((s,j)=>{const p=prog(l,j*.15,j*.15+.5);opacity(p,()=>sprite(s,0,16*(1-p)))});}
function sceneObject(n,l,t){if(n===1)intro(l);else if(n===2)brandScene(l);else if(n===3||n===4)browser(n,l);else if(n===5)map(l);else if([6,7,8,12,13,14].includes(n))app(n,l,t);else if(n===9)mail(l);else if(n===10||n===11)phone(n,l);else if(n===15)endScene(l);}
function envelope(x,y,s,a){opacity(a,()=>transform(x,y,s,0,0,()=>{shadowBox(x-24,y-17,48,34,8,'#0074e8',.5);ctx.strokeStyle='#fff';ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(x-15,y-8);ctx.lineTo(x,y+3);ctx.lineTo(x+15,y-8);ctx.stroke()}))}
function draw(t){ctx.setTransform(2,0,0,2,0,0);ctx.globalAlpha=1;let i=START.findLastIndex(s=>t>=s),n=i+1,l=t-START[i];let dark=[2,7,14,15].includes(n)?1:0;for(let j=1;j<15;j++){let a=[2,7,14,15].includes(j)?1:0,b=[2,7,14,15].includes(j+1)?1:0;if(a!==b&&Math.abs(t-START[j])<.3)dark=lerp(a,b,prog(t,START[j]-.3,START[j]+.3));}ctx.fillStyle=`rgb(${245*(1-dark)},${245*(1-dark)},${247*(1-dark)})`;ctx.fillRect(0,0,1280,720);
 // Shared surfaces do not move between the chat, quote, calculation and invoice states.
 const shared=new Set([4,7,8,11,13,14]);
 const edge=START[i];
 if(i>0&&l<.28&&!shared.has(n)){
 const p=prog(l,-.28,.28);opacity(1-p,()=>sceneObject(n-1,DUR[i-1]+l,t));opacity(p,()=>sceneObject(n,l,t));
 }else if(i<14&&l>DUR[i]-.28&&!shared.has(n+1)){
 let q=l-DUR[i];let p=prog(q,-.28,.28);opacity(1-p,()=>sceneObject(n,l,t));opacity(p,()=>sceneObject(n+1,q,t));
 }else sceneObject(n,l,t);
 let exit=1-prog(l,DUR[i]-.3,DUR[i]);words(n,l,exit);
 // Preserve the logo while the counter changes; omit it on the two brand cards.
 if(n!==2&&n!==15){let ha=(n===3?prog(l,.12,.3):1);header(n,ha);if(l<.22&&n>1&&n!==3){opacity(1-prog(l,0,.22),()=>{ctx.fillStyle=[7,14].includes(n)?'#000':BG;ctx.fillRect(1000,30,230,33);sprite(counters[n-2])})}}
 // The client's location bubble becomes the map marker, then the highlighted prospect.
 if(t>12.22&&t<12.83){let p=prog(t,12.22,12.83);let x=lerp(1118,844,p),y=lerp(509,363,p),w=lerp(114,34,p),h=lerp(33,34,p);opacity(1,()=>{rect(x-w/2,y-h/2,w,h,17,'#0074e8');opacity(1-prog(p,.1,.6),()=>text('80 m², à Lyon',x,y+4,13,'#fff',400,'center'))})}
 if(t>15.22&&t<15.8){let p=prog(t,15.22,15.8);opacity(Math.sin(Math.PI*p)*.8,()=>rect(lerp(827,670,p),lerp(346,241,p),lerp(34,520,p),lerp(34,55,p),lerp(17,9,p),'#eaf2ff'))}
 if(t>24.7&&t<25.35){let p=prog(t,24.7,25.35);envelope(lerp(1114,1335,p),lerp(196,250,p),lerp(.7,1,p),Math.sin(Math.PI*p));}
 if(t>27.24&&t<27.8){let p=prog(t,27.24,27.8);opacity(Math.sin(Math.PI*p)*.85,()=>transform(674,439,lerp(1,.7,p),167*p,-210*p,()=>patch(9,565,410,219,57)))}
 if(t>45.4){opacity(prog(t,45.4,46),()=>rect(0,0,1280,720,0,'#000'))}
}
window.start=async data=>{images=await Promise.all(data.map(src=>new Promise((res,rej)=>{const im=new Image();im.onload=()=>res(im);im.onerror=rej;im.src=src})));let splits=[385,390,405,390,390,390,390,390,366,418,365,405,390,380,390];for(let n=1;n<=15;n++){let split=splits[n-1];titles.push(unmatte(n,58,150,385,split-150));subtitles.push(unmatte(n,58,split,385,530-split));counters.push(unmatte(n,1000,30,224,36));}brandIcon=unmatte(2,355,254,135,135);brandWord=unmatte(2,514,263,416,123);brandSub=unmatte(2,440,419,405,54);cta=[[540,207,200,51],[300,280,680,101],[500,399,280,30],[528,458,224,57]].map(box=>unmatte(15,...box));};
window.shot=(frame,format='jpeg')=>{draw(frame/60);return canvas.toDataURL('image/'+format,format==='jpeg'?.97:undefined).split(',')[1]};
window.drawTime=draw;
