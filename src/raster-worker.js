// Older worker implementations expose image decoders but no 2D canvas.
// Load the bundled raster decoder only when a caller needs this path.
let ready;
async function magick() {
  if (!ready) ready = import('../vendor/magick/index.js').then(async api => {
    await api.initializeImageMagick(new URL('../vendor/magick/magick.wasm',import.meta.url));
    return api;
  });
  return ready;
}

function readAt(api,image,width,height) {
  function pixels(im) { return im.getPixels(p=>p.toByteArray(0,0,width,height,'RGBA').slice()); }
  if (image.width===width && image.height===height) return pixels(image);
  return image.clone(copy=>{
    const box=new api.MagickGeometry(width,height);
    box.ignoreAspectRatio=true;
    copy.resize(box);
    return pixels(copy);
  });
}

export async function openRaster(blob) {
  if (typeof OffscreenCanvas!=='undefined' && typeof createImageBitmap==='function') {
    const bitmap=await createImageBitmap(blob);
    return {
      width:bitmap.width,height:bitmap.height,
      readAt(width,height) {
        const ctx=new OffscreenCanvas(width,height).getContext('2d',{willReadFrequently:true});
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(bitmap,0,0,width,height);
        return ctx.getImageData(0,0,width,height).data;
      },
      close:()=>bitmap.close()
    };
  }
  const api=await magick();
  const image=api.MagickImage.create(new Uint8Array(await blob.arrayBuffer()));
  try { image.autoOrient(); } catch(error) { image.dispose(); throw error; }
  return {width:image.width,height:image.height,readAt:(w,h)=>readAt(api,image,w,h),close:()=>image.dispose()};
}

async function withPixels(pixels,width,height,process) {
  const api=await magick(), data=new Uint8Array(pixels.buffer,pixels.byteOffset,pixels.byteLength);
  const settings=new api.MagickReadSettings({format:'RGBA',width,height,depth:8});
  return api.ImageMagick.read(data,settings,image=>process(api,image));
}

export const pngFromPixels=(pixels,w,h)=>withPixels(pixels,w,h,(_api,image)=>
  image.write('PNG32',data=>new Blob([data],{type:'image/png'})));
export const resizePixels=(pixels,w,h,width,height)=>withPixels(pixels,w,h,(api,image)=>readAt(api,image,width,height));

export async function webpFramePixels(bytes,indices,width,height) {
  const api=await magick();
  return api.ImageMagick.readCollection(bytes,'WEBP',images=>{
    images.coalesce();
    return indices.map(i=>readAt(api,images[i],width,height));
  });
}

export async function webpFramePngs(bytes) {
  const api=await magick();
  return api.ImageMagick.readCollection(bytes,'WEBP',images=>{
    images.coalesce();
    return Array.from(images,image=>image.write('PNG32',data=>new Blob([data],{type:'image/png'})));
  });
}
