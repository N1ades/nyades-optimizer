"""Browser round trips. Requires Python Playwright, Pillow and ffmpeg on PATH."""
import argparse
import base64
import functools
import http.server
import json
import shutil
import subprocess
import tempfile
import threading
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[2]
class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, fmt, *args):
        pass
    def do_GET(self):
        if self.path == "/codec-test":
            self.send_response(200)
            self.send_header("Content-Type", "text/html")
            self.end_headers()
            self.wfile.write(b'<input type=file>')
        else:
            super().do_GET()

def fixtures(directory):
    frames = []
    for i in range(12):
        im = Image.new("RGBA", (96, 64), (0, 0, 0, 0))
        draw = ImageDraw.Draw(im)
        draw.rectangle((8 + i * 3, 5, 55 + i * 2, 55), fill=(40 + 15*i, 150, 100, 255))
        draw.rectangle((8, 24 + i, 50, 42+i), fill=(250, 40, 100, 90))
        frames.append(im)
    frames[0].save(directory / "still.png")
    frames[0].crop((0,0,95,63)).save(directory/"odd.png")
    delays = [50,70,100,30,120,40,90,110,60,80,40,150]
    for ext in ["gif", "webp", "png"]:
        frames[0].save(directory / ("motion."+ext), save_all=True, append_images=frames[1:], duration=delays, loop=2, lossless=True)
    subprocess.run(["ffmpeg","-v","error","-f","lavfi","-i","testsrc2=s=96x64:r=12:d=1",
        "-f","lavfi","-i","sine=frequency=440:duration=1","-c:v","libx264","-c:a","aac","-shortest",str(directory/"video.mp4")],check=True)

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--formats",default="")
    parser.add_argument("--edges",action="store_true",help="Also run minimum and maximum advertised control settings")
    args=parser.parse_args()
    failures=[]
    with tempfile.TemporaryDirectory() as tmp, sync_playwright() as pw:
        directory=Path(tmp)
        fixtures(directory)
        server=http.server.ThreadingHTTPServer(("127.0.0.1",0),functools.partial(QuietHandler,directory=root))
        threading.Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(headless=True)
        try:
            page=browser.new_page()
            page.goto(f"http://127.0.0.1:{server.server_port}/codec-test")
            page.evaluate("async()=>{globalThis.codecs=await import('/src/codecs/index.js')}")
            formats=page.evaluate("codecs.formats.map(({id,kind})=>({id,kind}))")
            def load(name):
                page.locator("input").set_input_files(str(directory/name))
                return page.evaluate("async()=>{ window.media=document.querySelector('input').files[0]; return codecs.inspect(media);}")
            for name in ["motion.gif","motion.webp","motion.png","video.mp4","still.png"]:
                info=load(name)
                print(name,json.dumps(info),flush=True)
                if name.startswith("motion.") and (info["frames"]!=12 or abs(info["duration"]-.94)>.02):
                    failures.append((name,"incorrect frame count or duration"))
                assert page.evaluate("async()=>(await codecs.previewSource(media,null,{time:.19})).size") > 50
            for fmt in formats:
                if args.formats and fmt["id"] not in args.formats.split(","): continue
                try:
                    load({"still":"still.png","animation":"motion.gif","video":"video.mp4"}[fmt["kind"]])
                    result=page.evaluate("""async id=>{
                      const r=await codecs.encode(media,{format:id});
                      return {size:r.blob.size,score:r.score,preview:r.preview.size,...r.metadata};
                    }""",fmt["id"])
                    assert 0<=result["score"]<=100 and result["preview"]>50 and result["size"]>40
                    if fmt["kind"]=="animation": assert result["frames"]>=2 and result["plays"]==3
                    if fmt["kind"]=="video":
                        assert result["hasAudio"]
                        trial=page.evaluate("""async id=>{
                          const r=await codecs.encode(media,{format:id},{sampleFrames:3});
                          return {sampled:r.sampled,frames:r.encodedFrames,bytes:r.estimatedBytes};
                        }""",fmt["id"])
                        assert trial["sampled"] and trial["bytes"]>0
                        result["sample"]=trial
                    print(fmt["id"],json.dumps(result),flush=True)
                    if args.edges:
                        page.evaluate("""async id=>{
                          const format=codecs.formats.find(f=>f.id===id);
                          if(!format.controls.length)return;
                          for(const last of [false,true]){
                            const profile={format:id};
                            for(const c of format.controls)profile[c.key]=c.options?(last?c.options.at(-1):c.options[0]):last?c.max:c.min;
                            await codecs.encode(media,profile);
                          }
                        }""",fmt["id"])
                except Exception as e:
                    print("FAIL",fmt["id"], e,flush=True)
                    failures.append((fmt["id"],str(e)))
            load("motion.webp")
            sample=page.evaluate("""async()=>{const r=await codecs.encode(media,{format:'gif'},{sampleFrames:3});
              return {frames:r.encodedFrames,count:r.sampleCount,sampled:r.sampled,estimated:r.estimatedBytes,bytes:r.blob.size}}""")
            print("sample",sample,flush=True)
            assert sample["frames"]==3 and sample["sampled"] and sample["estimated"]>sample["bytes"]
            if not args.formats or "h265" in args.formats.split(","):
                load("still.png")
                print("HEVC still",page.evaluate("async()=>(await codecs.encode(media,{format:'h265',fps:1})).blob.size"))
            if not args.formats or "heic" in args.formats.split(","):
                load("odd.png")
                outputs=page.evaluate("""async()=>{
                  const low=await codecs.encode(media,{format:'heic',quality:12,effort:1});
                  const high=await codecs.encode(media,{format:'heic',quality:95,effort:6});
                  const image=await createImageBitmap(high.preview);
                  const canvas=new OffscreenCanvas(image.width,image.height);
                  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);image.close();
                  const alpha=(x,y)=>ctx.getImageData(x,y,1,1).data[3];
                  const bytes=new Uint8Array(await high.blob.arrayBuffer());
                  return {low:low.blob.size,high:high.blob.size,width:high.width,height:high.height,
                    alpha:[alpha(1,1),alpha(12,30),alpha(12,10)],file:btoa(String.fromCharCode(...bytes))};
                }""")
                (directory/"odd.heic").write_bytes(base64.b64decode(outputs.pop("file")))
                print("HEIC odd/alpha",outputs,flush=True)
                assert (outputs["width"],outputs["height"])==(95,63)
                assert outputs["low"]!=outputs["high"] and outputs["alpha"]==[0,90,255]
                if shutil.which("heif-convert"):
                    subprocess.run(["heif-convert",str(directory/"odd.heic"),str(directory/"independent.png")],check=True)
                    with Image.open(directory/"independent.png") as decoded:
                        assert decoded.size==(95,63) and decoded.getpixel((1,1))[3]==0
        finally:
            browser.close()
            server.shutdown()
    if failures: raise AssertionError(failures)
if __name__=="__main__":
    main()
