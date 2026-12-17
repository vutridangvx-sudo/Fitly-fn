import {upperLayer} from './local_upper_layer.mjs';
import {prepareGarment} from './local_garment_cutout.mjs';
import {warpTorso} from './local_torso_warp.mjs';
import {openBodyVision} from './local_body_vision.mjs';
import {openDepthEngine} from './local_depth_engine.mjs';
const dialog=document.createElement('dialog');
dialog.style.cssText='max-width:90%;width:360px;padding:16px;';
const title=document.createElement('h2');title.textContent='Local try-on · Experimental';
const note=document.createElement('p');note.textContent='Choose a front-facing person and a centered top on a plain background or transparent PNG. Torso only. Sleeves and layering are not rendered; unsupported photos are rejected.';
const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';
const garment=document.createElement('input');garment.type='file';garment.accept='image/png,image/jpeg,image/webp';garment.setAttribute('aria-label','Garment photo');file.setAttribute('aria-label','Person photo');
const run=document.createElement('button');run.type='button';run.textContent='Try on locally';
const close=document.createElement('button');close.type='button';close.textContent='Close';
const status=document.createElement('p');status.setAttribute('role','status');
const canvas=document.createElement('canvas');canvas.style.cssText='width:100%;height:auto;max-height:55vh;object-fit:contain;';
const depthButton=document.createElement('button');depthButton.type='button';depthButton.textContent='Analyze depth';
const inspect=document.createElement('button');inspect.type='button';
let layers=null;
function resetLayers(){layers=null;inspect.hidden=true;inspect.textContent='Show original shirt';}
resetLayers();
inspect.onclick=()=>{
 if(!layers)return;
 layers.original=!layers.original;
 canvas.getContext('2d').putImageData(layers.original?layers.shirt:layers.preview,0,0);
 inspect.textContent=layers.original?'Back to preview':'Show original shirt';
};
for(const input of [file,garment])input.addEventListener('change',()=>{resetLayers();canvas.width=0;status.textContent='';});
dialog.addEventListener('close',resetLayers);
dialog.append(title,note,file,garment,run,depthButton,inspect,close,status,canvas);document.body.append(dialog);
for(const id of ['offline-guest','offline-open']){
 const anchor=document.getElementById(id);if(!anchor)continue;
 const button=document.createElement('button');button.type='button';button.className=anchor.className;button.textContent='Local try-on (beta)';
 button.addEventListener('click',()=>dialog.showModal());anchor.after(button);
}
close.addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{if(!run.disabled){file.value='';garment.value='';canvas.width=0;status.textContent='';}});
run.addEventListener('click',async()=>{
 if(run.disabled||depthButton.disabled)return;
 resetLayers();
 const input=file.files?.[0];if(!input||!['image/png','image/jpeg','image/webp'].includes(input.type)||input.size>25*1024*1024){status.textContent='Choose an image up to 25 MB.';return;}
 const top=garment.files?.[0];if(!top||!['image/png','image/jpeg','image/webp'].includes(top.type)||top.size>25*1024*1024){status.textContent='Choose a garment photo up to 25 MB.';return;}
 run.disabled=true;depthButton.disabled=true;close.disabled=true;canvas.width=0;status.textContent='Loading bundled models…';
 let bitmap,vision,garmentBitmap;
 try{
  bitmap=await createImageBitmap(input);
  if(bitmap.width*bitmap.height>40000000)throw Error('Person photo too large');
  garmentBitmap=await createImageBitmap(top);if(garmentBitmap.width*garmentBitmap.height>40000000)throw Error('Garment photo too large');
  const s=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
  const source=document.createElement('canvas');source.width=Math.max(1,Math.round(bitmap.width*s));source.height=Math.max(1,Math.round(bitmap.height*s));
  source.getContext('2d').drawImage(bitmap,0,0,source.width,source.height);
  vision=await openBodyVision();status.textContent='Analyzing locally…';
  const {points,mask}=vision.analyze(source);
  vision.close();vision=null;
  status.textContent='Separating upper clothing locally…';
  const upper=await upperLayer(source,points,mask);
  status.textContent="Checking depth boundaries locally…";
  const engine=await openDepthEngine();let depth;
  try{depth=await engine.analyze(source);}finally{await engine.close();}
  canvas.width=source.width;canvas.height=source.height;
  const gc=document.createElement('canvas'),gs=Math.min(1,768/Math.max(garmentBitmap.width,garmentBitmap.height));gc.width=Math.max(1,Math.round(garmentBitmap.width*gs));gc.height=Math.max(1,Math.round(garmentBitmap.height*gs));
  const gctx=gc.getContext('2d');gctx.drawImage(garmentBitmap,0,0,gc.width,gc.height);
  const result=warpTorso(source.getContext('2d').getImageData(0,0,source.width,source.height),prepareGarment(gctx.getImageData(0,0,gc.width,gc.height)),points,upper,depth);
  if(!dialog.open)return;
  layers={preview:new ImageData(result.data,result.width,result.height),shirt:new ImageData(result.oldLayer,result.width,result.height),original:false};
  inspect.hidden=false;
  canvas.getContext('2d').putImageData(layers.preview,0,0);
  status.textContent='Upper mask '+upper.count+' px · 2D · depth boundaries ('+depth.backend+'). Clothing mask coverage: '+Math.round(result.coverage*100)+'%. Uncovered areas keep the original clothing.';
 }catch(e){canvas.width=0;status.textContent='Local preview unavailable: '+(e?.message||String(e));}
 finally{vision?.close();bitmap?.close();garmentBitmap?.close();run.disabled=false;depthButton.disabled=false;close.disabled=false;if(!dialog.open){file.value='';garment.value='';canvas.width=0;status.textContent='';}}
});

