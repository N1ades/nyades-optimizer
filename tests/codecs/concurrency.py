"""Exercise overlapping real full and sampled browser encodes at a served site."""
import argparse
import json
from playwright.sync_api import sync_playwright

parser=argparse.ArgumentParser()
parser.add_argument("url",nargs="?",default="http://127.0.0.1:4177/")
args=parser.parse_args()
with sync_playwright() as pw:
    browser=pw.chromium.launch(channel="chrome",headless=True)
    try:
        page=browser.new_page()
        page.goto(args.url)
        result=page.evaluate("""async()=>{
          const sessions=[], NativeWorker=globalThis.Worker;
          globalThis.Worker=class extends NativeWorker {
            constructor(url,options){
              super(url,options);
              if(!String(url).includes('/codecs/bootstrap.js'))return;
              const info={start:0,end:0};
              sessions.push(info);
              this.addEventListener('message',({data})=>{
                if(data.progress>=.14 && data.progress<.76 && !info.start)info.start=performance.now();
                if(data.result?.blob || data.error)info.end=performance.now();
              });
            }
          };
          const api=await import('./src/codecs/index.js');
          const file=new File([await (await fetch('./assets/chromatic-motion.mp4')).blob()],'motion.mp4',{type:'video/mp4'});
          const output=await Promise.all([
            api.encode(file,{format:'vp9',quality:65,scale:85}),
            api.encode(file,{format:'h264',quality:72,scale:100},{sampleFrames:18}),
            api.encode(file,{format:'h265',quality:72,scale:75})
          ]);
          const intervals=sessions.filter(s=>s.start && s.end);
          let overlap=0;
          for(const a of intervals)overlap=Math.max(overlap,intervals.filter(b=>b.start<=a.start && b.end>a.start).length);
          return {workers:intervals.length,overlap,jobs:output.map(r=>({sampled:r.sampled,frames:r.encodedFrames,bytes:r.blob.size}))};
        }""")
        print(json.dumps({"browser":browser.version,"site":args.url,**result}))
        assert result["overlap"]>=2 and result["jobs"][1]["sampled"]
    finally:
        browser.close()
