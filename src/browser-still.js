import {fileExtension} from './desktop/formats.js';
import {createSurface,pngBlob} from './dom-canvas.js';

export async function inspectBrowserStill(file,signal) {
  const ext=fileExtension(file);
  const type=({png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',webp:'image/webp',bmp:'image/bmp'})[ext];
  if(!type || !globalThis.createImageBitmap)return null;
  let hasAlpha=type==='image/jpeg'?false:undefined;
  if(type==='image/webp'||type==='image/png'){
    const head=new DataView(await file.slice(0,32).arrayBuffer());
    if(type==='image/webp'){
      if(head.byteLength<21||head.getUint32(0)!==0x52494646)return null;
      if(head.getUint32(12)===0x56503858){
        if(head.getUint8(20)&2)return null;
        hasAlpha=!!(head.getUint8(20)&16);
      }else if(head.getUint32(12)===0x5650384c && head.byteLength>=25){
        hasAlpha=Boolean(head.getUint8(24)&16);
      }else if(head.getUint32(12)===0x56503820)hasAlpha=false;
    }else{
      if(head.byteLength<26||head.getUint32(0)!==0x89504e47)return null;
      hasAlpha=[4,6].includes(head.getUint8(25));
      // APNG's animation control precedes IDAT. Skip large metadata chunks on disk.
      let offset=8;
      while(offset+8<=file.size){
        signal?.throwIfAborted();const chunk=new DataView(await file.slice(offset,offset+8).arrayBuffer());
        const code=chunk.getUint32(4);
        if(code===0x6163544c)return null;
        if(code===0x74524e53)hasAlpha=true;
        if(code===0x49444154)break;
        offset+=12+chunk.getUint32(0);
      }
    }
  }
  let bitmap;
  try{
    bitmap=await createImageBitmap(file);signal?.throwIfAborted();
    return {backend:'browser',kind:'still',width:bitmap.width,height:bitmap.height,duration:0,animated:false,frames:1,hasAudio:false,hasAlpha,fps:0,loop:0,format:ext,mime:type};
  }catch(e){signal?.throwIfAborted();return null;}finally{bitmap?.close();}
}
export async function stillPreview(file,maxEdge){
  const bitmap=await createImageBitmap(file);
  try{
    const factor=Math.min(1,maxEdge/Math.max(bitmap.width,bitmap.height)),canvas=createSurface(Math.max(1,Math.round(bitmap.width*factor)),Math.max(1,Math.round(bitmap.height*factor)));
    const ctx=canvas.getContext('2d');ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    return pngBlob(canvas);
  }finally{bitmap.close();}
}
