const cores=Math.max(1,Math.min(32,globalThis.navigator?.hardwareConcurrency||2));
const ramGiB=globalThis.navigator?.deviceMemory||4;
let limit=Math.max(1,Math.min(4,cores-1,Math.floor(ramGiB)));

export const workerLimit=()=>limit;
export function configureTrials(requested,metadata,fileBytes,formatCount) {
  const pixels=(metadata.width||1)*(metadata.height||1);
  // Each worker owns a compressed source, decode surfaces and a private WASM heap.
  const workingBytes=(metadata.animated?100:40)*1024**2+Math.min(fileBytes||0,1024**3)*2+pixels*(metadata.animated?28:20);
  const memorySlots=Math.max(1,Math.floor(ramGiB*1024**3*.25/workingBytes));
  const autoSlots=Math.min(metadata.animated?4:8,Math.max(1,cores-1),Math.max(3,formatCount*2));
  limit=Math.max(1,Math.min(cores,memorySlots,Math.floor(requested)||autoSlots));
  return limit;
}
