// Run from repository root after installing @huggingface/transformers@3.7.2.
import {mkdir,copyFile,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve('sidebar/offline/depth-assets');
const model=resolve(root,'models/depth-anything-v2-small');
await mkdir(resolve(model,'onnx'),{recursive:true});
await mkdir(resolve(root,'wasm'),{recursive:true});
const dist=resolve('node_modules/@huggingface/transformers/dist');
// The web-only entry leaves bare ONNX imports unresolved in MV3.
// Use the browser bundle with ONNX included, keeping the existing runtime URL.
await copyFile(resolve(dist,'transformers.js'),resolve(root,'transformers.web.js'));
const ort=resolve('node_modules/onnxruntime-web/dist');
for(const name of await readdir(ort))if(/^ort-wasm.*\.(wasm|mjs)$/.test(name))await copyFile(resolve(ort,name),resolve(root,'wasm',name));
const repo='onnx-community/depth-anything-v2-small';
const sha='4472b7362082ad9968fee890ca0f1e5aca36b93d';
const manifest={repo,revision:sha,files:{}};
for(const name of ['config.json','preprocessor_config.json','onnx/model_quantized.onnx','onnx/model_fp16.onnx']){
 const res=await fetch('https://huggingface.co/'+repo+'/resolve/'+sha+'/'+name,{signal:AbortSignal.timeout(180000)});
 if(!res.ok)throw Error(name+': '+res.status);
 const bytes=Buffer.from(await res.arrayBuffer());
 if(!bytes.length)throw Error('Empty file '+name);
 await writeFile(resolve(model,name),bytes);
 manifest.files[name]={bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
}
await writeFile(resolve(root,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(manifest);
