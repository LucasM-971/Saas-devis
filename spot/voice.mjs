import {InferenceSession,Tensor} from 'onnxruntime-node'
import fs from 'node:fs'
const v=JSON.parse(fs.readFileSync('tok.json')).model.vocab,s=await InferenceSession.create('model.onnx'),style=fs.readFileSync('voice.bin')
const lines=['vuz osˈi, vu fɛt ɑ̃kˈɔʁ vo dəvˈi a vɛ̃tdˈø zˈœʁ?','le dəmˈɑ̃d sakymˈyl, e vo swaʁˈe i pˈas.','avɛk kotʁˈa, tu kɔmˈɑ̃s paʁ yn kɔ̃vɛʁsasjˈɔ̃.','vɔ klijˈɑ̃ dekʁˈiv lœʁ pʁɔʒˈɛ. lasistˈɑ̃ pˈoz le bɔn kɛstjˈɔ̃.','kotʁˈa pʁepˈaʁ lə dəvˈi, avɛk vo pʁɔpʁ taʁˈif.','vu veʁifjˈe, vuz ɑ̃vwajˈe. ʁətʁuvˈe vo swaʁˈe!','esɛjˈe kotʁˈa ɡʁatɥitmˈɑ̃ pɑ̃dˈɑ̃ katˈɔʁz ʒˈuʁ.']
for(let [i,l] of lines.entries()){
let a=[...l].map(x=>v[x]).filter(x=>x!=null),b=a.length*1024
let out=await s.run({input_ids:new Tensor('int64',BigInt64Array.from([0,...a,0],BigInt),[1,a.length+2]),style:new Tensor('float32',new Float32Array(style.buffer,style.byteOffset+b,256),[1,256]),speed:new Tensor('float32',[1],[1])})
let x=Object.values(out)[0].data;console.log(i,x.length/24000);fs.writeFileSync(i+'.raw',Buffer.from(x.buffer,x.byteOffset,x.byteLength))
}
