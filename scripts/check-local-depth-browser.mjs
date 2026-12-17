import {chromium} from 'playwright';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
const profile=await mkdtemp(join(tmpdir(),'fitly-depth-'));
const extension=resolve('.');
let context;
const report={passed:false,fixture:'synthetic gradient and shapes; not human-image quality validation',externalRequests:[]};
try{
 context=await chromium.launchPersistentContext(profile,{channel:'chromium',headless:false,args:['--disable-extensions-except='+extension,'--load-extension='+extension]});
 let worker=context.serviceWorkers()[0];
 if(!worker)worker=await context.waitForEvent('serviceworker',{timeout:30000});
 const id=new URL(worker.url()).host;
 await context.route(/^https?:\/\//,route=>{report.externalRequests.push(new URL(route.request().url()).origin);return route.abort();});
 const page=await context.newPage();
 await page.goto('chrome-extension://'+id+'/sidebar/index.html');
 report.inference=await page.evaluate(async()=>{
  const {openDepthEngine}=await import(chrome.runtime.getURL('sidebar/offline/local_depth_engine.mjs'));
  const canvas=document.createElement('canvas');canvas.width=320;canvas.height=240;
  const ctx=canvas.getContext('2d');const gradient=ctx.createLinearGradient(0,0,320,240);gradient.addColorStop(0,'#bbb');gradient.addColorStop(1,'#333');ctx.fillStyle=gradient;ctx.fillRect(0,0,320,240);ctx.fillStyle='#e5aa66';ctx.fillRect(100,40,120,170);ctx.fillStyle='#233444';ctx.fillRect(130,70,45,80);
  const start=performance.now();const engine=await openDepthEngine();
  try{
   const d=await engine.analyze(canvas);let min=Infinity,max=-Infinity;for(const v of d.values){min=Math.min(min,v);max=Math.max(max,v);}
   if(!Number.isFinite(min)||!Number.isFinite(max)||max-min<1e-6)throw Error('Constant or invalid depth');
   return {backend:d.backend,width:d.width,height:d.height,min,max,elapsedMs:Math.round(performance.now()-start)};
  }finally{await engine.close();}
 });
 report.passed=true;
}catch(e){report.error=String(e);process.exitCode=1;}
finally{await context?.close();await rm(profile,{recursive:true,force:true});await writeFile('local-depth-report.json',JSON.stringify(report,null,2));console.log(report);}
