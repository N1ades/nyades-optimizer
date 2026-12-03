import {describe, dimensions, fs, rawFrames, remove, run, sampleInput, source} from './core.js';
import {settings} from './formats.js';
import {frameAt, scorePixels, timestampsForSamples} from './metric.js';
import {animationInfo, webpFrames} from './animation.js';
import {decodeStill, encodeStill, pixelsToCanvas} from './still-wasm.js';
import {audioCodec, sizing, transcode} from './encoding.js';

async function png(data,w,h) {
  if(typeof OffscreenCanvas==='undefined')return (await import('../raster-worker.js')).pngFromPixels(data,w,h);
  return pixelsToCanvas(data,w,h).convertToBlob({type:'image/png'});
}

function resizeCanvas(canvas,width,height) {
  if(canvas.width===width && canvas.height===height) return canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,width,height).data;
  const target=new OffscreenCanvas(width,height);
  const ctx=target.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(canvas,0,0,width,height);
  return ctx.getImageData(0,0,width,height).data;
}

function reference(input, indices, width, height) {
  const key=[width,height,...indices].join('/');
  if(!input.refs.has(key)) {
    if(input.refs.size>=3) input.refs.delete(input.refs.keys().next().value);
    input.refs.set(key,rawFrames(input,indices,width,height));
  }
  return input.refs.get(key);
}

async function verify(input, encoded, format, times, width, height) {
  const bytes=encoded.bytes;
  if(format.id==='heic') {
    const {desktopJob}=await import('../desktop/adapter.js');
    const file=new File([bytes],'picture.heic',{type:'image/heic'});
    const preview=await desktopJob({op:'preview',file});
    const bitmap=await (await import('../raster-worker.js')).openRaster(preview);
    try {
      return {frames:[bitmap.readAt(width,height)],metadata:{width:bitmap.width,height:bitmap.height,frames:1,duration:0,hasAudio:false}};
    } finally { bitmap.close(); }
  }
  if(format.id==='avif' || format.id==='jxl') {
    const raw=await decodeStill(format.id,bytes);
    const resized=typeof OffscreenCanvas==='undefined' ?
      await (await import('../raster-worker.js')).resizePixels(raw.data,raw.width,raw.height,width,height) :
      resizeCanvas(pixelsToCanvas(raw.data,raw.width,raw.height),width,height);
    return {frames:[resized],metadata:{width:raw.width,height:raw.height,frames:1,duration:0,hasAudio:false}};
  }
  const animation=format.kind==='animation' || format.mime==='image/webp' ? animationInfo(bytes) : null;
  if (animation?.parts?.length) {
    let duration=0;
    const starts=animation.durations.map(d=>{const t=duration; duration+=d; return t;});
    const indices=times.map(t=>frameAt(starts,t));
    if(typeof OffscreenCanvas==='undefined') {
      const frames=await (await import('../raster-worker.js')).webpFramePixels(bytes,indices,width,height);
      return {frames,metadata:{frames:starts.length,duration,width:animation.width,height:animation.height,plays:animation.plays,hasAudio:false}};
    }
    const needed=new Set(indices), images=new Map();
    let i=0;
    for await(const canvas of webpFrames(bytes,animation)) {
      if(needed.has(i)) images.set(i,resizeCanvas(canvas,width,height));
      i++;
      if(images.size===needed.size) break;
    }
    return {frames:indices.map(index=>images.get(index)),metadata:{frames:starts.length,duration,width:animation.width,height:animation.height,plays:animation.plays,hasAudio:false}};
  }
  const output=describe(encoded.path,animation);
  return {frames:rawFrames(output,times.map(t=>frameAt(output.times,t)),width,height),metadata:output.metadata,packets:output.packets};
}

function estimateAudio(input,format,values) {
  if(!input.metadata.hasAudio || format.kind!=='video') return 0;
  const codec=audioCodec(format.id);
  const key=codec+'/'+(values.audioBitrate || 0)+'/'+(values.audioQuality ?? '');
  if(!input.audioEstimates.has(key)) {
    const length=Math.min(input.metadata.duration,2);
    const args=['-ss',Math.max(0,(input.metadata.duration-length)/2),'-i',input.path,'-t',length,'-vn','-map','0:a:0','-c:a',codec];
    if(values.audioBitrate) args.push('-b:a',values.audioBitrate+'k');
    if(values.audioQuality!==undefined) args.push('-q:a',values.audioQuality);
    if(codec==='wmav2' || codec==='libmp3lame') args.push('-ac','2','-ar','44100');
    if(format.id==='dv') args.push('-ac','2','-ar','48000');
    try {
      run([...args,'-f','matroska','audio-estimate.mka']);
      // Include container overhead once. A tiny audio-only transcode gives the actual
      // achieved VBR rate for speech, silence and simple tones at this setting.
      input.audioEstimates.set(key,Math.max(0,fs.stat('audio-estimate.mka').size-512)*input.metadata.duration/length);
    } finally { remove('audio-estimate.mka'); }
  }
  return input.audioEstimates.get(key);
}

