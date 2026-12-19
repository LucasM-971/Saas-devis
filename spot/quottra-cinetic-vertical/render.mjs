import fs from 'node:fs';
import puppeteer from 'puppeteer-core';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
const mode=process.argv[2]||'master', end=mode==='proof'?864:1200, first=mode==='proof'?690:0;
const width=mode==='master'?1080:540;
const browser=await puppeteer.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--allow-file-access-from-files']});
try {
 const p=await browser.newPage();p.on('pageerror',e=>{throw e});p.on('console',m=>console.log(m.text().slice(0,200)));
 await p.goto(pathToFileURL(process.cwd()+'/index.html').href);
 const info=await p.evaluate(async w=>{await window.__ready;C.width=w;C.height=w*16/9;let result=Motion.selfTest(M,{samples:18});console.log(JSON.stringify(result).slice(0,600));return [result.ok,window.__events]},width);
 if(!info[0])throw Error('seek mismatch');
 let name=mode==='master'?'Quottra-Cinetic-9x16-20s.mp4':mode+'.mp4';
 fs.writeFileSync(name+'.events.json',JSON.stringify(info[1]));
 let enc=spawn('ffmpeg',['-hide_banner','-y','-loglevel','error','-f','image2pipe','-vcodec','mjpeg','-framerate','60','-i','-','-an','-vf','scale=in_range=full:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-c:v','libx264','-x264-params','colorprim=bt709:transfer=bt709:colormatrix=bt709','-threads','5','-preset','veryfast','-crf',width===1080?'14':'16','-movflags','+faststart',name],{stdio:['pipe','inherit','inherit']});
 const done=once(enc,'close');
 for(let i=first;i<end;i++){let buf=await p.evaluate(n=>{window.__seek(n/60);
 const fast=[[0,37],[63,127],[146,216],[238,277],[362,417],[440,486],[501,593],[671,721],[762,803],[867,936],[988,1080]].some(([x,y])=>n>=x&&n<=y);
 if(!fast||C.width===540)return C.toDataURL('image/jpeg',.992).split(',')[1];
 const buf=window.exposure??=document.createElement('canvas');
 if(buf.width!==C.width){buf.width=C.width;buf.height=C.height}
 const b=buf.getContext('2d',{alpha:false});
 for(let k=0;k<4;k++){frame(n+.10*k);b.globalAlpha=1/(k+1);b.drawImage(C,0,0)}
 return buf.toDataURL('image/jpeg',.992).split(',')[1]},i);if(!enc.stdin.write(Buffer.from(buf,'base64')))await once(enc.stdin,'drain');if(!(i%300))console.log(i)}
 enc.stdin.end();if((await done)[0])throw Error('ffmpeg');console.log(name);
}finally{await browser.close()}
