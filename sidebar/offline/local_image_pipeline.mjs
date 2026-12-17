// Image preprocessing and protected-region compositing for the local model contract.
export function rgbaToCHW(rgba,w,h){
 const n=w*h;if(rgba.length!==n*4)throw Error('Invalid RGBA length');
 const out=new Float32Array(n*3);
 for(let i=0;i<n;i++)for(let c=0;c<3;c++)out[c*n+i]=rgba[4*i+c]/255;
 return out;
}
export function maskFromRGBA(rgba,w,h){
 const n=w*h;if(rgba.length!==n*4)throw Error('Invalid mask length');
 const out=new Float32Array(n);
 for(let i=0;i<n;i++)out[i]=rgba[i*4]/255*rgba[i*4+3]/255;
 return out;
}
export function composite(original,prediction,mask,w,h){
 const n=w*h;
 if(original.length!==4*n||prediction.length!==3*n||mask.length!==n)throw Error('Invalid composite dimensions');
 const out=new Uint8ClampedArray(original);
 for(let i=0;i<n;i++){
  const a=mask[i];if(!Number.isFinite(a)||a<0||a>1)throw Error('Invalid mask');
  if(a===0)continue;
  for(let c=0;c<3;c++){
   const v=prediction[c*n+i];if(!Number.isFinite(v))throw Error('Invalid prediction');
   out[4*i+c]=Math.round(original[4*i+c]*(1-a)+255*Math.max(0,Math.min(1,v))*a);
  }
 }
 return out;
}
export async function decodeImage(file,w,h){
 if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>25*1024*1024)throw Error('Choose PNG, JPEG or WebP up to 25 MB');
 const bitmap=await createImageBitmap(file);
 try{
  if(bitmap.width*bitmap.height>40000000)throw Error('Image exceeds 40 megapixels');
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  // Preserve aspect ratio; black padding is part of the model input contract.
  const s=Math.min(w/bitmap.width,h/bitmap.height);
  ctx.fillStyle='#000';ctx.fillRect(0,0,w,h);
  ctx.drawImage(bitmap,(w-bitmap.width*s)/2,(h-bitmap.height*s)/2,bitmap.width*s,bitmap.height*s);
  return ctx.getImageData(0,0,w,h).data;
 }finally{bitmap.close();}
}
