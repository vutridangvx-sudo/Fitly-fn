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
 if(report.externalRequests.length)throw Error('Unexpected browser HTTP(S) request');
 report.passed=true;
}catch(e){report.error=String(e);process.exitCode=1;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});await writeFile('local-depth-report.json',JSON.stringify(report,null,2));console.log(report);}
