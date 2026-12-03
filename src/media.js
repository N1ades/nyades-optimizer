import * as core from './codecs/index.js';
import {timestampsForSamples,frameAt} from './codecs/metric.js';
import {desktopFormats,desktopReaders,fileExtension} from './desktop/formats.js';
import {desktopJob} from './desktop/adapter.js';
import {makeApng} from './desktop/apng.js';
import {inspectBrowserStill,stillPreview} from './browser-still.js';

import {advancedStills} from './stills/formats.js';
import {createWorkerRunner} from './worker-runner.js';

const advancedRun=createWorkerRunner(new URL('./stills/worker.js',import.meta.url),Math.max(1,Math.min(4,(navigator.hardwareConcurrency||2)-1)));
const previews=new WeakMap(),normalized=new WeakMap();
const coreInputs=new Set(['jpg','jpeg','png','apng','webp','gif','bmp','tif','tiff','avif','jxl']);
const desktopIds=new Map(desktopFormats.map(f=>[f.id,f]));
const vector=()=>import('./vector.js');
const native=()=>import('./native/video.js');
const baseList=[...advancedStills,...core.formats,...desktopFormats];
const vectorFile=file=>['svg','svgz'].includes(fileExtension(file))||file.type==='image/svg+xml';
const pngFile=blob=>new File([blob],'frame.png',{type:'image/png'});

export async function inspect(file,opts={}){
  opts.signal?.throwIfAborted();
  const ext=fileExtension(file);
  if(vectorFile(file))return {...await (await vector()).inspectVector(file,opts),backend:'vector',vector:true};
  const still=await inspectBrowserStill(file,opts.signal);if(still)return still;
  // Recover animated modern image sequences even when a still-only AVIF/JXL decoder is installed.
  if(['avif','avifs','jxl'].includes(ext)){
    try{
      const meta=await desktopJob({op:'inspect',file},opts);
      if(meta.animated)return {...meta,kind:'animation'};
    }catch{opts.signal?.throwIfAborted();}
  }
  if(desktopReaders.has(ext)&&!coreInputs.has(ext)){
    const meta=await desktopJob({op:'inspect',file},opts);
    return {...meta,kind:meta.animated?'animation':'still'};
  }
  try{return {...await core.inspect(file,opts),backend:'core'};}
  catch(e){
    opts.signal?.throwIfAborted();
    if(!desktopReaders.has(ext))throw e;
    const meta=await desktopJob({op:'inspect',file},opts);
    return {...meta,kind:meta.animated?'animation':'still'};
  }
}

export async function previewSource(file,metadata,{time=0,signal,maxEdge}={}){
  signal?.throwIfAborted();
  const size=maxEdge??Math.max(metadata.width,metadata.height);
  const key=size+'/'+time;
  let cache=previews.get(file);if(!cache){cache=new Map();previews.set(file,cache);}
  if(cache.has(key))return cache.get(key);
  let result;
  if(metadata.backend==='vector')result=await (await vector()).previewVector(file,metadata,{signal,time,maxEdge:size});
  else if(metadata.backend==='magick')result=await desktopJob({op:'preview',file,time,maxEdge:size},{signal});
  else if(metadata.backend==='browser')result=await stillPreview(file,size);
  else result=await core.previewSource(file,metadata,{time,signal,maxEdge:size});
  signal?.throwIfAborted();
  cache.set(key,result);
  let bytes=0;for(const b of cache.values())bytes+=b.size;
  while(cache.size>1 && (cache.size>48||bytes>32*1024*1024)){const [k,v]=cache.entries().next().value;cache.delete(k);bytes-=v.size;}
  return result;
}

export async function inventory(){
  return [...baseList,...(await vector()).vectorFormats];
}
export async function formatsFor(file,metadata){
  const library=await inventory();
  if(metadata.vector&&metadata.animated)return library.filter(f=>f.id==='svg'||f.id==='svgz');
  const kinds=metadata.animated?['animation','video']:['still'];
  const list=library.filter(f=>kinds.includes(f.kind) && (metadata.vector||!['svg','svgz'].includes(f.id)));
  if(metadata.kind==='video')list.push(...await (await native()).availableNativeFormats(metadata,file));
  return list;
}
function timeline(meta,profile,sampleFrames){
  const fixed=Number(profile.fps)||0;
  const count=fixed?Math.max(1,Math.round(meta.duration*fixed)):Math.max(1,meta.frames);
  const times=!fixed&&meta.times?.length===count?meta.times:Array.from({length:count},(_,i)=>i*meta.duration/count);
  const take=sampleFrames&&sampleFrames<count?Array.from(new Set(timestampsForSamples({...meta,frames:count},sampleFrames).map(t=>frameAt(times,t)))):times.map((_,i)=>i);
  return {take,count,times};
}
async function collectFrames(file,meta,profile,sampleFrames,options){
  const {take,count,times}=timeline(meta,profile,sampleFrames);
  const frames=[];
  for(const [n,i] of take.entries()){
    options.signal?.throwIfAborted();
    const duration=(times[i+1]??meta.duration)-times[i];
    frames.push({file:await previewSource(file,meta,{time:times[i]+.000001,signal:options.signal}),duration:Math.max(.001,duration)});
    options.onProgress?.(.3*(n+1)/take.length);
  }
  return {frames,count};
}
async function normalizedFile(file,meta,opts){
  if(meta.backend==='core'||meta.backend==='browser')return file;
  if(normalized.has(file))return normalized.get(file);
  let source;
  if(meta.animated){
    const {frames}=await collectFrames(file,meta,{},null,opts);
    source=await makeApng(frames,meta.width,meta.height,meta.loop,opts.signal);
  } else source=pngFile(await previewSource(file,meta,{signal:opts.signal}));
  opts.signal?.throwIfAborted();
  normalized.set(file,source);
  return source;
}
export async function encode(file,profile,opts={}){
  const meta=opts.metadata??await inspect(file,opts);
  opts.signal?.throwIfAborted();
  if(profile.format==='svg'||profile.format==='svgz')return (await vector()).encodeVector(file,profile,{...opts,metadata:meta});
  if(profile.format.startsWith('native-'))return (await native()).encodeNative(file,profile,{...opts,metadata:meta,previewSource});
  if(advancedStills.some(f=>f.id===profile.format)){
    const input=meta.backend==='browser'?file:await previewSource(file,meta,{signal:opts.signal});
    return advancedRun({file:input,profile},opts);
  }
  const format=desktopIds.get(profile.format);
  if(format?.kind==='animation'){
    const {frames,count}=await collectFrames(file,meta,profile,opts.sampleFrames,opts);
    const result=await desktopJob({op:'sequence',frames,profile,iterations:meta.loop??meta.plays??0},opts);
    const sampled=frames.length<count;
    return {...result,sampled,estimatedBytes:sampled?Math.round(result.blob.size*count/frames.length):result.blob.size};
  }
  if(format){
    const source=meta.backend==='magick'?file:await normalizedFile(file,meta,opts);
    // General video containers and vectors are rasterized explicitly before a still export.
    const decoded=(!desktopReaders.has(fileExtension(source))||meta.kind==='video')?pngFile(await previewSource(file,meta,{signal:opts.signal})):source;
    const result=await desktopJob({op:'encode',file:decoded,profile},opts);
    return {...result,sampled:false,estimatedBytes:result.blob.size};
  }
  const source=await normalizedFile(file,meta,opts);
  return core.encode(source,profile,{...opts,metadata:meta});
}
