// No CDN or remote inference: runtime and model assets must be packaged.
export async function openBodyVision(){
 const root=new URL('./vision-assets/',import.meta.url);
 const {FilesetResolver,PoseLandmarker,ImageSegmenter}=await import(new URL('vision_bundle.mjs',root).href);
 const files=await FilesetResolver.forVisionTasks(new URL('wasm/',root).href);
 let pose,segmenter;
 try{
  pose=await PoseLandmarker.createFromOptions(files,{baseOptions:{modelAssetPath:new URL('pose_landmarker_lite.task',root).href,delegate:'CPU'},runningMode:'IMAGE',numPoses:1});
  segmenter=await ImageSegmenter.createFromOptions(files,{baseOptions:{modelAssetPath:new URL('selfie_multiclass_256x256.tflite',root).href,delegate:'CPU'},runningMode:'IMAGE',outputCategoryMask:true,outputConfidenceMasks:false});
 }catch(e){pose?.close();segmenter?.close();throw e;}
 let closed=false;
 return {
  analyze(image){
   if(closed)throw Error('Vision engine closed');
   const points=pose.detect(image).landmarks?.[0];
   if(!points||[11,12,23,24].some(i=>!points[i]||points[i].visibility<0.6||!Number.isFinite(points[i].x)||!Number.isFinite(points[i].y)))throw Error('Use a clear front-facing photo with shoulders and hips visible');
   let mask;
   segmenter.segment(image,result=>{
    const m=result.categoryMask;
    if(m)mask={width:m.width,height:m.height,labels:new Uint8Array(m.getAsUint8Array())};
   });
   if(!mask||mask.labels.length!==mask.width*mask.height)throw Error('No valid segmentation mask');
   return {points,mask};
  },
  close(){if(!closed){closed=true;pose.close();segmenter.close();}}
 };
}
