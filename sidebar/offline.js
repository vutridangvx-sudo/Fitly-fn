'use strict';
const $ = s => document.querySelector(s);
const canvas = $('canvas'), ctx = canvas.getContext('2d'), menu = $('select');
const controls = ['size','stretch','angle','alpha','cut','tolerance'];
let model, layers = [], active, drag, busy = false;

// Only remove near-neutral bright pixels connected to the border.
function removeBackground(source,tolerance) {
  const {width:w,height:h} = source;
  const out = document.createElement('canvas');
  out.width=w; out.height=h;
  const c=out.getContext('2d');
  c.drawImage(source,0,0);
  const frame=c.getImageData(0,0,w,h), data=frame.data;
  const queue=new Uint32Array(w*h);
  let tail=0;
  function visit(i) {
    const k=i*4, r=data[k], g=data[k+1], b=data[k+2];
    const low=Math.min(r,g,b);
    if(data[k+3] && low>=190&&Math.max(Math.abs(r-data[0]),Math.abs(g-data[1]),Math.abs(b-data[2]))<=tolerance && Math.max(r,g,b)-low<22) {
      data[k+3]=0;
      queue[tail++]=i;
    }
  }
  for(let x=0;x<w;x++){visit(x);visit(w*(h-1)+x);}
  for(let y=0;y<h;y++){visit(y*w);visit(y*w+w-1);}
  for(let head=0;head<tail;head++){
    const i=queue[head];
    if(i%w) visit(i-1);
    if(i%w<w-1) visit(i+1);
    if(i>=w) visit(i-w);
    if(i<w*(h-1)) visit(i+w);
  }
  c.putImageData(frame,0,0);
  return out;
}

async function decode(file,limit) {
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>16000000)
    throw Error('Chọn JPEG, PNG hoặc WebP tối đa 16 MB.');
  const bitmap=await createImageBitmap(file);
  try {
    const scale=Math.min(1,limit/Math.max(bitmap.width,bitmap.height));
    const image=document.createElement('canvas');
    image.width=Math.max(1,Math.round(bitmap.width*scale));
    image.height=Math.max(1,Math.round(bitmap.height*scale));
    image.getContext('2d').drawImage(bitmap,0,0,image.width,image.height);
    return image;
  } finally {bitmap.close();}
}

function paint(){
  const {width:w,height:h}=canvas;
  ctx.clearRect(0,0,w,h);
  if(!model)return;
  ctx.drawImage(model,0,0);
  for(const l of layers){
    const image=l.cut ? (l.mask ??= removeBackground(l.image,l.tolerance)) : l.image;
    const width=w*l.size/100, height=width*image.height/image.width*l.stretch/100;
    ctx.save();
    ctx.translate(l.x*w,l.y*h);
    ctx.rotate(l.angle*Math.PI/180);
    ctx.globalAlpha=l.alpha/100;
    ctx.drawImage(image,-width/2,-height/2,width,height);
    ctx.restore();
  }
}

function sync(){
  drag=null;
  $('#empty').hidden=!!model;
  $('#items').disabled=busy||!model||layers.length>=6;
  $('#person').disabled=$('#reset').disabled=busy;
  $('fieldset').disabled=busy||!active;
  menu.replaceChildren(...layers.map((l,i)=>new Option((i+1)+' · '+l.name,i)));
  menu.selectedIndex=layers.indexOf(active);
  if(active)for(const key of controls) $('#'+key)[key==='cut'?'checked':'value']=active[key];
  paint();
}
for(const input of document.querySelectorAll('[type=file]')) input.onchange=async()=>{
  const files=Array.from(input.files);
  input.value='';
  if(!files.length||busy)return;
  busy=true;
  sync();
  $('#msg').textContent='Đang đọc ảnh…';
  try {
    if(input.id==='person'){
      model=await decode(files[0],2048);
      canvas.width=model.width; canvas.height=model.height;
    } else {
      if(files.length+layers.length>6)throw Error('Tối đa 6 lớp. Hãy chọn ít ảnh hơn.');
      const pending=[];
      for(const file of files) pending.push({image:await decode(file,1200),name:file.name,
        x:.46,y:.445,size:67,stretch:65,tolerance:2,angle:0,alpha:100,cut:true});
      layers.push(...pending);
      active=layers.at(-1);
    }
    $('#msg').textContent=active?'Nếu mất chi tiết màu trắng, hãy bỏ tách nền.':'';
  }catch(e){$('#msg').textContent=e.name==='Error'?e.message:'Không đọc được ảnh. Hãy chọn ảnh khác.';}
  finally{busy=false;sync();}
};
menu.onchange=()=>{active=layers[menu.selectedIndex];sync();};
for(const key of controls) $('#'+key).oninput=e=>{
  if(key==='tolerance') active.mask=null;
  active[key]=key==='cut'?e.target.checked:e.target.valueAsNumber;
  paint();
};
canvas.onpointerdown=e=>{
  if(!active||busy||!e.isPrimary)return;
  const rect=canvas.getBoundingClientRect();
  const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,left:active.x,top:active.y,scale};
  canvas.setPointerCapture(e.pointerId);
};
canvas.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  const clamp=x=>Math.max(0,Math.min(1,x));
  active.x=clamp(drag.left+(e.clientX-drag.x)/(canvas.width*drag.scale));
  active.y=clamp(drag.top+(e.clientY-drag.y)/(canvas.height*drag.scale));
  paint();
};
canvas.onlostpointercapture=()=>{drag=null;};
$('#front').onclick=()=>{layers=layers.filter(l=>l!==active);layers.push(active);sync();};
$('#remove').onclick=()=>{layers=layers.filter(l=>l!==active);active=layers.at(-1);sync();};
$('#reset').onclick=()=>{model=active=null;layers=[];$('#msg').textContent='';sync();};
$('#save').onclick=()=>canvas.toBlob(blob=>{
  if(!blob){$('#msg').textContent='Không lưu được ảnh.';return;}
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);a.download='Fitly.png';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),30000);
});
