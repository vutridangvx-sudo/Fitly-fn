import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const profile=await mkdtemp(join(tmpdir(),'fitly-depth-'));
const extension=resolve('.');
let context;
const report={passed:false,fixture:'Matplotlib grace_hopper.jpg (US Navy portrait), depth smoke test only',externalRequests:[]};
try{
 // Acquire public test data before opening Chromium. Never fetch from the extension.
 const photo=process.env.FITLY_TEST_PHOTO ? await readFile(process.env.FITLY_TEST_PHOTO) :
  Buffer.from(await (await fetch('https://raw.githubusercontent.com/matplotlib/matplotlib/v3.8.4/lib/matplotlib/mpl-data/sample_data/grace_hopper.jpg',{signal:AbortSignal.timeout(30000)})).arrayBuffer());
 report.sha256=createHash('sha256').update(photo).digest('hex');
 if(report.sha256!=='a8ca6d734765703b09728ab47fe59f473d93ae3967fc24c7c0288c3c7adb7130')throw Error('Unexpected fixture digest');
 // Public upstream demo pair for validation only. Never package with Fitly.
 const fixtures=await Promise.all(['person3.png','garment3.jpeg','garment7.jpg'].map(async name=>{
  const res=await fetch('https://huggingface.co/spaces/fashn-ai/fashn-vton-1.5/resolve/main/assets/examples/'+name,{signal:AbortSignal.timeout(45000)});
  if(!res.ok)throw Error(name+' HTTP '+res.status);
  const buffer=Buffer.from(await res.arrayBuffer());
  if(buffer.length>25*1024*1024)throw Error('Oversize fixture');
  const expected={"person3.png":"befcbc71f0bdd331d1148974f2db5377fa5b8d90969d6153a5d27cb1a135f418","garment3.jpeg":"182917cd3a6380ffb7994bdac0e7cce8d197af4b2ae344d98657e85dcffff96d","garment7.jpg":"968d7dd2fff92d11bd5595ccaeabc56eabb3bc1de51994605f30925e0e02c62f"};
  if(createHash('sha256').update(buffer).digest('hex')!==expected[name])throw Error('Fixture changed: '+name);
  return {name,buffer,mimeType:name.endsWith('png')?'image/png':'image/jpeg'};
 }));
 context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:false,args:['--disable-extensions-except='+extension,'--load-extension='+extension]});
 let worker=context.serviceWorkers()[0];
 if(!worker)worker=await context.waitForEvent('serviceworker',{timeout:30000});
 const id=new URL(worker.url()).host;
 await context.route(/^https?:\/\//,route=>{report.externalRequests.push(new URL(route.request().url()).origin);return route.abort();});
 await context.setOffline(true);
 const page=await context.newPage();
 await page.goto('chrome-extension://'+id+'/sidebar/index.html');
 report.inference=await page.evaluate(async data=>{
  const {openDepthEngine}=await import(chrome.runtime.getURL('sidebar/offline/local_depth_engine.mjs'));
  const img=new Image();
  img.src='data:image/jpeg;base64,'+data;
  await img.decode();
  if(img.width!==512||img.height!==600)throw Error('Unexpected portrait dimensions');
  const canvas=document.createElement('canvas');
  canvas.width=img.width;canvas.height=img.height;
  canvas.getContext('2d').drawImage(img,0,0);
  const start=performance.now();const engine=await openDepthEngine();
  try{
   const d=await engine.analyze(canvas);let min=Infinity,max=-Infinity;for(const v of d.values){min=Math.min(min,v);max=Math.max(max,v);}
   if(!Number.isFinite(min)||!Number.isFinite(max)||max-min<1e-6)throw Error('Constant or invalid depth');
   return {backend:d.backend,width:d.width,height:d.height,min,max,elapsedMs:Math.round(performance.now()-start)};
  }finally{await engine.close();}
 },photo.toString('base64'));
 const dialog=page.locator('dialog').filter({has:page.getByLabel('Garment photo',{exact:true})});
 await dialog.evaluate(d=>d.showModal());
 await dialog.getByLabel('Person photo',{exact:true}).setInputFiles(fixtures[0]);
 for(const garment of fixtures.slice(1)){
 await dialog.getByLabel('Garment photo',{exact:true}).setInputFiles(garment);
 await dialog.getByRole('button',{name:'Try on locally'}).click();
 await page.waitForFunction(()=>!document.querySelector('dialog[open] button').disabled,null,{timeout:90000});
 report.preview=await dialog.getByRole('status').innerText();
 console.log('Preview status',report.preview);
 const thumb=await dialog.evaluate(async d=>{
  const c=document.createElement('canvas');c.width=1350;c.height=600;
  const ctx=c.getContext('2d');
  const items=await Promise.all([...d.querySelectorAll('input')].map(i=>createImageBitmap(i.files[0])));
  items.push(d.querySelector('canvas'));
  items.forEach((item,i)=>{if(item.width){const s=Math.min(450/item.width,600/item.height);ctx.drawImage(item,i*450,0,item.width*s,item.height*s);}});
  return c.toDataURL('image/jpeg',.8);
 });
 await writeFile('review-'+garment.name+'.jpg',Buffer.from(thumb.split(',')[1],'base64'));
 (report.cases??=[]).push({name:garment.name,status:report.preview});
 if(!report.preview.includes('coverage:'))continue;
 await dialog.getByRole('button',{name:'Show original shirt'}).click();
 const layer=await dialog.evaluate(d=>{
  const c=d.querySelector('canvas');
  const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
  let pixels=0;
  for(let i=3;i<data.length;i+=4)if(data[i])pixels++;
  if(pixels<150||pixels>=c.width*c.height)throw Error('Invalid extracted shirt');
  return {pixels,url:c.toDataURL()};
 });
 await writeFile('review-'+garment.name+'-layer.png',Buffer.from(layer.url.split(',')[1],'base64'));
 report.cases.at(-1).shirtPixels=layer.pixels;
 await dialog.getByRole('button',{name:'Back to preview'}).click();
 report.cases.at(-1).comparison=await dialog.evaluate(async (d,layerURL)=>{
  const output=d.querySelector('canvas'),{width,height}=output;
  const input=document.createElement('canvas');input.width=width;input.height=height;
  const bmp=await createImageBitmap(d.querySelector('input').files[0]);
  input.getContext('2d').drawImage(bmp,0,0,width,height);bmp.close();
  const {openBodyVision}=await import(chrome.runtime.getURL('sidebar/offline/local_body_vision.mjs'));
  const engine=await openBodyVision();
  try{
   const {mask,points}=engine.analyze(input);
   const pixels=c=>c.getContext('2d').getImageData(0,0,width,height).data;
   const a=pixels(input),b=pixels(output);
   const shirt=new Image();shirt.src=layerURL;await shirt.decode();
   input.getContext('2d').clearRect(0,0,width,height);
   input.getContext('2d').drawImage(shirt,0,0);
   const rgba=pixels(input);
   let changed=0,leaks=0;
   for(let i=0;i<width*height;i++){
    if([0,1,2,3].every(k=>a[4*i+k]===b[4*i+k]))continue;
    if(!rgba[4*i+3])throw Error('Change outside extracted shirt');
    changed++;
    if(mask.labels[Math.floor((i%width)*mask.width/width)+mask.width*Math.floor(Math.floor(i/width)*mask.height/height)]!==4)leaks++;
   }
   if(changed<100||leaks)throw Error('Changed pixels '+changed+', outside clothing '+leaks);
   return {width,height,landmarks:points.length,changed,leaks};
  }finally{engine.close();}
 },layer.url);
 }
 if(report.cases.some(c=>!c.comparison))throw Error('Missing required preview');
 if(report.externalRequests.length)throw Error('Unexpected browser HTTP(S) request');
 report.passed=true;
}catch(e){report.error=String(e);process.exitCode=1;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});await writeFile('local-depth-report.json',JSON.stringify(report,null,2));console.log(report);}
