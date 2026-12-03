import {initializeImageMagick, ImageMagick, MagickReadSettings, MagickImage, MagickImageCollection, CompressionMethod, QuantizeSettings, DitherMethod} from '../../vendor/magick/index.js';
import {desktopFormats,desktopReaders,fileExtension} from './formats.js';
import {scorePixels,frameAt} from '../codecs/metric.js';

const ready = initializeImageMagick(new URL('../../vendor/magick/magick.wasm',import.meta.url));
const png = image => image.write('PNG32', data => new Blob([data],{type:'image/png'}));
const readImage = (bytes,format,fn) => format ? ImageMagick.read(bytes,new MagickReadSettings({format}),fn) : ImageMagick.read(bytes,fn);
function previewPng(image,maxEdge) {
  const edge=Math.max(image.width,image.height);
  if(Number.isFinite(maxEdge) && maxEdge>0 && maxEdge<edge) {
    const bound=Math.max(1,Math.floor(maxEdge));
    image.resize(bound,bound);
  }
  return png(image);
}
function pixels(image,width,height) {
  return image.clone(copy => {
    if (copy.width!==width || copy.height!==height) copy.resize(width,height);
    return copy.getPixels(p => p.toByteArray(0,0,width,height,'RGBA').slice());
  });
}
function apply(image,profile,format) {
  image.autoOrient();
  const scale = Number(profile.scale ?? 100) / 100;
  const max = ['ico','cur'].includes(format.id) ? 256 : Infinity;
  const factor = Math.min(scale,max/Math.max(image.width,image.height));
  if (factor !== 1) image.resize(Math.max(1,Math.round(image.width*factor)),Math.max(1,Math.round(image.height*factor)));
  for (const control of format.controls) {
    const value = profile[control.key] ?? control.value;
    if (control.key==='quality') image.quality = Number(value);
    if (control.key==='packing') {
      image.setCompression(value==='raw'?CompressionMethod.NoCompression:CompressionMethod[value]);
      if (format.id==='dds') image.settings.setDefine('dds:compression',value==='raw'?'none':value.toLowerCase());
    }
    if (control.key==='mipmaps') image.settings.setDefine('dds:mipmaps',String(value));
    if (control.key==='colors' && Number(value)>0) {
      const q = new QuantizeSettings();
      q.colors = Math.max(2,Number(value));
      q.ditherMethod = DitherMethod[profile.dither==='none'?'No':profile.dither||'FloydSteinberg'];
      image.quantize(q);
    }
  }
}
function timing(frames) {
  let duration=0;
  const times = frames.map(image => {
    const t=duration;
    duration += image.animationDelay/Math.max(1,image.animationTicksPerSecond);
    return t;
  });
  return {times:Array.from(times),duration};
}
function verifyFrame(original,decoded) {
  const scale=Math.min(1,512/Math.max(original.width,original.height));
  const width=Math.max(1,Math.round(original.width*scale)),height=Math.max(1,Math.round(original.height*scale));
  return scorePixels(pixels(original,width,height),pixels(decoded,width,height),width,height);
}
async function encodeStill(file,format,profile,hint) {
  const bytes=new Uint8Array(await file.arrayBuffer());
  return readImage(bytes,hint,original => {
    original.autoOrient();
    const reference=png(original);
    const encoded=original.clone(image => {
      apply(image,profile,format);
      return image.write(format.coder,data=>data.slice());
    });
    const blob=new Blob([encoded],{type:format.mime});
    const start=performance.now();
    return readImage(encoded,format.coder,decoded => {
      const decodeMs=performance.now()-start;
      return {blob,preview:png(decoded),reference,score:verifyFrame(original,decoded),decodeMs,sampleCount:1,
        width:decoded.width,height:decoded.height,frames:1,metric:'RGB SSIM · black/white mattes'};
    });
  });
}
async function encodeFrames(frames,format,profile,iterations) {
  const originals=MagickImageCollection.create(),output=MagickImageCollection.create();
  try {
    for (const {file,duration} of frames) {
      const bytes=new Uint8Array(await file.arrayBuffer());
      originals.push(MagickImage.create(bytes));
      const image=MagickImage.create(bytes);
      output.push(image);
      apply(image,profile,format);
      image.animationTicksPerSecond=1000;
      image.animationDelay=Math.max(1,Math.round(duration*1000));
      image.animationIterations=iterations??0;
    }
    const encoded=output.write(format.coder,data=>data.slice());
    const blob=new Blob([encoded],{type:format.mime});
    const start=performance.now();
    return ImageMagick.readCollection(encoded,format.coder,decoded=>{
      const decodeMs=performance.now()-start;
      if(decoded.length!==frames.length) throw Error(format.label+' produced '+decoded.length+' of '+frames.length+' frames.');
      decoded.coalesce();
      const durations=timing(decoded);
      const expected=frames.reduce((n,f)=>n+f.duration,0);
      if(Math.abs(durations.duration-expected)>Math.max(.026,.012*frames.length))throw Error(format.label+' changed the requested playback timing.');
      let sum=0;
      for(let i=0;i<frames.length;i++) sum+=verifyFrame(originals[i],decoded[i])*frames[i].duration;
      return {blob,preview:png(decoded[0]),reference:png(originals[0]),score:sum/expected,decodeMs,frames:frames.length,sampleCount:frames.length,duration:durations.duration};
    });
  } finally {output.dispose();originals.dispose();}
}
async function handle(job) {
  await ready;
  if(job.op==='sequence')return encodeFrames(job.frames,desktopFormats.find(f=>f.id===job.profile.format),job.profile,job.iterations);
  const hint=desktopReaders.get(fileExtension(job.file));
  if(job.op==='encode')return encodeStill(job.file,desktopFormats.find(f=>f.id===job.profile.format),job.profile,hint);
  const bytes=new Uint8Array(await job.file.arrayBuffer());
  const motion=['MNG','JXL','AVIF','ASE','GIF','WEBP','APNG'].includes(hint);
  const describe=(first,count=1,sequence={times:[0],duration:0})=>{
    first.autoOrient();
    return {width:first.width,height:first.height,frames:count,animated:count>1,hasAudio:false,hasAlpha:first.hasAlpha,
      ...sequence, fps:sequence.duration>0 ? count/sequence.duration:0, loop:first.animationIterations, format:first.format, backend:'magick'};
  };
  if(motion) {
    return ImageMagick.readCollection(bytes,hint,images=>{
      if(!images.length)throw Error('No decodable images.');
      const playback=timing(images);
      if(images.length>1 && playback.duration===0){playback.duration=images.length*.1;playback.times=Array.from(images,(_,i)=>i*.1);}
      if(job.op==='inspect')return describe(images[0],images.length,playback);
      images.coalesce();
      return previewPng(images[frameAt(playback.times,job.time||0)],job.maxEdge);
    });
  }
  return readImage(bytes,hint,image=>{
    if(job.op==='inspect')return describe(image);
    image.autoOrient();return previewPng(image,job.maxEdge);
  });
}
self.onmessage=async({data})=>{
  try{self.postMessage({result:await handle(data)});}
  catch(error){self.postMessage({error:error.message||String(error)});}
};
