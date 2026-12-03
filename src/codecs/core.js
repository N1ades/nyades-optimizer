import createFFmpeg from '../../vendor/ffmpeg/ffmpeg-core.js';
import {animationInfo, webpFrames} from './animation.js';
import {decodeStill, pixelsToCanvas} from './still-wasm.js';
import {frameAt} from './metric.js';
import {readTheora} from './theora.js';

const ffmpeg = await createFFmpeg();
export const fs = ffmpeg.FS;
// This pinned core uses Emscripten's small default C stack. libvpx's VP9 search
// exceeds it on ordinary 512px clips. Reserve an explicitly sized call stack;
// restore its top between invocations, including FFmpeg's nonlocal CLI exit.
// Da and Ea are the stackSave / stackRestore exports in the pinned ESM loader.
const commandStackSize=8*1024*1024;
const commandStack=ffmpeg._malloc(commandStackSize);
if(!commandStack) throw new Error('Insufficient memory for the browser codecs.');
function invoke(method,args) {
  const saved=ffmpeg.asm.Da();
  ffmpeg.asm.Ea(Math.floor((commandStack+commandStackSize)/16)*16);
  try {return ffmpeg[method](...args);}
  finally {ffmpeg.asm.Ea(saved);}
}
let errors = [];
ffmpeg.setLogger(({message}) => {
  if (message !== 'Aborted()') {
    errors.push(message);
    if (errors.length > 12) errors.shift();
  }
});
fs.mkdir('/input');
export const remove = path => { if (fs.analyzePath(path).exists) fs.unlink(path); };
export function run(args, onProgress) {
  errors=[];
  ffmpeg.reset();
  ffmpeg.setProgress(({progress}) => onProgress?.(Math.max(0,Math.min(1,progress))));
  let rc;
  try { rc=invoke('exec',['-hide_banner','-v','error','-filter_threads','1','-filter_complex_threads','1',...args.map(String)]); }
  catch(error) { throw new Error('Failed to process '+args.at(-1)+': '+error.message); }
  if (rc !== 0) throw new Error(errors.join('\n') || 'The browser codec could not process this stream.');
}

function probe(path) {
  remove('probe.json');
  errors=[];
  ffmpeg.reset();
  try { invoke('ffprobe',['-v','error','-show_packets','-show_streams','-show_format','-show_entries',
    'stream=index,codec_type,codec_name,width,height,sample_aspect_ratio,pix_fmt,avg_frame_rate,r_frame_rate,nb_frames,duration,sample_rate,channels:stream_tags=alpha_mode:stream_side_data=rotation:stream_disposition=attached_pic:format=duration,format_name:packet=stream_index,pts_time,duration_time,size,flags',
    '-of','json','-o','probe.json',path]); }
  catch(error) { throw new Error('Failed to inspect '+path+': '+error.message); }
  let result;
  try { result=JSON.parse(fs.readFile('probe.json',{encoding:'utf8'})); }
  catch { throw new Error(errors.join('\n') || 'Could not read the media container.'); }
  finally { remove('probe.json'); }
  return result;
}

const fraction = value => {
  const [a,b]=String(value || '0/1').split(/[/:]/).map(Number);
  return b ? a/b : 0;
};
const cumulative = delays => {
  let total=0;
  return delays.map(delay=>{ const time=total; total+=delay; return time; });
};

