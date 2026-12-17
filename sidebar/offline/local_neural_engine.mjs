// Local-only inference adapter. Requires a bundled, compatible ONNX model and runtime.
export async function createLocalEngine({ort, modelBytes, width=192, height=256, providers=['webgpu','wasm']}) {
  if (!ort?.InferenceSession || !ort?.Tensor) throw new Error('Local ONNX runtime is not installed');
  if (!(modelBytes instanceof Uint8Array) || !modelBytes.length) throw new Error('Local model is not installed');
  if (![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=1024)) throw new Error('Invalid model dimensions');
  let session, backend;
  for (const provider of providers) {
    try { session=await ort.InferenceSession.create(modelBytes,{executionProviders:[provider]}); backend=provider; break; } catch {}
  }
  if (!session) throw new Error('No compatible local inference backend');
  const inputs=['person','garment','mask'];
  if (session.inputNames.length!==3 || !inputs.every(n=>session.inputNames.includes(n)) || !session.outputNames.includes('result')) {
    await session.release(); throw new Error('Incompatible local model contract');
  }
  const n=width*height;
  let busy=false, closed=false;
  return {backend, async run({person,garment,mask}) {
    if(closed||busy) throw new Error('Engine unavailable or busy');
    for(const [name,data,size] of [['person',person,3*n],['garment',garment,3*n],['mask',mask,n]]) {
      if (!(data instanceof Float32Array)||data.length!==size||!data.every(v=>Number.isFinite(v)&&v>=0&&v<=1)) throw new Error('Invalid '+name+' tensor');
    }
    busy=true;
    let outputs;
    try {
      outputs=await session.run({person:new ort.Tensor('float32',person,[1,3,height,width]),garment:new ort.Tensor('float32',garment,[1,3,height,width]),mask:new ort.Tensor('float32',mask,[1,1,height,width])});
      const out=outputs.result;
      if(!out||out.dims.join(',')!==[1,3,height,width].join(',')||!(out.data instanceof Float32Array)||!out.data.every(Number.isFinite)) throw new Error('Invalid inference output');
      return new Float32Array(out.data);
    } finally { busy=false; if(outputs) for(const tensor of Object.values(outputs)) tensor.dispose?.(); }
  }, async close(){if(busy)throw new Error('Inference in progress'); if(!closed){closed=true;await session.release();}}};
}
