import {scorePixels} from './codecs/metric.js'
import {createWorkerRunner} from './worker-runner.js'
import {createSurface,pngBlob} from './dom-canvas.js'

const NS='http://www.w3.org/2000/svg'
const controls=[
  {key:'precision',label:'Coordinate precision',min:0,max:6,step:1,value:3},
  {key:'passes',label:'Optimization passes',min:1,max:5,step:1,value:2}
]
export const vectorFormats=['svg','svgz'].map(id=>({
  id, label:id.toUpperCase(), ext:id, mime:'image/svg+xml', kind:'still', vector:true, alpha:true, controls
}))
const optimizeVector=createWorkerRunner(new URL('./vector/worker.js',import.meta.url),2)
const cache=new WeakMap()
const animations=new Set(['animate','animateMotion','animateTransform','animateColor','set','discard'])
const utf8=new TextEncoder()
const positive=(v,fallback)=>Number.isFinite(v)&&v>0?v:fallback
const bound=(v,min,max,base)=>Math.max(min,Math.min(max,Math.round(Number.isFinite(+v)?+v:base)))
const abort=signal=>signal?.throwIfAborted()

function parseXml(xml) {
  // Parsing XML creates a detached document. SVG rendering only uses image-mode Blob URLs.
  const doc=new DOMParser().parseFromString(xml,'image/svg+xml'),root=doc.documentElement
  if(root.namespaceURI!==NS||root.localName!=='svg'||doc.querySelector('parsererror')) {
    throw new Error('This file does not contain a valid SVG document.')
  }
  return doc
}
const serialize=doc=>new XMLSerializer().serializeToString(doc)

