import fs from 'node:fs';
import {buildSync} from 'esbuild';
import puppeteer from 'puppeteer-core';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
const data=null;
const js=buildSync({entryPoints:['film.js'],bundle:true,write:false,format:'iife'}).outputFiles[0].text;
const browser=await puppeteer.launch({executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--disable-dev-shm-usage']});
try{
 const page=await browser.newPage();page.on('pageerror',e=>{throw e});await page.setViewport({width:1280,height:720});await page.setContent('<style>body{margin:0}canvas{width:1280px;height:720px}</style><canvas></canvas>');await page.addScriptTag({content:js});await page.evaluate(d=>window.start(d),data);
 const shot=async(f,fmt='jpeg')=>Buffer.from(await page.evaluate(([n,k])=>window.shot(n,k),[f,fmt]),'base64');
 if(process.argv[2]==='stills'){fs.mkdirSync('checks',{recursive:true});let times=process.argv[3]?process.argv[3].split(',').map(Number):[.7,2.2,3.7,4.8,5.9,6.8,7.8,9.0,9.8,10.6,12.4,13.4,14.3,15.7,16.6,18.4];for(const t of times){fs.writeFileSync(`checks/${t.toFixed(2)}.png`,await shot(Math.round(t*60),'png'));}console.log('Stills exported',times.length);
 }else{const name='Quottra-Apple-Premium-20s.mp4';const ff=spawn('ffmpeg',['-y','-loglevel','error','-f','image2pipe','-framerate','60','-vcodec','mjpeg','-i','-','-an','-c:v','libx264','-preset','medium','-crf','16','-pix_fmt','yuv420p','-movflags','+faststart',name],{stdio:['pipe','inherit','inherit']});const done=once(ff,'close');ff.stdin.on('error',e=>console.error(e));for(let f=0;f<1200;f++){if(!ff.stdin.write(await shot(f)))await once(ff.stdin,'drain');if(f%180===0)console.log(`${(f/60).toFixed(0)} / 20 s`)}ff.stdin.end();if((await done)[0]!==0)throw Error('FFmpeg encoding failed');console.log(name);}
}finally{await browser.close()}
