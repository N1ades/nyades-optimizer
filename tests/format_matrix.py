"""Exercise the browser's shipped runtime for every advertised export profile."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright


PREPARE = """async () => {
  const media=await import('./src/media.js'),{makeApng}=await import('./src/desktop/apng.js');
  const frames=[];
  for(let i=0;i<4;i++){
    const c=new OffscreenCanvas(160,96),g=c.getContext('2d');
    const grad=g.createLinearGradient(0,0,160,80);
    grad.addColorStop(0,'rgba(24,52,185,0.65)');grad.addColorStop(1,'#ffb13f');
    g.fillStyle=grad;g.fillRect(i*3,0,145,90);g.fillStyle='white';g.fillRect(4+i*21,25,32,28);
    frames.push({file:new File([await c.convertToBlob()],'frame.png',{type:'image/png'}),duration:[.08,.12,.36,.44][i]});
  }
  const moving=await makeApng(frames,160,96,0);
  const clip=new File([await (await fetch('./assets/chromatic-motion.mp4')).blob()],'motion.mp4',{type:'video/mp4'});
  const svg=new File(['<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96" viewBox="0 0 160 96"><path d="M2.123 5.432 L70.658 92 L132.17 4 Z" fill="#82a3ff"/></svg>'],'art.svg',{type:'image/svg+xml'});
  const sources={still:frames[0].file,animation:moving,video:clip,vector:svg};
  const registry=new Map();
  const meta={};
  for(const [type,file] of Object.entries(sources)){
    meta[type]=await media.inspect(file);
    const available=await media.formatsFor(file,meta[type]);
    for(const f of available) {
      const expected=['svg','svgz'].includes(f.id)?'vector':f.kind;
      if(expected===type)registry.set(f.id,{format:f,type});
    }
  }
  window.matrix={media,registry,meta,sources};
  return [...registry.keys()];
}"""
CHECK = """async id => {
  const {media,registry,meta,sources}=window.matrix,{format,type}=registry.get(id);
  const input=sources[type],m=meta[type],begin=performance.now();
  const result=await media.encode(input,{format:id,scale:100,fps:0},{metadata:m});
  if(!(result.blob instanceof Blob)||!result.blob.size||!Number.isFinite(result.score))throw Error('Missing output or metric');
  const saved=new File([result.blob],'export.'+format.ext,{type:format.mime});
  const read=await media.inspect(saved);
  if(!read.width||!read.height)throw Error('Output has no dimensions');
  if(type==='animation' && (!read.animated || read.frames!==4 || Math.abs(read.duration-1)>.055))throw Error('Wrong motion: '+JSON.stringify(read));
  if(type==='video' && (!read.animated || !read.hasAudio || Math.abs(read.duration-3)>.12))throw Error('Wrong video/audio timeline');
  return {id,label:format.label,kind:format.kind,extension:format.ext,bytes:saved.size,width:read.width,height:read.height,
    frames:read.frames,duration:read.duration,hasAudio:read.hasAudio??false,
    similarity:Math.round(result.score*1000)/1000,controls:format.controls.length,
    elapsedMs:Math.round(performance.now()-begin)};
}"""

if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--url",default="http://127.0.0.1:4177")
    parser.add_argument("--report",type=Path,default=Path(__file__).resolve().parents[1]/"docs"/"format-verification.json")
    parser.add_argument("--only",nargs="*")
    args=parser.parse_args()
    with sync_playwright() as pw:
        browser=pw.chromium.launch(channel="chrome",headless=True)
        page=browser.new_page()
        page.goto(args.url)
        formats=page.evaluate(PREPARE)
        records=[];errors=[]
        for id in formats:
            if args.only and id not in args.only: continue
            try:
                row=page.evaluate(CHECK,id);records.append(row)
                print(id,row["bytes"],row["frames"],flush=True)
            except Exception as e:
                detail=str(e).splitlines()[0];errors.append({"id":id,"error":detail});print(id,detail,flush=True)
        args.report.parent.mkdir(parents=True,exist_ok=True)
        args.report.write_text(json.dumps({"browser":browser.version,"tested":args.url,"formats":records,"failed":errors},indent=2)+"\n","utf-8")
        if errors: raise SystemExit(1)