depthButton.addEventListener('click',async()=>{
 if(run.disabled||depthButton.disabled)return;
 resetLayers();
 const input=file.files?.[0];
 if(!input||!['image/png','image/jpeg','image/webp'].includes(input.type)||input.size>25*1024*1024){status.textContent='Choose a person image up to 25 MB.';return;}
 run.disabled=depthButton.disabled=close.disabled=true;canvas.width=0;
 let engine,bitmap;
 try{
  status.textContent='Loading local depth model…';
  bitmap=await createImageBitmap(input);
  if(bitmap.width*bitmap.height>40000000)throw Error('Image too large');
  const s=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
  const source=document.createElement('canvas');source.width=Math.max(1,Math.round(bitmap.width*s));source.height=Math.max(1,Math.round(bitmap.height*s));
  source.getContext('2d').drawImage(bitmap,0,0,source.width,source.height);
  engine=await openDepthEngine();
  const start=performance.now(),d=await engine.analyze(source);
  let lo=Infinity,hi=-Infinity;for(const v of d.values){lo=Math.min(lo,v);hi=Math.max(hi,v);}
  if(hi-lo<1e-6)throw Error('Depth prediction has no usable variation');
  const map=document.createElement('canvas');map.width=d.width;map.height=d.height;
  const ctx=map.getContext('2d'),img=ctx.createImageData(d.width,d.height);
  for(let i=0;i<d.values.length;i++){const v=Math.round(255*(d.values[i]-lo)/(hi-lo));img.data.set([v,v,v,255],4*i);}
  ctx.putImageData(img,0,0);canvas.width=source.width;canvas.height=source.height;
  canvas.getContext('2d').drawImage(map,0,0,canvas.width,canvas.height);
  status.textContent='Relative depth · '+d.backend+' · '+Math.round(performance.now()-start)+' ms. Visible surface only, not body measurements.';
 }catch(e){canvas.width=0;status.textContent='Local depth unavailable: '+(e?.message||String(e));}
 finally{try{await engine?.close();}finally{bitmap?.close();run.disabled=depthButton.disabled=close.disabled=false;if(!dialog.open){file.value='';garment.value='';canvas.width=0;status.textContent='';}}}
});
