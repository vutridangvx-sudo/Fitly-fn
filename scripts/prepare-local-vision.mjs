import {mkdir,cp,copyFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
const dest=resolve('sidebar/offline/vision-assets');
const pkg=resolve('node_modules/@mediapipe/tasks-vision');
await mkdir(dest,{recursive:true});
await copyFile(resolve(pkg,'vision_bundle.mjs'),resolve(dest,'vision_bundle.mjs'));
await cp(resolve(pkg,'wasm'),resolve(dest,'wasm'),{recursive:true});
const models=[
 ['pose_landmarker_lite.task','https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task','59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a'],
 ['selfie_multiclass_256x256.tflite','https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite','c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0']
];
const manifest={};
for(const [name,url,expected] of models){
 const res=await fetch(url,{signal:AbortSignal.timeout(120000)});
 if(!res.ok)throw Error(name+': HTTP '+res.status);
 const bytes=Buffer.from(await res.arrayBuffer());
 const hash=createHash('sha256').update(bytes).digest('hex');
 if(!bytes.length||expected&&hash!==expected)throw Error('Invalid model '+name);
 await writeFile(resolve(dest,name),bytes);
 manifest[name]={url,sha256:hash,bytes:bytes.length};
}
await writeFile(resolve(dest,'model-manifest.json'),JSON.stringify(manifest,null,2));
console.log(manifest);
