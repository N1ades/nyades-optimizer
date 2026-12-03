import {createWorkerRunner} from './worker-runner.js'
import {scorePixels} from './codecs/metric.js'

const extensions=new Set(['emf','wmf','emz','wmz','ai','pdf'])
const types=new Set(['application/pdf','application/illustrator','image/emf','image/wmf','image/x-emf','image/x-wmf'])
const ext=file=>(file.name||'').toLowerCase().split('.').pop()
export const isArtwork=file=>extensions.has(ext(file))||types.has(file.type)
const runMetafile=createWorkerRunner(new URL('./artwork.js',import.meta.url),1)
const docAssets=new URL('../vendor/artwork/pdfjs-dist/',import.meta.url)
const pixelLimit=32*1024*1024

function checkSize(width,height) {
  if(!(width>0&&height>0)||width>32767||height>32767||width*height>pixelLimit) {
    throw new Error('The artboard exceeds the 32-megapixel import limit. Export a smaller artboard and open it again.')
  }
}
function named(file,blob,ext) {
  return new File([blob],(file.name||'artwork').replace(/\.[^.]*$/,'')+'.'+ext,{type:blob.type})
}
async function replayMetafile(file) {
  const {getMetafileInfo,convertMetafile,convertMetafileToImageData}=await import('../vendor/artwork/emf-converter/dist/browser.mjs')
  const info=await getMetafileInfo(file)
  if(!info)throw new Error('This file does not contain a readable Windows metafile.')
  checkSize(info.width,info.height)
  let vector
  try {vector=await convertMetafile(file,{format:'svg',exactRasterOps:true})} catch {}
  const rgba=await convertMetafileToImageData(file)
  if(!rgba)throw new Error('This metafile could not be replayed as a reference image.')
  const canvas=new OffscreenCanvas(rgba.width,rgba.height)
  canvas.getContext('2d').putImageData(new ImageData(rgba.data,rgba.width,rgba.height),0,0)
  return {svg:vector?new Blob([vector.data],{type:'image/svg+xml'}):null,png:await canvas.convertToBlob(),width:rgba.width,height:rgba.height}
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope) {
  self.onmessage=async({data})=>{
    try{self.postMessage({result:await replayMetafile(data.file)})}
    catch(error){self.postMessage({error:error.message})}
  }
}
async function comparisonPixels(blob,width,height) {
  const image=await createImageBitmap(blob)
  try {
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,width,height)
    return ctx.getImageData(0,0,width,height).data
  }finally{image.close()}
}
async function windowsDrawing(file,signal) {
  const {svg,png,width,height}=await runMetafile({file},{signal})
  signal?.throwIfAborted()
  const original=ext(file).toUpperCase()
  if(svg){
    try{
      const {inspectVector,previewVector}=await import('./vector.js')
      const metadata=await inspectVector(svg,{signal})
      if(metadata.width===width && metadata.height===height) {
        const factor=Math.min(1,768/Math.max(width,height))
        const w=Math.max(1,Math.round(width*factor)),h=Math.max(1,Math.round(height*factor))
        const test=await previewVector(svg,metadata,{maxEdge:768,signal})
        const [recording,replayed]=await Promise.all([comparisonPixels(test,w,h),comparisonPixels(png,w,h)])
        const score=scorePixels(recording,replayed,w,h)
        signal?.throwIfAborted()
        if(score>=99.5)return {file:named(file,svg,'svg'),note:original+' imported as SVG. Vector shapes are retained; bitmap records remain embedded.',pages:1}
      }
    }catch(error){signal?.throwIfAborted()}
  }
  return {file:named(file,png,'png'),note:original+' rasterized at '+width+' × '+height+' px to preserve the metafile replay.',pages:1}
}
async function pdfPage(file,signal) {
  const bytes=new Uint8Array(await file.arrayBuffer());signal?.throwIfAborted()
  if(!new TextDecoder('latin1').decode(bytes.subarray(0,1024)).includes('%PDF-')) {
    throw new Error('Save this Illustrator file with “Create PDF Compatible File” enabled, or export it as SVG.')
  }
  const pdf=await import('../vendor/artwork/pdfjs-dist/build/pdf.min.mjs')
  signal?.throwIfAborted()
  pdf.GlobalWorkerOptions.workerSrc=new URL('build/pdf.worker.min.mjs',docAssets).href
  const task=pdf.getDocument({
    data:bytes, cMapUrl:new URL('cmaps/',docAssets).href, cMapPacked:true,
    standardFontDataUrl:new URL('standard_fonts/',docAssets).href, wasmUrl:new URL('wasm/',docAssets).href,
    iccUrl:new URL('iccs/',docAssets).href, enableXfa:false, useSystemFonts:true,
    disableAutoFetch:true, stopAtErrors:true
  })
  let rendering,cleanup
  const cancel=()=>{
    rendering?.cancel()
    cleanup??=task.destroy().catch(()=>{})
  }
  signal?.addEventListener('abort',cancel,{once:true})
  try {
    const doc=await task.promise
    signal?.throwIfAborted()
    const page=await doc.getPage(1),viewport=page.getViewport({scale:96/72})
    const width=Math.max(1,Math.ceil(viewport.width)),height=Math.max(1,Math.ceil(viewport.height))
    checkSize(width,height)
    const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height
    rendering=page.render({canvas,viewport,background:'#ffffff'})
    await rendering.promise;signal?.throwIfAborted()
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(result=>{
      if(result)resolve(result);else reject(new Error('The artboard could not be saved as PNG.'))
    },'image/png'))
    signal?.throwIfAborted()
    return {file:named(file,blob,'png'),pages:doc.numPages,note:'Page 1 of '+doc.numPages+' rasterized on white at 96 dpi ('+width+' × '+height+' px).'}
  } catch(error) {
    signal?.throwIfAborted()
    if(error.name==='PasswordException') throw new Error('Unlock this PDF locally and open the unlocked copy.')
    throw error
  } finally{
    signal?.removeEventListener('abort',cancel)
    await (cleanup??task.destroy())
  }
}
export async function importArtwork(file,{signal}={}) {
  if(!(file instanceof File)||!isArtwork(file))throw new Error('Choose a Windows metafile or PDF-compatible artwork file.')
  signal?.throwIfAborted()
  return ['ai','pdf'].includes(ext(file))||['application/pdf','application/illustrator'].includes(file.type)
    ? pdfPage(file,signal) : windowsDrawing(file,signal)
}
