import {openBodyVision} from './local_body_vision.mjs';
const dialog=document.createElement('dialog');
dialog.style.cssText='max-width:90%;width:360px;padding:16px;';
const title=document.createElement('h2');title.textContent='Local body analysis · Experimental';
const note=document.createElement('p');note.textContent='Analyze a photo on this device. This diagnostic does not generate a try-on image.';
const file=document.createElement('input');file.type='file';file.accept='image/png,image/jpeg,image/webp';
const run=document.createElement('button');run.type='button';run.textContent='Analyze photo';
const close=document.createElement('button');close.type='button';close.textContent='Close';
const status=document.createElement('p');status.setAttribute('role','status');
const canvas=document.createElement('canvas');canvas.style.cssText='width:100%;height:auto;max-height:55vh;object-fit:contain;';
dialog.append(title,note,file,run,close,status,canvas);document.body.append(dialog);
for(const id of ['offline-guest','offline-open']){
 const anchor=document.getElementById(id);if(!anchor)continue;
 const button=document.createElement('button');button.type='button';button.className=anchor.className;button.textContent='Local photo analysis (beta)';
 button.addEventListener('click',()=>dialog.showModal());anchor.after(button);
}
close.addEventListener('click',()=>dialog.close());
dialog.addEventListener('close',()=>{if(!run.disabled){file.value='';canvas.width=0;status.textContent='';}});
run.addEventListener('click',async()=>{
 if(run.disabled)return;
 const input=file.files?.[0];if(!input||!['image/png','image/jpeg','image/webp'].includes(input.type)||input.size>25*1024*1024){status.textContent='Choose an image up to 25 MB.';return;}
 run.disabled=true;close.disabled=true;canvas.width=0;status.textContent='Loading bundled models…';
 let bitmap,vision;
 try{
  bitmap=await createImageBitmap(input);
  const s=Math.min(1,768/Math.max(bitmap.width,bitmap.height));
  const source=document.createElement('canvas');source.width=Math.max(1,Math.round(bitmap.width*s));source.height=Math.max(1,Math.round(bitmap.height*s));
  source.getContext('2d').drawImage(bitmap,0,0,source.width,source.height);
  vision=await openBodyVision();status.textContent='Analyzing locally…';
  const {points,mask}=vision.analyze(source);
  canvas.width=source.width;canvas.height=source.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(source,0,0);
  const overlay=document.createElement('canvas');overlay.width=mask.width;overlay.height=mask.height;
  const oc=overlay.getContext('2d');const pixels=oc.createImageData(mask.width,mask.height);
  for(let i=0;i<mask.labels.length;i++){if(mask.labels[i]===4){pixels.data.set([0,180,140,100],i*4);}}
  oc.putImageData(pixels,0,0);ctx.imageSmoothingEnabled=false;ctx.drawImage(overlay,0,0,canvas.width,canvas.height);
  ctx.fillStyle='#fff';for(const i of [11,12,23,24]){ctx.beginPath();ctx.arc(points[i].x*canvas.width,points[i].y*canvas.height,4,0,2*Math.PI);ctx.fill();}
  status.textContent='Analysis complete. Green = clothing; dots = shoulders and hips. Not a try-on.';
 }catch(e){canvas.width=0;status.textContent='Local analysis unavailable: '+(e?.message||String(e));}
 finally{vision?.close();bitmap?.close();run.disabled=false;close.disabled=false;if(!dialog.open){file.value='';canvas.width=0;status.textContent='';}}
});
