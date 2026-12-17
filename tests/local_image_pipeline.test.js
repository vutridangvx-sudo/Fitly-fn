import {describe,it,expect} from 'vitest';
import {rgbaToCHW,maskFromRGBA,composite} from '../sidebar/offline/local_image_pipeline.mjs';
describe('local image pipeline',()=>{
 it('converts pixel channels to planar normalized tensors',()=>{
 const data=rgbaToCHW(new Uint8Array([255,0,0,255,0,255,0,255]),2,1);
 expect(Array.from(data)).toEqual([1,0,0,1,0,0]);
 });
 it('respects mask opacity',()=>{
 expect(Array.from(maskFromRGBA(new Uint8Array([255,255,255,0,255,255,255,255]),2,1))).toEqual([0,1]);
 });
 it('preserves unmasked original pixels exactly',()=>{
 const original=new Uint8Array([14,27,90,255,10,20,30,255]);
 const prediction=new Float32Array([1,1,0,0,0,0]);
 expect(Array.from(composite(original,prediction,new Float32Array([0,1]),2,1))).toEqual([14,27,90,255,255,0,0,255]);
 });
 it('rejects invalid dimensions and invalid mask',()=>{
 expect(()=>rgbaToCHW(new Uint8Array(2),2,1)).toThrow();
 expect(()=>composite(new Uint8Array(4),new Float32Array(3),new Float32Array([NaN]),1,1)).toThrow();
 });
});
