// Run from repository root after installing @huggingface/transformers@3.7.2.
import {mkdir,copyFile,readdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve('sidebar/offline/depth-assets');
const model=resolve(root,'models/depth-anything-v2-small');
await mkdir(resolve(model,'onnx'),{recursive:true});
await mkdir(resolve(root,'wasm'),{recursive:true});
const dist=resolve('node_modules/@huggingface/transformers/dist');
await copyFile(resolve(dist,'transformers.web.js'),resolve(root,'transformers.web.js'));
const ort=resolve('node_modules/onnxruntime-web/dist');
for(const name of await readdir(ort))if(/^ort-wasm.*\.(wasm|mjs)$/.test(name))await copyFile(resolve(ort,name),resolve(root,'wasm',name));
const repo='onnx-community/depth-anything-v2-small';
const info=await fetch('https://huggingface.co/api/models/'+repo,{signal:AbortSignal.timeout(30000)});
if(!info.ok)throw Error('Model metadata unavailable');
const {sha}=await info.json();
if(!/^[a-f0-9]{40}$/.test(sha))throw Error('Invalid revision');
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
