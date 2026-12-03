import createKvazaar from '../../vendor/kvazaar/kvazaar.js';
import {BufferTarget, EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output} from '../../vendor/mediabunny/mediabunny.min.mjs';
import {fs, remove, run} from './core.js';
import {sizing} from './encoding.js';

let runtime;
export async function encodeHevcPicture(yuv,width,height,quality,preset) {
  const codec=await (runtime ||=createKvazaar());
  const ptr=codec._malloc(yuv.length);
  if(!ptr) throw new Error('Insufficient memory for the HEIC picture.');
  try {
    const qp=Math.round((100-quality)*51/99);
    if(!codec._begin_encoder(width,height,qp,preset,1,1000)) throw new Error('Could not initialize the HEIC encoder.');
    codec.HEAPU8.set(yuv,ptr);
    const first=codec._encode_frame(ptr);
    const len=first===0 ? codec._encode_frame(0) : first;
    if(len<=0) throw new Error('The HEIC encoder returned no picture.');
    const start=codec._output_data();
    return codec.HEAPU8.slice(start,start+len);
  } finally {codec._end_encoder();codec._free(ptr);}
}
const device=fs.makedev(89,0);
let writeFrames=null;
fs.registerDevice(device,{
  open(stream){stream.seekable=false;},
  write(stream,buffer,offset,length){writeFrames(buffer.subarray(offset,offset+length));return length;}
});
fs.mkdev('/dev/hevcframes',0o666,device);

export async function encodeHevc(input,format,controls,profile,onProgress) {
  const codec=await (runtime ||=createKvazaar());
  const meta=input.metadata;
  const [width,height]=sizing(meta,format,profile);
  const fps=Number(profile.fps)>0?Math.min(240,Number(profile.fps)):0;
  const rate=fps || meta.fps || 1;
  const preset=['ultrafast','superfast','veryfast','faster','fast','medium','slow'].indexOf(controls.preset);
  const qp=Math.round((100-controls.quality)*51/99);
  const frameSize=width*height*3/2;
  const pointer=codec._malloc(frameSize);
  if(!pointer) throw new Error('Insufficient memory for an HEVC frame.');
  const units=[];
  let cursor=0;
  const emit=pointer=>{
    const len=codec._encode_frame(pointer);
    if(len<0) throw new Error('HEVC frame encoding failed.');
    if(len) {
      const start=codec._output_data();
      units.push(codec.HEAPU8.slice(start,start+len));
    }
    return len;
  };
  try {
    if(!codec._begin_encoder(width,height,qp,preset,controls.keyInterval,Math.round(rate*1000))) throw new Error('Could not initialize the HEVC encoder.');
    writeFrames=bytes=>{
      let p=0;
      while(p<bytes.length) {
        const size=Math.min(frameSize-cursor,bytes.length-p);
        codec.HEAPU8.set(bytes.subarray(p,p+size),pointer+cursor);
        p+=size; cursor+=size;
        if(cursor===frameSize) {emit(pointer);cursor=0;}
      }
    };
    const filters=[];
    if(fps && meta.animated) filters.push('fps='+fps+':round=up');
    filters.push('scale='+width+':'+height+':flags=lanczos','format=yuv420p');
    run([...input.inputFlags,'-i',input.path,'-map','0:v:0','-an','-vf',filters.join(','),'-vsync','0','-threads','1','-f','rawvideo','/dev/hevcframes'],onProgress);
    if(cursor) throw new Error('Incomplete source frame for HEVC.');
    while(emit(0)) { /* Drain any buffered pictures. */ }
  } finally {writeFrames=null;codec._end_encoder();codec._free(pointer);}
  if(!units.length) throw new Error('The HEVC encoder returned no frames.');
  const out=new Output({format:new Mp4OutputFormat(),target:new BufferTarget()});
  const track=new EncodedVideoPacketSource('hevc');
  out.addVideoTrack(track);
  await out.start();
  for(let i=0;i<units.length;i++) {
    const timestamp=fps ? i/fps : input.times[i] ?? i/rate;
    const end=fps ? (i+1)/fps : input.times[i+1] ?? (meta.duration || timestamp+1/rate);
    const packet=new EncodedPacket(units[i],i%controls.keyInterval===0?'key':'delta',timestamp,Math.max(.000001,end-timestamp));
    await track.add(packet,i===0 ? {decoderConfig:{codec:'hev1.1.6.L120.B0',codedWidth:width,codedHeight:height}} : undefined);
  }
  await out.finalize();
  const path='result.mp4';
  if(meta.hasAudio) {
    fs.writeFile('hevc-track.mp4',new Uint8Array(out.target.buffer));
    try { run(['-i','hevc-track.mp4','-i',input.path,'-map','0:v:0','-map','1:a:0','-c:v','copy','-tag:v','hvc1','-c:a','aac','-b:a',controls.audioBitrate+'k',path]); }
    finally { remove('hevc-track.mp4'); }
  } else fs.writeFile(path,new Uint8Array(out.target.buffer));
  return {bytes:fs.readFile(path),path};
}
