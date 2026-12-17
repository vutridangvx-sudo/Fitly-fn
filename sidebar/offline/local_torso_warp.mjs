// Conservative 2D upper-body preview, not a generative try-on model.
// Requires a front-facing sleeveless garment with transparent background.
export function warpTorso(person,garment,points,mask,depth=null){
 const {width:w,height:h,data:src}=person;
 const {width:gw,height:gh,data:g}=garment;
 if(![w,h,gw,gh,mask.width,mask.height].every(v=>Number.isInteger(v)&&v>0)||src.length!==w*h*4||g.length!==gw*gh*4||mask.labels.length!==mask.width*mask.height)throw Error('Invalid image dimensions');
 // A depth jump can indicate an occluder even inside a clothing label.
 // Use only relative differences. Never convert inverse depth into body size.
 let discontinuity;
 if(depth){
  if(depth.width!==w||depth.height!==h||depth.values?.length!==w*h||
     !depth.values.every(Number.isFinite))throw Error('Depth map does not match photo');
  const z=depth.values,sample=[];
  for(let i=0;i<z.length;i+=Math.max(1,Math.floor(z.length/8192)))sample.push(z[i]);
  sample.sort((a,b)=>a-b);
  const span=sample[Math.floor(sample.length*.98)]-sample[Math.floor(sample.length*.02)];
  if(span<1e-6)throw Error('Insufficient relative depth variation');
  const r=Math.max(1,Math.round(Math.min(w,h)/160));
  discontinuity=(x,y)=>{
   if(x<r||y<r||x>=w-r||y>=h-r)return true;
   const i=y*w+x;
   return Math.max(Math.abs(z[i]-z[i-r]),Math.abs(z[i]-z[i+r]),
    Math.abs(z[i]-z[i-r*w]),Math.abs(z[i]-z[i+r*w]))>span*.12;
  };
 }
 let x0=gw,y0=gh,x1=-1,y1=-1,clear=0;
 for(let y=0;y<gh;y++)for(let x=0;x<gw;x++){const a=g[(y*gw+x)*4+3];if(a<16)clear++;if(a>128){x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}}
 if(clear<gw*gh*.03||x1-x0<8||y1-y0<8)throw Error('Use a transparent PNG of a sleeveless top');
 if([11,12,23,24].some(i=>!points?.[i]||!Number.isFinite(points[i].visibility)||points[i].visibility<.6))throw Error('Low confidence torso landmarks');
 const p=[11,12,23,24].map(i=>({x:points[i].x*w,y:points[i].y*h}));
 if(p.some(q=>!Number.isFinite(q.x)||!Number.isFinite(q.y)||q.x<0||q.x>=w||q.y<0||q.y>=h))throw Error('Torso outside image');
 const [a,b]=p.slice(0,2).sort((a,b)=>a.x-b.x),[c,d]=p.slice(2).sort((a,b)=>a.x-b.x);
 const top=(a.y+b.y)/2, bottom=(c.y+d.y)/2, height=bottom-top, sw=b.x-a.x, hw=d.x-c.x;
 if(height<30||sw<25||hw<20||Math.abs(a.y-b.y)>sw*.18||Math.abs(c.y-d.y)>hw*.2||hw/sw<.55||hw/sw>1.5)throw Error('Unsupported pose: face the camera with level shoulders');
 // Estimate panel width below the sleeves from contiguous opaque runs
 // crossing the center line. Ignore detached sleeves and background shadows.
 const mid=Math.round((x0+x1)/2),rows=[];
 for(let y=Math.round(y0+.52*(y1-y0));y<=y0+.88*(y1-y0);y++){
  const solid=x=>g[(y*gw+x)*4+3]>128;
  if(!solid(mid))continue;
  let l=mid,r=mid;
  while(l>x0&&solid(l-1))l--;
  while(r<x1&&solid(r+1))r++;
  rows.push([l,r]);
 }
 if(rows.length<(y1-y0)*.22)throw Error('Unclear front panel');
 const median=i=>rows.map(row=>row[i]).sort((a,b)=>a-b)[Math.floor(rows.length/2)];
 const l=median(0),r=median(1),panelWidth=r-l;
 if(panelWidth<.38*(x1-x0)||panelWidth<8)throw Error('Unreliable garment width');
 const outerLeft=x0,outerRight=x1;
 x0=l;x1=r;
 const panelHeight=Math.min(height,(y1-y0)*sw/panelWidth);
 if(panelHeight<height*.45)throw Error('Unsupported short garment');
 const ratio=panelWidth/(y1-y0),target=(sw+hw)/2/panelHeight;
 if(target/ratio<.55||target/ratio>1.8)throw Error('Garment proportions do not match torso');
 // Clothing class includes trousers. Look for a broad color transition
 // across the waist and conservatively stop before the hip landmarks.
 const labelAt=(x,y)=>mask.labels[Math.floor(y*mask.height/h)*mask.width+Math.floor(x*mask.width/w)];
 let hem=height*.82,best=42;
 const gap=Math.max(1,Math.round(height*.035));
 for(let y=Math.ceil(top+.52*height);y<top+.84*height;y++){
  const delta=[],center=(a.x+b.x+(c.x+d.x-a.x-b.x)*(y-top)/height)/2;
  for(let x=Math.ceil(center-.27*hw);x<=center+.27*hw;x++){
   if(x<0||x>=w||labelAt(x,y-gap)!==4||labelAt(x,y+gap)!==4)continue;
   let distance=0;
   for(let k=0;k<3;k++)distance+=Math.abs(src[((y-gap)*w+x)*4+k]-src[((y+gap)*w+x)*4+k]);
   delta.push(distance/3);
  }
  if(delta.length<hw*.32)continue;
  delta.sort((a,b)=>a-b);
  const score=delta[Math.floor(delta.length*.35)];
  if(score>best){best=score;hem=Math.min(height*.82,y-top-Math.ceil(gap/2));}
 }
 // Shoulder joints are below the fabric ridge. Estimate its offset from
 // clothing above each joint, ignoring isolated labels and the neck.
 const liftAt=q=>{
  if(!depth)return 0;
  let lift=0;
  for(let dy=1;dy<=Math.min(sw*.22,height*.16,q.y);dy++){
   let count=0;
   const radius=Math.round(sw*.12);
   for(let x=Math.round(q.x)-radius;x<=Math.round(q.x)+radius;x++)
    if(x>=0&&x<w&&labelAt(x,Math.floor(q.y-dy))===4)count++;
   if(count<radius*.6)break;
   lift=dy;
  }
  return lift;
 };
 const ridgeL=a.y-liftAt(a),ridgeR=b.y-liftAt(b);
 // For closed-neck tops, fit the top edge to the visible shirt contour.
 // Keep low necklines open and stop correction above the chest print.
 let first=y0;
 while(first<=y1&&g[(first*gw+mid)*4+3]<128)first++;
 const closedNeck=depth&&first-y0<.10*(y1-y0);
 const contour=new Float32Array(w).fill(NaN),seam=new Float32Array(w).fill(top+hem);
 if(closedNeck){
  for(let x=Math.max(0,Math.floor(a.x-.35*sw));x<=Math.min(w-1,b.x+.35*sw);x++){
   for(let y=Math.max(0,Math.floor(top-.26*height));y<=Math.min(h-3,top+.04*height);y++){
    if(labelAt(x,y)===4&&labelAt(x,y+1)===4&&labelAt(x,y+2)===4){contour[x]=y;break;}
   }
   // Refine the common waist estimate only at a strong local color edge.
   if(best<=42)continue;
   let peak=42;
   for(let y=Math.round(top+hem-gap);y<=Math.min(h-2,top+hem+3*gap);y++){
    if(labelAt(x,y-1)!==4||labelAt(x,y+1)!==4)continue;
    let diff=0;
    for(let k=0;k<3;k++)diff+=Math.abs(src[((y-1)*w+x)*4+k]-src[((y+1)*w+x)*4+k])/3;
    if(diff>peak){peak=diff;seam[x]=y;}
   }
  }
 }
 // A semantic shirt layer can end above or below the pose-based waist.
 // Measure its actual visible hem and side seams. Do not infer skin behind it.
 const sideL=new Float32Array(h),sideR=new Float32Array(h);
 if(mask.upperOnly){
  for(let y=Math.max(0,Math.floor(top-.3*height));y<Math.min(h,top+height*1.12);y++){
   const v=Math.max(0,(y-top)/height),cx=((a.x+b.x)*(1-v)+(c.x+d.x)*v)/2;
   let l=w,r=-1;
   for(let x=Math.max(0,Math.floor(cx-.95*sw));x<Math.min(w,cx+.95*sw);x++){
    if(labelAt(x,y)!==4)continue;
    l=Math.min(x,l);r=x;
    if(closedNeck&&y>top+.45*height)seam[x]=y+1;
   }
   // Only trust two-sided observations, otherwise a hand can pull the logo sideways.
   if(cx-l>sw*.29&&r-cx>sw*.29&&r-l<sw*1.85){
    sideL[y]=l;sideR[y]=r;
   }
  }
 }
 const out=new Uint8ClampedArray(src);
 const oldLayer=mask.upperOnly?new Uint8ClampedArray(src.length):null;
 let replaced=0;let changed=0,clothes=0;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const label=mask.labels[Math.min(mask.height-1,Math.floor(y*mask.height/h))*mask.width+Math.min(mask.width-1,Math.floor(x*mask.width/w))];
  if(label!==4)continue;
  if(oldLayer)oldLayer.set(src.subarray(4*(y*w+x),4*(y*w+x+1)),4*(y*w+x));
  const t=Math.max(0,Math.min(1,(x-a.x)/sw));
  const ridge=depth?ridgeL+(ridgeR-ridgeL)*t:top;
  const v=Math.max(0,(y-top)/height);
  // Keep the chest print on one horizontal reference plane. Only the
  // shoulder and bottom bands follow the local contours.
  const reference=oldLayer?(ridgeL+ridgeR)/2:ridge;
  const fixedEnd=top+panelHeight;
  const span=fixedEnd-reference;
  const chest=reference+.2*span,waist=reference+.54*span;
  let garmentV=(y-reference)/span;
  if(oldLayer&&y<chest&&chest>ridge)garmentV=.2*(y-ridge)/(chest-ridge);
  if(oldLayer&&closedNeck&&y>waist&&seam[x]>waist+gap)
   garmentV=.54+.46*(y-waist)/(seam[x]+1-waist);
  if(panelHeight+top-ridge<=0||(garmentV<0&&(!closedNeck||!Number.isFinite(contour[x])))||garmentV>1||y>=seam[x])continue;
  // Compensate for the narrowing of the hip landmarks below the ribs.
  const margin=depth?sw*(.13+.09*v):0;
  let left=a.x+(c.x-a.x)*v-margin,right=b.x+(d.x-b.x)*v+margin;
  if(sideR[y]&&v>.4){
   const influence=Math.min(1,(v-.4)*5);
   left+=influence*Math.max(-.18*sw,Math.min(0,sideL[y]-2-left));
   right+=influence*Math.min(.18*sw,Math.max(0,sideR[y]+2-right));
  }
  const u=(x-left)/(right-left);
  if((u<0||u>1)&&(!depth||garmentV>.45||u<-.38||u>1.38))continue;
  if(u>=0&&u<=1)clothes++;
  if(discontinuity?.(x,y))continue;
  const gx=x0+u*(x1-x0);
  if(gx<outerLeft||gx>outerRight)continue;
  const ix=Math.floor(gx),fx=gx-ix;
  let mapped=garmentV;
  if(closedNeck&&Number.isFinite(contour[x])&&garmentV<.19){
   let start=y0;
   while(start<y1&&g[(start*gw+ix)*4+3]<180)start++;
   const offset=(start+1-y0)/(y1-y0);
   const anchor=oldLayer?chest:ridge+.19*(panelHeight+top-ridge);
   if(offset<.18&&anchor>contour[x]&&y>=contour[x])
    mapped=offset+((oldLayer ? .2 : .19)-offset)*(y-contour[x])/(anchor-contour[x]);
  }
  if(mapped<0)continue;
  const gy=y0+mapped*(y1-y0),iy=Math.floor(gy),fy=gy-iy;
  let alpha=0,rgb=[0,0,0];
  for(let j=0;j<2;j++)for(let k=0;k<2;k++){const idx=(Math.min(gh-1,iy+j)*gw+Math.min(gw-1,ix+k))*4,weight=(k?fx:1-fx)*(j?fy:1-fy)*g[idx+3]/255;alpha+=weight;for(let z=0;z<3;z++)rgb[z]+=weight*g[idx+z];}
  if(alpha<.05)continue;
  const edge=Math.min(1,(gx-outerLeft)*.5,(outerRight-gx)*.5,closedNeck?1:mapped*30,(1-mapped)*30,(seam[x]-y)/2),blend=alpha*edge,i=(y*w+x)*4;
  for(let z=0;z<3;z++)out[i+z]=src[i+z]*(1-blend)+rgb[z]*edge;
  if(blend>.5)replaced++;
  if(blend>.5&&u>=0&&u<=1)changed++;
 }
 if(changed<100||changed/Math.max(1,clothes)<.55)throw Error('Insufficient garment coverage; preview rejected');
 return {data:out,width:w,height:h,oldLayer,coverage:oldLayer?replaced/mask.count:changed/clothes};
}
