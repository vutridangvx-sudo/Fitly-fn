import test from 'node:test';
import assert from 'node:assert/strict';
import {warpTorso} from '../sidebar/offline/local_torso_warp.mjs';
function fixture(){
 const w=100,h=100,person={width:w,height:h,data:new Uint8ClampedArray(w*h*4).fill(255)};
 const garment={width:50,height:60,data:new Uint8ClampedArray(50*60*4)};
 for(let y=2;y<58;y++)for(let x=2;x<48;x++)garment.data.set([20,40,180,255],(y*50+x)*4);
 const points=[];for(const [i,x,y] of [[11,.25,.2],[12,.75,.2],[23,.3,.8],[24,.7,.8]])points[i]={x,y};
 const mask={width:w,height:h,labels:new Uint8Array(w*h)};
 for(let y=20;y<80;y++)for(let x=30;x<70;x++)mask.labels[y*w+x]=4;
 mask.labels[50*w+50]=2;
 return {person,garment,points,mask};
}
test('changes garment pixels while preserving all non-clothing pixels',()=>{
 const {person,garment,points,mask}=fixture(),r=warpTorso(person,garment,points,mask);
 assert.ok(r.coverage>.55);
 assert.notDeepEqual(r.data,person.data);
 for(let i=0;i<mask.labels.length;i++)if(mask.labels[i]!==4)assert.deepEqual(r.data.slice(i*4,i*4+4),person.data.slice(i*4,i*4+4));
});
test('rejects opaque garment',()=>{const f=fixture();f.garment.data.fill(255);assert.throws(()=>warpTorso(f.person,f.garment,f.points,f.mask),/transparent PNG/);});
test('rejects tilted pose',()=>{const f=fixture();f.points[11].y=.45;assert.throws(()=>warpTorso(f.person,f.garment,f.points,f.mask),/Unsupported pose/);});
test('rejects missing clothing segmentation',()=>{const f=fixture();f.mask.labels.fill(0);assert.throws(()=>warpTorso(f.person,f.garment,f.points,f.mask),/Insufficient/);});
