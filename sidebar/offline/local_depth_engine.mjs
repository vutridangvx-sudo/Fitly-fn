// Runtime and model must be packaged locally; no remote fallback.
export async function openDepthEngine(){
 const root=new URL('./depth-assets/',import.meta.url);
 const {env,pipeline,RawImage}=await import(new URL('transformers.web.js',root).href);
 env.allowRemoteModels=false;
 env.allowLocalModels=true;
 env.localModelPath=new URL('models/',root).href;
 env.useBrowserCache=false;
 env.backends.onnx.wasm.wasmPaths=new URL('wasm/',root).href;
 env.backends.onnx.wasm.numThreads=1;
 env.backends.onnx.wasm.proxy=false;
 let pipe,backend;
 const errors=[];
 for(const device of ['webgpu','wasm']){
  try{pipe=await pipeline('depth-estimation','depth-anything-v2-small',{device,dtype:device==='webgpu'?'fp16':'q8',local_files_only:true});backend=device;break;}
  catch(e){errors.push(device+': '+e.message);}
 }
 if(!pipe)throw Error('Local depth unavailable: '+errors.join('; '));
 let busy=false,closed=false;
 return {backend,async analyze(canvas){
  if(closed||busy)throw Error('Depth engine unavailable');
  busy=true;
  try{
   const {width,height}=canvas;
   if(!width||!height||width*height>4000000)throw Error('Invalid input image');
   const rgba=canvas.getContext('2d').getImageData(0,0,width,height).data;
   const rgb=new Uint8ClampedArray(width*height*3);
   for(let i=0;i<width*height;i++)rgb.set(rgba.subarray(i*4,i*4+3),i*3);
   const result=await pipe(new RawImage(rgb,width,height,3));
   const t=result.predicted_depth;
   const [h,w]=t.dims.slice(-2);
   const values=Float32Array.from(t.data);
   if(!w||!h||values.length!==w*h||!values.every(Number.isFinite))throw Error('Invalid depth tensor');
   return {width:w,height:h,values,kind:'relative-inverse-depth',backend};
  }finally{busy=false;}
 },async close(){if(busy)throw Error('Depth inference active');if(!closed){closed=true;await pipe.dispose();}}};
}
