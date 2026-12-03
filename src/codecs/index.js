import {createWorkerRunner} from '../worker-runner.js';
import {workerLimit} from '../parallelism.js';
export {formats} from './formats.js';
export {scorePixels, timestampsForSamples} from './metric.js';

const run=createWorkerRunner(new URL('./bootstrap.js',import.meta.url),workerLimit);
const files=new WeakMap();
let nextFile=0;
function request(method,file,profile,{signal,onProgress,...options}={}) {
  if(!(file instanceof Blob)) return Promise.reject(new TypeError('Expected a local media file.'));
  if(!files.has(file)) files.set(file,++nextFile);
  delete options.metadata;
  return run({method,file,fileId:files.get(file),profile,options},{signal,onProgress});
}
export const inspect=(file,options)=>request('inspect',file,null,options);
export const encode=(file,profile,options)=>request('encode',file,profile,options);
export function previewSource(file,metadata,{signal,time=0,maxEdge=1200}={}) {
  return request('preview',file,null,{signal,time,maxEdge});
}
