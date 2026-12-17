import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareGarment} from '../sidebar/offline/local_garment_cutout.mjs';
function fixture(){const width=40,height=40,data=new Uint8ClampedArray(width*height*4).fill(255);
for(let y=8;y<32;y++)for(let x=10;x<30;x++)data.set([30,50,180,255],(y*width+x)*4);
return {width,height,data};}
test('isolates product without modifying input',()=>{const f=fixture(),r=prepareGarment(f);assert.equal(r.data[3],0);assert.deepEqual(r.data.slice((20*40+20)*4,(20*40+20)*4+4),new Uint8ClampedArray([30,50,180,255]));assert.equal(f.data[3],255);});
test('rejects empty image',()=>{const f=fixture();f.data.fill(255);assert.throws(()=>prepareGarment(f),/Cannot isolate/);});
test('rejects complex border',()=>{const f=fixture();for(let x=0;x<40;x++)f.data[x*4]=0;assert.throws(()=>prepareGarment(f),/Complex background/);});
test('preserves existing transparent input',()=>{const f=fixture();for(let i=0;i<400;i++)f.data[i*4+3]=0;assert.deepEqual(prepareGarment(f).data,f.data);});
