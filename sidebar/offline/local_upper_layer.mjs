// Combine semantic parsing with the existing skin/hair/hand protection.
export async function upperLayer(source,points,mask){
 const root=new URL('./depth-assets/',import.meta.url);
 const {AutoModelForSemanticSegmentation,AutoProcessor,env,RawImage}=await import(new URL('transformers.web.js',root).href);
 env.allowRemoteModels=false;env.allowLocalModels=true;env.useBrowserCache=false;
 env.localModelPath=new URL('models/',root).href;
 Object.assign(env.backends.onnx.wasm,{numThreads:1,proxy:false,wasmPaths:new URL('wasm/',root).href});
 const {width:w,height:h}=source;
 const cx=(points[11].x+points[12].x)*w/2,top=(points[11].y+points[12].y)*h/2;
 const height=(points[23].y+points[24].y)*h/2-top;
 const side=Math.ceil(Math.max(height*2.25,Math.abs(points[11].x-points[12].x)*2.6*w));
 if(height<30||side>2*Math.max(w,h))throw Error('Unclear torso');
 const ox=Math.round(cx-side/2),oy=Math.round(top+height*.4-side/2);
 const crop=document.createElement('canvas');crop.width=crop.height=side;
 const ctx=crop.getContext('2d');ctx.drawImage(source,-ox,-oy);
 const rgba=ctx.getImageData(0,0,side,side).data;
 const processor=await AutoProcessor.from_pretrained('upper-clothes',{local_files_only:true});
 const pipe=await AutoModelForSemanticSegmentation.from_pretrained('upper-clothes',{device:'wasm',dtype:'q8',local_files_only:true});
 try{
  const input=await processor(new RawImage(rgba,side,side,4).rgb());
  const {logits}=await pipe(input);
  const [batch,classes,rows,cols]=logits.dims;
  const upperId=Number(Object.keys(pipe.config.id2label).find(k=>/^upper[ _-]?clothes?$/i.test(pipe.config.id2label[k])));
  if(batch!==1||!(upperId>=0&&upperId<classes)||!logits.data.every(Number.isFinite))throw Error('Invalid clothing logits');
  const n=rows*cols,upper={width:cols,height:rows,data:new Uint8Array(n)};
  for(let i=0;i<n;i++){
   let best=0;
   for(let k=1;k<classes;k++)if(logits.data[k*n+i]>logits.data[best*n+i])best=k;
   if(best===upperId)upper.data[i]=255;
  }
  const labels=new Uint8Array(w*h);let count=0;
  for(let y=Math.max(oy,0);y<Math.min(oy+side,h);y++)for(let x=Math.max(ox,0);x<Math.min(ox+side,w);x++){
   const i=Math.floor((y-oy)*upper.height/side)*upper.width+Math.floor((x-ox)*upper.width/side);
   if(upper.data[i]<128||mask.labels[Math.floor(y*mask.height/h)*mask.width+Math.floor(x*mask.width/w)]!==4)continue;
   labels[y*w+x]=4;count++;
  }
  if(count<150)throw Error('Upper garment uncertain');
  return {width:w,height:h,labels,count,upperOnly:true};
 }finally{await pipe.dispose();}
}
