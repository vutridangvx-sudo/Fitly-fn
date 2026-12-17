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
const expected={
  "config.json": "3aee5b9bc4f711ee885c2526d871f0c8c6c8c4b26b8e04253d0167f6a83264f5",
  "preprocessor_config.json": "03576db3c13dd0471fdf5f5e1428befcb95de063fe699879150b293dc9e0a2c6",
  "onnx/model_quantized.onnx": "fcf51f1b230362b28690bb9d1809bf0431f29cad20534e3f589bd7285547f20d",
  "onnx/model_fp16.onnx": "2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04"
};
for(const name of Object.keys(expected)){
 const res=await fetch('https://huggingface.co/'+repo+'/resolve/'+sha+'/'+name,{signal:AbortSignal.timeout(180000)});
 if(!res.ok)throw Error(name+': '+res.status);
 const bytes=Buffer.from(await res.arrayBuffer());
 const sha256=createHash('sha256').update(bytes).digest('hex');
 if(sha256!==expected[name])throw Error('Unexpected model digest: '+name);
 await writeFile(resolve(model,name),bytes);
 manifest.files[name]={bytes:bytes.length,sha256};
}
await writeFile(resolve(root,'manifest.json'),JSON.stringify(manifest,null,2));
console.log(manifest);

// Research fixtures only. Check model and dataset rights before release.
const parserRepo='Xenova/segformer_b2_clothes';
const {revision,files:digests}={
  "revision": "cb6ac44e641faa309f29561c1afe08d87ef52631",
  "files": {
    "config.json": "afe72a34cd87509e2118f4c2ba99afc1c9ba807f852d77676b5437c11bfccdec",
    "preprocessor_config.json": "e5a25d8fc054bf780be930e161b47d188bec1b0bf0a44fd5fdfb3f3312c0be0b",
    "onnx/model_quantized.onnx": "2b18fbdd196a7ee12702c2fceaa6f812fe70d1154573a43bd62667b9157ee48d"
  }
};
const dir=resolve(root,'models/upper-clothes');
await mkdir(resolve(dir,'onnx'),{recursive:true});
const files={};
for(const name of ['config.json','preprocessor_config.json','onnx/model_quantized.onnx']){
 const res=await fetch('https://huggingface.co/'+parserRepo+'/resolve/'+revision+'/'+name,{signal:AbortSignal.timeout(180000)});
 if(!res.ok)throw Error('Parser '+name+' HTTP '+res.status);
 const bytes=Buffer.from(await res.arrayBuffer());
 files[name]=createHash('sha256').update(bytes).digest('hex');
 if(files[name]!==digests[name])throw Error('Parser digest mismatch: '+name);
 await writeFile(resolve(dir,name),bytes);
}
console.log('PARSER',JSON.stringify({revision,files}));
await writeFile(resolve(dir,'manifest.json'),JSON.stringify({parserRepo,revision,files}));
