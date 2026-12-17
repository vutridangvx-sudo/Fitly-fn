import {describe,it,expect} from 'vitest';
import {warpTorso} from '../sidebar/offline/local_torso_warp.mjs';
function fixture(){
 const w=100,h=120, data=new Uint8ClampedArray(w*h*4).fill(255);
 const g=new Uint8ClampedArray(60*60*4);
 for(let y=5;y<55;y++)for(let x=5;x<55;x++)g.set([180,30,20,255],(y*60+x)*4);
 const points=[];for(const [i,x,y] of [[11,.25,.25],[12,.75,.25],[23,.25,.75],[24,.75,.75]])points[i]={x,y,visibility:.99};
 const labels=new Uint8Array(w*h).fill(4);
 for(let y=45;y<55;y++)for(let x=40;x<60;x++)labels[y*w+x]=2;
 return [{width:w,height:h,data},{width:60,height:60,data:g},points,{width:w,height:h,labels}];
}
describe('torso protection',()=>{
 it('preserves skin and pixels outside torso',()=>{
 const args=fixture(), out=warpTorso(...args);
 for(let y=0;y<120;y++)for(let x=0;x<100;x++){
 const i=(y*100+x)*4;
 if(args[3].labels[y*100+x]!==4||x<25||x>75||y<30||y>90)expect(out.data.slice(i,i+4)).toEqual(args[0].data.slice(i,i+4));
 }
 expect(out.data[(60*100+50)*4+1]).toBeLessThan(50);
 });
 it('leaves both sides of depth jumps unchanged and rejects invalid maps',()=>{
  const args=fixture(),depth={width:100,height:120,values:Float32Array.from({length:12000},(_,i)=>i%100<50?1:2)};
  const out=warpTorso(...args,depth);
  for(const x of [49,50])expect(out.data[(60*100+x)*4+1]).toBe(255);
  expect(out.data[(60*100+52)*4+1]).toBeLessThan(50);
  depth.values[0]=NaN;
  expect(()=>warpTorso(...args,depth)).toThrow('Depth map');
  depth.values.fill(1);
  expect(()=>warpTorso(...args,depth)).toThrow('variation');
 });
 it('protects contrasting trousers even when both garments have label 4',()=>{
  const args=fixture();
  for(let y=70;y<120;y++)for(let x=0;x<100;x++)args[0].data.set([0,30,90,255],4*(y*100+x));
  const result=warpTorso(...args);
  expect(result.data.slice(70*400)).toEqual(args[0].data.slice(70*400));
  expect(result.data[(60*100+50)*4+1]).toBeLessThan(50);
 });
 it('aligns clothing above shoulder joints without painting skin',()=>{
  const args=fixture();
  const depth={width:100,height:120,values:Float32Array.from({length:12000},(_,i)=>i/12000)};
  const mask=args[3].labels;
  for(let y=0;y<26;y++)mask.fill(0,y*100,(y+1)*100);
  mask[2800+50]=2;
  const {data}=warpTorso(...args,depth);
  expect(data[4*(2800+35)+1]).toBeLessThan(100);
  expect(data[4*(2800+50)+1]).toBe(255);
  expect(data[4*(2500+35)+1]).toBe(255);
 });
 it('extracts the original shirt independently of the selected garment',()=>{
  const args=fixture(),mask=args[3];
  mask.upperOnly=true;
  mask.count=mask.labels.filter(v=>v===4).length;
  const result=warpTorso(...args);
  expect(result.oldLayer[4*(50*100+45)+3]).toBe(0);
  expect(result.oldLayer.slice(4*6050,4*6051)).toEqual(args[0].data.slice(4*6050,4*6051));
  expect(result.data[4*6050+1]).not.toBe(result.oldLayer[4*6050+1]);
 });
 it('rejects uncertain landmarks',()=>{const args=fixture();args[2][11].visibility=.1;expect(()=>warpTorso(...args)).toThrow('confidence');});
});