function estimateSize(input,work,format,values,profile,compared,size) {
  const frameCount=Math.max(1,Math.round(profile.fps ? input.metadata.duration*profile.fps : input.metadata.frames));
  const packets=compared.packets;
  if(format.kind!=='video' || !packets?.length) return Math.round(size*frameCount/work.metadata.frames);
  const mediaBytes=packets.reduce((n,p)=>n+p.size,0);
  const header=Math.max(0,size-mediaBytes);
  const keyPackets=packets.filter(p=>p.key);
  const inter=packets.filter((p,i)=>!p.key && i>0 && work.originalIndices[i]===work.originalIndices[i-1]+1);
  const nonKey=packets.filter(p=>!p.key);
  const mean=group=>group.reduce((n,p)=>n+p.size,0)/group.length;
  const keyCount=nonKey.length ? Math.max(1,Math.ceil(frameCount/(values.keyInterval || 120))) : frameCount;
  const predicted=keyCount*mean(keyPackets.length?keyPackets:packets)
    +(frameCount-keyCount)*mean(inter.length?inter:nonKey.length?nonKey:packets);
  return Math.round(header+predicted+estimateAudio(input,format,values));
}

async function encode(input, profile, options, report) {
  const {format, values}=settings(profile);
  const sampled=Number.isFinite(options.sampleFrames) && options.sampleFrames>0 && input.metadata.frames>options.sampleFrames && format.kind!=='still';
  const work=sampled ? await sampleInput(input,options.sampleFrames) : input;
  report(.14);
  let encoded;
  const encodeStart=performance.now();
  try {
    if (format.id==='avif' || format.id==='jxl') {
      const [w,h]=sizing(work.metadata,format,profile);
      const [raw]=rawFrames(work,[0],w,h);
      encoded={bytes:await encodeStill(format.id,raw,w,h,values)};
    } else if (format.id==='heic') {
      const {encodeHeic}=await import('./heic.js');
      encoded=await encodeHeic(work,format,values,profile);
    } else if (format.id==='h265') {
      const {encodeHevc}=await import('./hevc.js');
      encoded=await encodeHevc(work,format,values,profile,p=>report(.14+p*.61));
    } else {
      encoded=transcode(work,format,values,profile,p=>report(.14+p*.61));
    }
    report(.76);
    const encodeMs=performance.now()-encodeStart;
    const [width,height]=dimensions(input.metadata,512);
    const count=Math.max(1,Math.min(16,work.metadata.frames));
    const times=format.kind==='still' ? [0] : timestampsForSamples(work.metadata,count);
    const refs=reference(work,times.map(t=>frameAt(work.times,t)),width,height);
    const start=performance.now();
    const compared=await verify(work,encoded,format,times,width,height);
    const decodeMs=performance.now()-start;
    if(format.kind==='video' && work.metadata.hasAudio && !compared.metadata.hasAudio) {
      throw new Error('The output is missing the source audio track.');
    }
    if(format.kind!=='still' && work.metadata.animated) {
      const timingTolerance=Math.max(.055,1/(profile.fps || work.metadata.fps || 25));
      if(Math.abs(compared.metadata.duration-work.metadata.duration)>timingTolerance+.001) {
        throw new Error('The output duration differs from the source ('+compared.metadata.duration.toFixed(3)+' vs '+work.metadata.duration.toFixed(3)+' seconds).');
      }
    }
    const scores=refs.map((ref,i)=>scorePixels(ref,compared.frames[i],width,height));
    const score=scores.reduce((a,b)=>a+b,0)/scores.length;
    const mid=Math.floor(times.length/2);
    const blob=new Blob([encoded.bytes],{type:format.mime});
    const estimatedBytes=sampled ? estimateSize(input,work,format,values,profile,compared,blob.size) : blob.size;
    return {blob,score,estimatedBytes,sampled,sampleCount:times.length,encodedFrames:compared.metadata.frames,
      decodeMs,encodeMs,metadata:compared.metadata,duration:compared.metadata.duration,width:compared.metadata.width,height:compared.metadata.height,
      metric:'RGB SSIM on black and white mattes',metricWidth:width,metricHeight:height,
      reference:await png(refs[mid],width,height),preview:await png(compared.frames[mid],width,height)};
  } finally { if(encoded?.path) remove(encoded.path); }
}

export async function processJob(data) {
  const {request,method,file,fileId,profile,options}=data;
  const report=progress=>self.postMessage({request,progress});
  try {
    const input=await source(file,fileId);
    let result;
    if(method==='inspect') result={...input.metadata,times:input.metadata.animated ? input.times : [0]};
    else if(method==='preview') {
      const [width,height]=dimensions(input.metadata,options.maxEdge || 1200);
      const [raw]=rawFrames(input,[frameAt(input.times,options.time || 0)],width,height);
      result=await png(raw,width,height);
    } else result=await encode(input,profile,options,report);
    self.postMessage({request,result});
  } catch(error) {
    self.postMessage({request,error:error?.message || String(error)});
  }
};
