'use strict';
const $ = s => document.querySelector(s);
const canvas = $('canvas'), ctx = canvas.getContext('2d'), menu = $('select');
const controls = ['hem','lean','size','stretch','angle','alpha','cut','tolerance'];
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

// Estimate torso position only for a single subject against a light studio backdrop.
function fitTop(){
  const sample=document.createElement('canvas');
  sample.width=sample.height=100;
  const c=sample.getContext('2d');
  c.drawImage(model,0,0,100,100);
  const pixels=c.getImageData(0,0,100,100).data;
  function span(y){
    const row=y*400, ends=[row,row+396];
    if(ends.some(i=>Math.min(...pixels.slice(i,i+3))<160))return null;
    const xs=[];
    for(let x=1;x<99;x++){
      if([0,1,2].some(k=>Math.abs(pixels[row+x*4+k]-
        (pixels[row+k]*(99-x)+pixels[row+396+k]*x)/99)>23))xs.push(x);
    }
    if(xs.length<10)return null;
    const left=xs[1],right=xs.at(-2);
    return {width:right-left+1,center:(left+right+1)/2};
  }
  const head=span(16), chest=span(37), waist=span(58);
  if(!head||!chest||!waist||chest.width<25||chest.width>82||
      chest.width<head.width*1.15||Math.abs(chest.center-waist.center)>20){
    $('#msg').textContent='Không xác định được thân người. Hãy kéo và chỉnh bằng thanh trượt.';
    return;
  }
  let top=27;
  for(let y=21;y<35;y++){
    if(span(y)?.width>chest.width*.77){top=y-2;break;}
  }
  const garment=active.cut?(active.mask??=removeBackground(active.image,active.tolerance)):active.image;
  const g=garment.getContext('2d').getImageData(0,0,garment.width,garment.height).data;
  let x0=garment.width,x1=0,y0=garment.height,y1=0;
  for(let i=3;i<g.length;i+=4)if(g[i]>120){
    const x=(i>>2)%garment.width,y=Math.floor((i>>2)/garment.width);
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);
  }
  if(x1<=x0||y1<=y0){$('#msg').textContent='Thử giảm độ nhạy tách nền.';return;}
  const size=Math.min(170,Math.round(chest.width*1.09*garment.width/(x1-x0)));
  const height=(62-top)*garment.height/(y1-y0);
  Object.assign(active,{size,x:chest.center/100,y:(top+height*(.5-y0/garment.height))/100,
    stretch:Math.max(30,Math.min(220,Math.round(100*height*model.height*garment.width/
      (size*model.width*garment.height)))),angle:0,hem:93,
    lean:Math.round(100*(waist.center-chest.center)/size)});
  $('#msg').textContent='Đã căn sơ bộ. Chỉnh gấu áo và eo nếu cần.';
  sync();
}
$('#fit').onclick=fitTop;

let strokes=[], brushing=false;
function brushMode(on){
  brushing=on;
  $('#brush').setAttribute('aria-pressed',String(on));
  $('#radiusLabel').hidden=!on;
  canvas.style.cursor=on?'crosshair':'move';
  $('#brush').textContent=on?'Xong · Quay lại kéo':'Giữ tay / tóc';
}
$('#brush').onclick=()=>brushMode(!brushing);
$('#undo').onclick=()=>{strokes.pop();paint();};
function restoreDetails(){
  $('#undo').disabled=!strokes.length;
  if(!strokes.length)return;
  ctx.save();
  ctx.beginPath();
  for(const stroke of strokes){
    for(const [x,y] of stroke.points){
      ctx.moveTo(x+stroke.r,y);
      ctx.arc(x,y,stroke.r,0,2*Math.PI);
    }
  }
  ctx.clip();
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(model,0,0);
  ctx.restore();
}
function addPoint(e){
  const stroke=strokes.at(-1);
  const x=(e.clientX-drag.originX)/drag.scale,y=(e.clientY-drag.originY)/drag.scale;
  const [a,b]=stroke.points.at(-1)||[x,y];
  const steps=Math.max(1,Math.ceil(Math.hypot(x-a,y-b)/stroke.r*2));
  for(let i=1;i<=steps;i++)stroke.points.push([a+(x-a)*i/steps,b+(y-b)*i/steps]);
  paint();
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
    if(l.hem===100 && !l.lean)ctx.drawImage(image,-width/2,-height/2,width,height);
    else {
      // Use contiguous scan lines so tapering does not leave horizontal gaps.
      const rows=Math.max(1,Math.round(height));
      for(let i=0;i<rows;i++){
        const t=Math.max(0,(i/rows-.25)/.75);
        const dx=width*t*l.lean/100, dw=width*(1+t*(l.hem/100-1));
        ctx.drawImage(image,0,i*image.height/rows,image.width,image.height/rows,
          dx-dw/2,i-Math.floor(rows/2),dw,1);
      }
    }
    ctx.restore();
  }
  restoreDetails();
}

function sync(){
  drag=null;
  if(!active){strokes=[];brushMode(false);}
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
      strokes=[];brushMode(false);canvas.width=model.width; canvas.height=model.height;
    } else {
      if(files.length+layers.length>6)throw Error('Tối đa 6 lớp. Hãy chọn ít ảnh hơn.');
      const pending=[];
      for(const file of files) pending.push({image:await decode(file,1200),name:file.name,
        hem:100,lean:0,x:.46,y:.445,size:67,stretch:65,tolerance:2,angle:0,alpha:100,cut:true});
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
  if(brushing){
    drag.originX=rect.left+(rect.width-canvas.width*scale)/2;
    drag.originY=rect.top+(rect.height-canvas.height*scale)/2;
    strokes.push({r:canvas.width*$('#radius').valueAsNumber/200,points:[]});
    addPoint(e);
  }
};
canvas.onpointermove=e=>{
  if(drag?.id!==e.pointerId)return;
  if(brushing)return addPoint(e);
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
