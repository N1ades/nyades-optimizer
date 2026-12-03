// Preview and SVG rendering run on the document thread.
export function createSurface(width,height) {
  if(typeof OffscreenCanvas!=='undefined')return new OffscreenCanvas(width,height);
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas;
}

export function pngBlob(canvas) {
  if(typeof canvas.convertToBlob==='function')return canvas.convertToBlob({type:'image/png'});
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>{
    if(blob)resolve(blob);else reject(new Error('The preview could not be encoded.'));
  },'image/png'));
}
