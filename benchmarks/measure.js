import { inspect, encode } from '../src/media.js';
import { formats } from '../src/codecs/formats.js';
import { startSearch } from '../src/search/index.js';
import { scorePixels } from '../src/codecs/metric.js';

const now = () => performance.now();
const elapsed = start => Math.round((now()-start)*10)/10;
const median = values => [...values].sort((a,b)=>a-b)[Math.floor(values.length/2)];

export async function motion(file, format) {
  const start = now();
  const metadata = await inspect(file);
  const inspectMs = elapsed(start);
  const profile = {format,scale:metadata.kind === 'video' ? 50 : 25,fps:0,quality:65};
  async function trial(frames) {
    const time = now();
    const r = await encode(file,profile,{metadata,sampleFrames:frames || undefined});
    return {ms:elapsed(time),bytes:r.blob.size,estimated:r.estimatedBytes,score:r.score,
      outputFrames:r.encodedFrames ?? r.frames, duration:r.duration, metricFrames:r.sampleCount};
  }
  const cold = await trial(0);
  const samples = {3:[],9:[],0:[]};
  for (const order of [[3,9,0],[9,0,3],[0,3,9]]) {
    for (const n of order) samples[n].push(await trial(n));
  }
  const warm = Object.entries(samples).map(([count,runs])=>({
    count:Number(count),...runs[0],ms:median(runs.map(r=>r.ms)),times:runs.map(r=>r.ms)
  }));
  return {format, profile, source:{width:metadata.width,height:metadata.height,frames:metadata.frames,duration:metadata.duration},
    inspectMs, cold, warm};
}

async function comparison(source, output) {
  const [a,b] = await Promise.all([createImageBitmap(source),createImageBitmap(output)]);
  const w=Math.min(a.width,512), h=Math.round(a.height*w/a.width);
  const cv=new OffscreenCanvas(w,h), ctx=cv.getContext('2d',{willReadFrequently:true});
  const read=image=>{ctx.clearRect(0,0,w,h);ctx.drawImage(image,0,0,w,h);return ctx.getImageData(0,0,w,h).data;};
  try {return scorePixels(read(a),read(b),w,h);}
  finally {a.close();b.close();}
}

export async function still(file) {
  const before = now(), metadata=await inspect(file), inspectMs=elapsed(before);
  const limit=45000;
  const opts={file,metadata,formats:formats.filter(f=>f.id==='jpeg'),goal:{type:'size',value:limit},
    concurrency:2,budget:12,finalists:2,encode,engineVersion:'benchmark-1'};
  async function run() {
    const t=now(), r=await startSearch(opts), ms=elapsed(t);
    if (!r.best) throw Error('Fixture did not meet JPEG ceiling.');
    return {ms,bytes:r.best.bytes,engineScore:r.best.score,score:await comparison(file,r.best.blob),
      profile:r.best.profile, samples:r.sampleJobs,full:r.fullJobs};
  }
  const cold=await run(), warm=await run();
  const t=now(), image=await createImageBitmap(file);
  const surface=new OffscreenCanvas(image.width,image.height);
  surface.getContext('2d').drawImage(image,0,0);image.close();
  const points=[];
  // Give Canvas the same 12 trial slots. Refine both sides of the actual byte crossing.
  const tested=new Set();
  for(const anchor of [5,55,100,25,75,null,null,null,null,null,null,null]){
    let q=anchor;
    if(q==null) {
      const sorted=[...points].sort((a,b)=>a.q-b.q);
      const gaps=sorted.slice(1).map((b,i)=>({a:sorted[i],b,span:b.q-sorted[i].q}));
      const candidates=gaps.filter(g=>g.span>1).sort((a,b)=>
        Number((b.a.bytes<=limit)!==(b.b.bytes<=limit))-Number((a.a.bytes<=limit)!==(a.b.bytes<=limit))
        || b.span-a.span);
      if(!candidates.length) break;
      q=Math.floor((candidates[0].a.q+candidates[0].b.q)/2);
    }
    if(tested.has(q)) continue;
    tested.add(q);
    const blob=await surface.convertToBlob({type:'image/jpeg',quality:q/100});
    points.push({q,bytes:blob.size,score:await comparison(file,blob)});
  }
  const result=points.filter(p=>p.bytes<=limit).sort((a,b)=>b.score-a.score || a.bytes-b.bytes)[0];
  if(!result)throw Error('Canvas baseline did not meet ceiling.');
  return {limit,inspectMs,cold,warm,canvas:{...result,ms:elapsed(t),encodes:points.length}};
}