function checkCss(css) {
  if(/@import\b/i.test(css))throw new Error('Embed external SVG style sheets before opening this file.')
  for(const match of css.matchAll(/url\(\s*["']?([^)"']+)["']?\s*\)/gi)) checkLink(match[1].trim())
}
function checkLink(value) {
  if(!value||value.startsWith('#')||/^data:(?:image|font)\//i.test(value))return
  throw new Error('This SVG refers to an external resource. Embed the image, font or style before opening it.')
}
function clock(value) {
  const match=String(value).trim().match(/^([+-]?)(?:(\d+(?::\d+){1,2}(?:\.\d+)?)|(\d*\.?\d+)(ms|s|min|h)?)$/)
  if(!match)return null
  const seconds=match[2]?match[2].split(':').reduce((n,t)=>n*60+Number(t),0):Number(match[3])*({ms:.001,s:1,min:60,h:3600}[match[4]]??1)
  return match[1]==='-'?-seconds:seconds
}
function parsedTimes(value) {
  return String(value).split(';').map(clock)
}
function inspectTiming(elements,styleText) {
  const smil=elements.filter(el=>animations.has(el.localName))
  if(/(?:@(?:-webkit-)?keyframes\b|(?:^|[;{\s])(?:-webkit-)?animation(?:-[a-z-]+)?\s*:)/im.test(styleText)) {
    return {animated:true,vectorTiming:'unmeasurable',duration:0,reason:'CSS-driven SVG animation cannot be time-aligned for a measured export.'}
  }
  if(!smil.length)return {animated:false,vectorTiming:'static',duration:0}
  let duration=0
  for(const a of smil) {
    const starts=parsedTimes(a.getAttribute('begin')||'0s')
    const ends=a.hasAttribute('end')?parsedTimes(a.getAttribute('end')):[]
    const dur=clock(a.getAttribute('dur')||'')
    const repeat=a.getAttribute('repeatCount')||'1'
    const repeatDur=a.hasAttribute('repeatDur')?clock(a.getAttribute('repeatDur')):null
    if(starts.includes(null)||ends.includes(null)||dur===null||dur<=0||!['animate','animateMotion','animateTransform','animateColor','set'].includes(a.localName)
      ||(repeat!=='indefinite'&&!(Number(repeat)>0))||(a.hasAttribute('repeatDur')&&repeatDur===null)) {
      return {animated:true,vectorTiming:'unmeasurable',duration:0,reason:'This SVG animation uses event-driven or unbounded timing that cannot be time-aligned for a measured export.'}
    }
    let span=dur*(repeat==='indefinite'?1:Number(repeat))
    if(repeatDur!==null)span=Math.min(span,repeatDur)
    for(const start of starts) {
      const end=ends.filter(time=>time>start)
      duration=Math.max(duration,Math.min(start+span,...end))
    }
  }
  return {animated:true,vectorTiming:'clock',duration:Math.max(duration,.001)}
}
function length(v) {
  const m=String(v??'').match(/^\s*(\d*\.?\d+(?:e[+-]?\d+)?)\s*(px|in|cm|mm|pt|pc|q)?\s*$/i)
  return m?Number(m[1])*({px:1,in:96,cm:96/2.54,mm:96/25.4,pt:96/72,pc:16,q:96/101.6}[m[2]?.toLowerCase()]??1):null
}
function readXmlBytes(bytes) {
  let encoding='utf-8'
  if((bytes[0]===0xff&&bytes[1]===0xfe)||(bytes[0]===0x3c&&bytes[1]===0))encoding='utf-16le'
  else if((bytes[0]===0xfe&&bytes[1]===0xff)||(bytes[0]===0&&bytes[1]===0x3c))encoding='utf-16be'
  else {
    const declaration=new TextDecoder('ascii').decode(bytes.subarray(0,256))
    const label=declaration.match(/^\s*<\?xml\s+[^?]*\bencoding\s*=\s*["']([^"']+)["']/i)
    if(label)encoding=label[1]
  }
  try{return new TextDecoder(encoding,{fatal:true}).decode(bytes)}
  catch{throw new Error('Save this SVG as valid UTF-8 or UTF-16 XML and try again.')}
}
async function documentData(file) {
  if(!(file instanceof Blob))throw new TypeError('Expected a local SVG or SVGZ file.')
  const cached=cache.get(file)
  if(cached)return cached
  const promise=(async()=>{
    const magic=new Uint8Array(await file.slice(0,2).arrayBuffer())
    const gz=magic[0]===31&&magic[1]===139
    const bytes=gz?await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer():await file.arrayBuffer()
    let text=readXmlBytes(new Uint8Array(bytes))
    // Refuse DTD entities and XML style sheet processing instructions before XML parsing.
    if(/<!ENTITY\b|<!DOCTYPE[^>]*\[|<\?xml-stylesheet\b/i.test(text)) throw new Error('Embed SVG resources and remove external entities or XML style sheets before importing.')
    // Standalone image processing has no external DTD. Drop its inert declaration.
    text=text.replace(/<!DOCTYPE\s+svg\s+(?:PUBLIC|SYSTEM)\s+[^>]*>/i,'')
    const doc=parseXml(text),root=doc.documentElement
    const elements=[root,...root.getElementsByTagName('*')]
    let styles=''
    for(const el of elements) {
      if(['script','foreignObject'].includes(el.localName))throw new Error('Export this SVG as a self-contained image without scripts or embedded HTML.')
      if(el.localName==='style'){checkCss(el.textContent);styles+=el.textContent+'\n'}
      for(const attr of el.attributes) {
        if(/^on[a-z]/i.test(attr.localName))throw new Error('Export this SVG without scripted event handlers.')
        if(attr.localName==='href' || attr.localName==='src' || (attr.localName==='base'&&attr.prefix==='xml'))checkLink(attr.value)
        if(/url\s*\(/i.test(attr.value))checkCss(attr.value)
        if(attr.localName==='style')styles+=attr.value+'\n'
      }
    }
    const box=(root.getAttribute('viewBox')||'').trim().split(/[ ,]+/).map(Number)
    const valid=box.length===4&&box.every(Number.isFinite)&&box[2]>0&&box[3]>0
    const width=length(root.getAttribute('width')),height=length(root.getAttribute('height'))
    const w=positive(width,valid?(height?height*box[2]/box[3]:box[2]):300)
    const h=positive(height,valid?(width?width*box[3]/box[2]:box[3]):150)
    const timing=inspectTiming(elements,styles)
    const metadata={vector:true,kind:timing.animated?'animation':'still',...timing,width:Math.max(1,Math.round(w)),height:Math.max(1,Math.round(h)),bytes:file.size,
      frames:timing.animated?0:1,fps:0,hasAlpha:true,hasAudio:false,format:gz?'svgz':'svg',mime:'image/svg+xml',notes:timing.reason?[timing.reason]:[]}
    return {text,metadata}
  })()
  cache.set(file,promise)
  try{return await promise}catch(error){cache.delete(file);throw error}
}
export async function inspectVector(file,{signal}={}) {
  abort(signal);const {metadata}=await documentData(file);abort(signal);return {...metadata}
}
export async function vectorImage(file,{signal}={}) {
  abort(signal);const {text}=await documentData(file);abort(signal)
  return new Blob([text],{type:'image/svg+xml'})
}

function snapshot(text,metadata,time) {
  const doc=parseXml(text),root=doc.documentElement
  if(!root.hasAttribute('viewBox'))root.setAttribute('viewBox',`0 0 ${metadata.width} ${metadata.height}`)
  root.setAttribute('width',String(metadata.width));root.setAttribute('height',String(metadata.height))
  if(time>0 && metadata.vectorTiming==='clock'){
    for(const el of root.getElementsByTagName('*')){
      if(!animations.has(el.localName))continue
      for(const key of ['begin','end']){
        if(key==='end'&&!el.hasAttribute(key))continue
        const shifted=parsedTimes(el.getAttribute(key)||'0s').map(v=>`${Number((v-time).toFixed(7))}s`)
        el.setAttribute(key,shifted.join(';'))
      }
    }
  }
  return new Blob([serialize(doc)],{type:'image/svg+xml'})
}
function geometry(metadata,edge) {
  const ratio=Math.min(1,edge/Math.max(metadata.width,metadata.height))
  return [Math.max(1,Math.round(metadata.width*ratio)),Math.max(1,Math.round(metadata.height*ratio))]
}
async function raster(text,metadata,time,w,h,signal) {
  abort(signal)
  const url=URL.createObjectURL(snapshot(text,metadata,time)),img=new Image()
  const cancel=()=>{img.removeAttribute('src')}
  signal?.addEventListener('abort',cancel,{once:true})
  try {
    img.src=url;await img.decode();abort(signal)
    const canvas=createSurface(w,h)
    const ctx=canvas.getContext('2d',{willReadFrequently:true})
    ctx.drawImage(img,0,0,w,h)
    return {canvas,pixels:ctx.getImageData(0,0,w,h).data}
  }finally{signal?.removeEventListener('abort',cancel);URL.revokeObjectURL(url)}
}
export async function previewVector(file,metadata,{signal,time=0,maxEdge=1600}={}) {
  const src=await documentData(file)
  const meta=metadata||src.metadata
  if(time>0&&meta.vectorTiming==='unmeasurable')throw new Error(meta.reason)
  const [w,h]=geometry(meta,maxEdge)
  const {canvas}=await raster(src.text,meta,time,w,h,signal)
  return pngBlob(canvas)
}

export async function encodeVector(file,profile,{signal,onProgress,sampleFrames}={}) {
  const src=await documentData(file),meta=src.metadata
  abort(signal)
  if(!vectorFormats.some(f=>f.id===profile.format))throw new Error('Choose an SVG or SVGZ output format.')
  if(meta.vectorTiming==='unmeasurable')throw new Error(meta.reason)
  const precision=bound(profile.precision,0,6,3),passes=bound(profile.passes,1,5,2)
  const optimized=await optimizeVector({source:src.text,precision,passes,animated:meta.animated},{signal})
  const doc=parseXml(optimized),root=doc.documentElement
  const viewBox=parseXml(src.text).documentElement.getAttribute('viewBox')
  if(viewBox!==null)root.setAttribute('viewBox',viewBox)
  const scale=positive(Number(profile.scale),100)/100
  const width=Math.max(1,Math.round(meta.width*scale)),height=Math.max(1,Math.round(meta.height*scale))
  if(scale!==1) {
    if(!viewBox)root.setAttribute('viewBox',`0 0 ${meta.width} ${meta.height}`)
    root.setAttribute('width',String(width));root.setAttribute('height',String(height))
  }
  const markup=serialize(doc),raw=new Blob([utf8.encode(markup)],{type:'image/svg+xml'})
  const blob=profile.format==='svgz'?new Blob([await new Response(raw.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer()],{type:'image/svg+xml'}):raw
  onProgress?.(.4);abort(signal)
  const decoded=await documentData(blob)
  let decodeMs=0
  const [w,h]=geometry(meta,512)
  const count=meta.animated?bound(sampleFrames??12,1,24,12):1
  const times=Array.from({length:count},(_,i)=>count===1?meta.duration*.5:i/(count-1)*Math.max(0,meta.duration-.001))
  let score=0,preview,reference
  for(let i=0;i<times.length;i++){
    const a=await raster(src.text,meta,times[i],w,h,signal)
    const started=performance.now()
    const b=await raster(decoded.text,decoded.metadata,times[i],w,h,signal)
    decodeMs+=performance.now()-started
    score+=scorePixels(a.pixels,b.pixels,w,h)
    if(i===Math.floor(times.length/2))[reference,preview]=await Promise.all([pngBlob(a.canvas),pngBlob(b.canvas)])
    onProgress?.(.4+.6*(i+1)/times.length)
  }
  abort(signal)
  return {blob,preview,reference,score:score/count,decodeMs,sampled:false,sampleCount:count,estimatedBytes:blob.size,
    width,height,duration:meta.duration,frames:meta.frames,metricWidth:w,metricHeight:h,metric:'RGB SSIM on black and white mattes',metadata:decoded.metadata}
}
