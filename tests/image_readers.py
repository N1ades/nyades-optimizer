"""Verify two independent source fixtures through the production browser media pipeline."""
import argparse
import hashlib
from pathlib import Path
import tempfile
from urllib.request import urlopen
from playwright.sync_api import sync_playwright

fixtures = {
    "panel-hdr.jxr": ("https://raw.githubusercontent.com/discourse/jSquash/main/packages/jxr/dist/codec/node_modules/jpegxr/samples/panel-hdr.jxr", "76f1f3e1b4403987e53980b192ec37b4701ae40e94c9f48f8bb0c3cbe2fd77e7"),
    "clock.bpg": ("https://bellard.org/bpg/clock.bpg", "b42be9257207066966c68cfb40ac4c80a5e7afb1c856343d2688af7362caec35"),
}
parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:4177")
args = parser.parse_args()
with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
    page = browser.new_page()
    page.goto(args.url)
    for name, (url, digest) in fixtures.items():
        path = Path(tempfile.gettempdir()) / "nyades-optimizer-vendor" / name
        path.parent.mkdir(exist_ok=True)
        if not path.exists():
            path.write_bytes(urlopen(url, timeout=60).read())
        assert hashlib.sha256(path.read_bytes()).hexdigest() == digest
        page.evaluate("()=>{document.querySelector('#fixture')?.remove();const i=document.createElement('input');i.id='fixture';i.type='file';document.body.append(i)}")
        page.locator("#fixture").set_input_files(path)
        info = page.evaluate("""async () => {
          const m=await import('./src/media.js'),f=document.querySelector('#fixture').files[0];
          const meta=await m.inspect(f),format=meta.animated?'apng':'mozjpeg';
          const result=await m.encode(f,{format,scale:25},{metadata:meta});
          const output=await m.inspect(new File([result.blob],meta.animated?'output.apng':'output.jpg',{type:result.blob.type}));
          if(!output.width||!output.height||output.frames!==meta.frames ||
             (meta.animated && Math.abs(output.duration-meta.duration)>.05))throw Error('Incorrect output timeline or dimensions');
          return {width:meta.width,height:meta.height,frames:meta.frames,duration:meta.duration,bytes:result.blob.size};
        }""")
        assert (info["frames"]>1) == name.endswith(".bpg")
        print(name,info,flush=True)
