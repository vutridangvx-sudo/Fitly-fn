import { describe,it,expect,vi } from 'vitest';
import { createLocalEngine } from '../sidebar/offline/local_neural_engine.mjs';
function runtime(){
 const session={inputNames:['person','garment','mask'],outputNames:['result'],release:vi.fn(),run:vi.fn(async()=>({result:{dims:[1,3,2,2],data:new Float32Array(12),dispose:vi.fn()}}))};
 const ort={Tensor:class {constructor(type,data,dims){Object.assign(this,{type,data,dims})}},InferenceSession:{create:vi.fn(async(bytes,opts)=>{if(opts.executionProviders[0]==='webgpu')throw Error('unsupported');return session;})}};
 return {ort,session};
}
describe('local engine',()=>{
 it('rejects missing model',async()=>{await expect(createLocalEngine({ort:runtime().ort})).rejects.toThrow('model');});
 it('falls back to WASM and validates tensors',async()=>{
 const {ort,session}=runtime();const engine=await createLocalEngine({ort,modelBytes:new Uint8Array([1]),width:2,height:2});
 expect(engine.backend).toBe('wasm');
 await expect(engine.run({})).rejects.toThrow('person');
 expect(session.run).not.toHaveBeenCalled();
 const result=await engine.run({person:new Float32Array(12),garment:new Float32Array(12),mask:new Float32Array(4)});
 expect(result.length).toBe(12);await engine.close();expect(session.release).toHaveBeenCalledOnce();
 });
 it('rejects incompatible model',async()=>{const {ort,session}=runtime();session.inputNames=['image'];await expect(createLocalEngine({ort,modelBytes:new Uint8Array([1])})).rejects.toThrow('contract');});
});
