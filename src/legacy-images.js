import {makeApng} from './desktop/apng.js';

async function frameFile(data,width,height) {
  let png;
  if(typeof OffscreenCanvas!=='undefined'){
    const canvas=new OffscreenCanvas(width,height);
    const rgba=new Uint8ClampedArray(data.buffer,data.byteOffset,data.byteLength);
    canvas.getContext('2d').putImageData(new ImageData(rgba,width,height),0,0);
    png=await canvas.convertToBlob();
  }else{
    const {pngFromPixels}=await import('./raster-worker.js');
    png=await pngFromPixels(data,width,height);
  }
  return new File([png],'frame.png',{type:'image/png'});
}

let jpegXR,bpg;
async function openJxr(file) {
  jpegXR??=import('../vendor/jxr/codec/dec/jxr_dec.js').then(m=>m.default());
  const decoder=await jpegXR,image=decoder.decode(await file.arrayBuffer());
  if(!image)throw Error('The JPEG XR image could not be decoded.');
  return frameFile(image.data,image.width,image.height);
}
async function openBpg(file) {
  bpg??=import('../vendor/bpg/libbpg.mjs').then(m=>m.default());
  const decoder=await bpg,source=new Uint8Array(await file.arrayBuffer());
  const input=decoder._malloc(source.length),info=decoder._malloc(48);
  let handle=0,pixels=0;
  try{
    decoder.HEAPU8.set(source,input);
    handle=decoder._bpgw_decode(input,source.length,info);
    if(!handle)throw Error('The BPG image could not be decoded.');
    const [width,height]=decoder.HEAP32.subarray(info/4,info/4+2);
    const animated=decoder.HEAP32[info/4+9],loops=decoder.HEAP32[info/4+10];
    pixels=decoder._malloc(width*height*4);
    if(!pixels)throw Error('The decoded BPG frame exceeds available browser memory.');
    const frames=[];
    while(!decoder._bpgw_frame(handle,pixels,info)){
      const duration=decoder.HEAP32[info/4]/Math.max(1,decoder.HEAP32[info/4+1]);
      const rgba=decoder.HEAPU8.slice(pixels,pixels+width*height*4);
      const frame=await frameFile(rgba,width,height);
      if(!animated)return frame;
      frames.push({file:frame,duration:Math.max(.001,duration)});
    }
    if(!frames.length)throw Error('No BPG frame could be decoded.');
    return makeApng(frames,width,height,loops);
  }finally{
    if(handle)decoder._bpgw_close(handle);
    if(pixels)decoder._free(pixels);
    decoder._free(info);decoder._free(input);
  }
}
self.onmessage=async({data})=>{
  try{const file=await (data.ext==='bpg'?openBpg:openJxr)(data.file);self.postMessage({result:{file}});}
  catch(error){self.postMessage({error:error.message});}
};