export function describe(path, animation=null) {
  const info=probe(path);
  const stream=info.streams?.find(s=>s.codec_type==='video' && !s.disposition?.attached_pic);
  if (!stream?.width || !stream.height) throw new Error('This file has no readable image or video stream.');
  const packets=(info.packets || []).filter(p=>p.stream_index===stream.index && Number.isFinite(+p.pts_time))
    .sort((a,b)=>a.pts_time-b.pts_time);
  const start=+packets[0]?.pts_time || 0;
  let times=packets.map(p=>+p.pts_time-start);
  let lastDelay=+packets.at(-1)?.duration_time || (times.length>1 ? times.at(-1)-times.at(-2) : 0);
  if (animation?.durations?.length) {
    times=cumulative(animation.durations);
    lastDelay=animation.durations.at(-1);
  }
  const theora=stream.codec_name==='theora' ? readTheora(fs.readFile(path)) : null;
  if(theora?.fps && theora.frameMap.length) {
    times=theora.frameMap.map((_,i)=>i/theora.fps);
    lastDelay=1/theora.fps;
  }
  if (!times.length) times=[0];
  const frames=times.length;
  const container=info.format?.format_name || '';
  const isImage=!!animation || /(^|,)(image2|.*_pipe|apng|gif|ico)(,|$)/.test(container);
  const duration=frames===1 && isImage ? 0 : (times.at(-1)+lastDelay || +stream.duration || +info.format?.duration || 0);
  const avg=duration ? frames/duration : fraction(stream.avg_frame_rate) || fraction(stream.r_frame_rate) || 0;
  const rotation=Math.abs(Number(stream.side_data_list?.find(s=>s.rotation)?.rotation) || 0)%180;
  const squareWidth=Math.max(1,Math.round(stream.width*(fraction(stream.sample_aspect_ratio)||1)));
  const width=rotation===90 ? stream.height : squareWidth;
  const height=rotation===90 ? squareWidth : stream.height;
  const hasAudio=info.streams.some(s=>s.codec_type==='audio');
  const alphaMode=stream.tags?.alpha_mode==='1';
  const hasAlpha=animation?.alpha ?? (alphaMode || /^(yuva|rgba|argb|bgra|abgr|gbrap|ya\d|pal8)/.test(stream.pix_fmt));
  const plays=animation?.plays ?? (isImage ? 0 : 1);
  return {path,times,decodedIndices:theora?.frameMap,packets:packets.map(p=>({size:+p.size,key:p.flags?.includes('K')})),lastDelay:lastDelay || (avg ? 1/avg : .04),inputFlags:alphaMode && /^vp[89]$/.test(stream.codec_name) ? ['-c:v',stream.codec_name==='vp9'?'libvpx-vp9':'libvpx'] : [],
    metadata:{width,height,frames,duration,fps:frames>1 ? avg : 0,animated:frames>1,hasAudio,hasAlpha,
      plays,loop:plays,codec:stream.codec_name,container,kind:isImage ? (frames>1?'animation':'still'):'video'}};
}

export function selectFilter(indices) {
  return indices.length ? "select='"+indices.map(i=>'eq(n,'+i+')').join('+')+"'" : '';
}

export function rawFrames(input, indices, width, height, name='rgba.bin') {
  if(input.decodedIndices) indices=indices.map(index=>input.decodedIndices[index]);
  const unique=[...new Set(indices)].sort((a,b)=>a-b);
  const filter=[selectFilter(unique),'scale='+width+':'+height+':flags=lanczos','setsar=1','format=rgba'].filter(Boolean).join(',');
  remove(name);
  run([...input.inputFlags,'-i',input.path,'-map','0:v:0','-an','-sn','-vf',filter,
    '-vsync','0','-frames:v',unique.length,'-threads','1','-f','rawvideo',name]);
  const raw=fs.readFile(name);
  remove(name);
  const size=width*height*4;
  if (raw.length!==size*unique.length) throw new Error('The decoder returned an incomplete comparison frame.');
  const slices=new Map(unique.map((n,i)=>[n,raw.subarray(i*size,(i+1)*size)]));
  return indices.map(n=>slices.get(n));
}

export function dimensions(source,maxEdge) {
  const ratio=Math.min(1,maxEdge/Math.max(source.width,source.height));
  return [Math.max(1,Math.round(source.width*ratio)),Math.max(1,Math.round(source.height*ratio))];
}

async function concatApng(names, delays, target) {
  const {makeApng}=await import('../desktop/apng.js');
  const frames=names.map((name,i)=>({file:new Blob([fs.readFile(name)],{type:'image/png'}),duration:Math.max(.001,delays[i])}));
  const header=new DataView(await frames[0].file.slice(16,24).arrayBuffer());
  const result=await makeApng(frames,header.getUint32(0),header.getUint32(4),1);
  fs.writeFile(target,new Uint8Array(await result.arrayBuffer()));
}
async function normalizeFrames(frames, delays, target) {
  const names=[];
  try {
    for await(const canvas of frames) {
      const name='normalized-'+names.length+'.png';
      const png=canvas instanceof Blob ? canvas : await canvas.convertToBlob({type:'image/png'});
      fs.writeFile(name,new Uint8Array(await png.arrayBuffer()));
      names.push(name);
    }
    await concatApng(names,delays,target);
  } finally { for (const name of names) remove(name); }
}

