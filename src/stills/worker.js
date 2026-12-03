import {advancedStills} from './formats.js';
import {scorePixels} from '../codecs/metric.js';
const loaded=new Map();
async function load(id){
  if(!loaded.has(id))loaded.set(id,(async()=>{
    if(id==='oxipng'){
      const oxi=await import('../../vendor/oxipng/squoosh_oxipng.js');
      await oxi.default(new URL('../../vendor/oxipng/squoosh_oxipng_bg.wasm',import.meta.url));
      return oxi;
    }
    const jpeg=id==='mozjpeg',dir=jpeg?'jpeg':'webp';
    let name=jpeg?'mozjpeg_enc':'webp_enc_simd';
    async function init(){
      const module=await import('../../vendor/'+dir+'/'+name+'.js');
      return module.default({locateFile:()=>new URL('../../vendor/'+dir+'/'+name+'.wasm',import.meta.url).href});
    }
    let engine;
    try{engine=await init();}catch(e){if(jpeg)throw e;name='webp_enc';engine=await init();}
    const {defaultOptions}=await import('../../vendor/'+dir+'/meta.js');
    return {engine,defaultOptions};
  })().catch(e=>{loaded.delete(id);throw e;}));
  return loaded.get(id);
}
function surface(width,height){
  const c=new OffscreenCanvas(width,height);
  const ctx=c.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingQuality='high';return ctx;
}
function sample(bitmap,ctx){
  const {width,height}=ctx.canvas;ctx.clearRect(0,0,width,height);ctx.drawImage(bitmap,0,0,width,height);
  return ctx.getImageData(0,0,width,height).data;
}
async function run({file,profile}){
  const fmt=advancedStills.find(f=>f.id===profile.format);const backend=await load(fmt.id);
  const src=await createImageBitmap(file);let decoded;
  try{
    const factor=(profile.scale??100)/100,width=Math.max(1,Math.round(src.width*factor)),height=Math.max(1,Math.round(src.height*factor));
    const ctx=surface(width,height);ctx.drawImage(src,0,0,width,height);
    const data=ctx.getImageData(0,0,width,height).data;
    const values=Object.fromEntries(fmt.controls.map(c=>[c.key,profile[c.key]??c.value]));
    const flag=k=>values[k]==='on';
    let output;
    if(fmt.id==='oxipng'){
      output=backend.optimise_raw(data,width,height,values.effort,flag('interlace'),flag('optimiseAlpha'));
    }else{
      const opts={...backend.defaultOptions};
      for(const [key,val] of Object.entries(values)){
        if(!(key in opts))continue;
        opts[key]=val==='on'||val==='off'?Number(val==='on'):val;
      }
      if(fmt.id==='mozjpeg'){
        opts.auto_subsample=values.chroma==='auto';
        opts.chroma_subsample=values.chroma==='4:4:4'?1:2;
      }
      output=backend.engine.encode(data,width,height,opts);
    }
    if(!output?.byteLength)throw Error('No image was encoded.');
    const blob=new Blob([output],{type:fmt.mime});self.postMessage({progress:.8});
    const start=performance.now();decoded=await createImageBitmap(blob);
    const decodeMs=performance.now()-start;
    const ratio=Math.min(1,512/Math.max(src.width,src.height));
    const metric=surface(Math.max(1,Math.round(src.width*ratio)),Math.max(1,Math.round(src.height*ratio)));
    const score=scorePixels(sample(src,metric),sample(decoded,metric),metric.canvas.width,metric.canvas.height);
    return {blob,score,estimatedBytes:blob.size,metric:'RGB SSIM on black and white mattes',metricWidth:metric.canvas.width,metricHeight:metric.canvas.height,
      width,height,sampled:false,sampleCount:1,encodedFrames:1,duration:0,decodeMs};
  }finally{src.close();decoded?.close();}
}
self.onmessage=async({data})=>{try{self.postMessage({result:await run(data)});}catch(e){self.postMessage({error:e.message||String(e)});}};
