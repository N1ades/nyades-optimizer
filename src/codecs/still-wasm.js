import {defaultOptions as avifOptions} from '../../vendor/avif/meta.js';
import {defaultOptions as jxlOptions} from '../../vendor/jxl/meta.js';
const modules = new Map();

async function codec(id, op) {
  const key=id+'_'+op;
  if (!modules.has(key)) {
    const url=new URL('../../vendor/'+id+'/'+key+'.js', import.meta.url);
    modules.set(key,import(url.href).then(({default:factory})=>factory({
      locateFile: name => new URL(name,url).href
    })));
  }
  return modules.get(key);
}

export async function encodeStill(id, pixels, width, height, controls) {
  const module=await codec(id,'enc');
  const options=id==='avif'
    ? {...avifOptions, quality:controls.quality, qualityAlpha:controls.qualityAlpha, speed:controls.speed,
        subsample:{'4:2:0':1,'4:2:2':2,'4:4:4':3}[controls.chroma], sharpness:controls.sharpness}
    : {...jxlOptions, ...controls, progressive:controls.progressive==='on'};
  const output=module.encode(pixels,width,height,options);
  if (!output?.length) throw new Error('The image encoder could not encode this frame.');
  return new Uint8Array(output);
}

export async function decodeStill(id, bytes) {
  const module=await codec(id,'dec');
  const result=id==='avif' ? module.decode(bytes,8) : module.decode(bytes);
  if (!result?.width || !result?.height) throw new Error('The image decoder could not read this image.');
  return result;
}

export function pixelsToCanvas(pixels, width, height) {
  const canvas=new OffscreenCanvas(width,height);
  const rgba=new Uint8ClampedArray(pixels.buffer,pixels.byteOffset,pixels.byteLength);
  canvas.getContext('2d').putImageData(new ImageData(rgba,width,height),0,0);
  return canvas;
}