let current;
export async function source(file,id) {
  if (current?.id===id) return current;
  if (fs.analyzePath('/input/source').exists) fs.unmount('/input');
  for(const name of fs.readdir('/')) if (/^(sample-|normalized-source\.)/.test(name)) remove(name);
  current=null;
  fs.mount(fs.filesystems.WORKERFS,{blobs:[{name:'source',data:file}]},'/input');
  const head=new Uint8Array(await file.slice(0,256).arrayBuffer());
  const magic=String.fromCharCode(...head);
  const animatedAvif=magic.includes('ftypavis') || magic.slice(8,60).includes('avis');
  const avif=magic.includes('ftypavif') || animatedAvif;
  const jxl=(head[0]===255 && head[1]===10) || magic.slice(4,8)==='JXL ';
  const animatedContainer=magic.startsWith('GIF8') || magic.slice(1,4)==='PNG' || (magic.startsWith('RIFF') && magic.slice(8,12)==='WEBP');
  let path='/input/source', animation=null, originalId='';
  if (animatedContainer) {
    const bytes=new Uint8Array(await file.arrayBuffer());
    animation=animationInfo(bytes);
    if (animation?.parts?.length) {
      path='normalized-source.png';
      const frames=typeof OffscreenCanvas==='undefined' ? await (await import('../raster-worker.js')).webpFramePngs(bytes) : webpFrames(bytes,animation);
      await normalizeFrames(frames,animation.durations,path);
    }
  } else if (animatedAvif) {
    if (typeof ImageDecoder==='undefined' || !(await ImageDecoder.isTypeSupported('image/avif'))) throw new Error('Animated AVIF decoding requires browser ImageDecoder support.');
    const decoder=new ImageDecoder({data:await file.arrayBuffer(),type:'image/avif',preferAnimation:true});
    try {
      await decoder.tracks.ready;
      await decoder.completed;
      const track=decoder.tracks.selectedTrack;
      const delays=[];
      async function* frames() {
        for(let i=0;i<track.frameCount;i++){
          const {image}=await decoder.decode({frameIndex:i});
          const canvas=new OffscreenCanvas(image.displayWidth,image.displayHeight);
          canvas.getContext('2d').drawImage(image,0,0);
          delays.push((image.duration || 40000)/1e6);
          image.close();
          yield canvas;
        }
      }
      path='normalized-source.png';
      await normalizeFrames(frames(),delays,path);
      animation={type:'avif',durations:delays,plays:Number.isFinite(track.repetitionCount)?track.repetitionCount+1:0};
    } finally { decoder.close(); }
  } else if (avif || jxl) {
    originalId=jxl?'jxl':'avif';
    const raw=await decodeStill(originalId,new Uint8Array(await file.arrayBuffer()));
    const png=typeof OffscreenCanvas==='undefined' ?
      await (await import('../raster-worker.js')).pngFromPixels(raw.data,raw.width,raw.height) :
      await pixelsToCanvas(raw.data,raw.width,raw.height).convertToBlob();
    path='normalized-source.png';
    fs.writeFile(path,new Uint8Array(await png.arrayBuffer()));
  }
  const input=describe(path,animation);
  if (originalId || animation?.type) {
    input.metadata.codec=originalId || animation.type;
    input.metadata.container=originalId || animation.type;
  }
  current={...input,id,refs:new Map(),samples:new Map(),audioEstimates:new Map()};
  return current;
}

export async function sampleInput(input, n) {
  const count=Math.max(1,Math.min(input.times.length,Math.floor(n)));
  if(count===input.times.length) return input;
  if(input.samples.has(count)) return input.samples.get(count);
  // Spread short adjacent runs across playback time. Adjacent frames retain some temporal prediction.
  const span=count>=3 ? 2 : 1;
  const groups=Math.ceil(count/span);
  const indices=[];
  for(let group=0;group<groups;group++) {
    const time=groups===1 ? input.metadata.duration/2 : input.times.at(-1)*group/(groups-1);
    const available=input.times.length-(count-indices.length);
    const start=Math.min(available,Math.max((indices.at(-1) ?? -1)+1,frameAt(input.times,time)));
    for(let i=0;i<span && indices.length<count;i++) indices.push(start+i);
  }
  const decoded=input.decodedIndices ? indices.map(i=>input.decodedIndices[i]) : indices;
  const unique=[...new Set(decoded)];
  const names=unique.map((_,i)=>'pick-'+String(i+1).padStart(6,'0')+'.png');
  const target='sample-'+count+'.png';
  try {
    run([...input.inputFlags,'-i',input.path,'-map','0:v:0','-an','-sn','-vf',selectFilter(unique)+',format=rgba','-vsync','0',
      '-frames:v',unique.length,'-threads','1','-compression_level','1','pick-%06d.png']);
    const delays=indices.map(i=>Math.max(.001,(input.times[i+1] ?? input.metadata.duration)-input.times[i]));
    await concatApng(decoded.map(i=>names[unique.indexOf(i)]),delays,target);
    const sample=describe(target,{durations:delays,plays:input.metadata.plays,alpha:input.metadata.hasAlpha});
    sample.originalIndices=indices;
    sample.metadata.kind=input.metadata.kind;
    sample.refs=new Map();
    input.samples.set(count,sample);
    if(input.samples.size>3) {
      const oldest=input.samples.keys().next().value;
      remove(input.samples.get(oldest).path); input.samples.delete(oldest);
    }
    return sample;
  } finally { for(const name of names) remove(name); }
}
