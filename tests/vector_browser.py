"""Run SVG/SVGZ round trips and matched animation-frame checks in Chromium."""
import functools
import gzip
import tempfile
from xml.etree import ElementTree
from http.server import ThreadingHTTPServer
import os
from pathlib import Path
import threading
from playwright.sync_api import sync_playwright
from ui_smoke import QuietHandler, ROOT

def test_vectors():
    server=ThreadingHTTPServer(("127.0.0.1",0),functools.partial(QuietHandler,directory=ROOT))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as runtime:
            kwargs={}
            exe=Path(os.environ.get("PROGRAMFILES",""))/"Google/Chrome/Application/chrome.exe"
            if exe.is_file():
                kwargs["executable_path"]=str(exe)
            browser=runtime.chromium.launch(headless=True,**kwargs)
            page=browser.new_page()
            external=[]
            page.on("request",lambda req: external.append(req.url) if req.url.startswith("https://") else None)
            page.goto(f"http://127.0.0.1:{server.server_port}/src/ui/mark.svg")
            result=page.evaluate(r"""async () => {
                const {inspectVector,encodeVector,previewVector}=await import('/src/vector.js')
                const type='image/svg+xml'
                const shape='<svg xmlns="http://www.w3.org/2000/svg" width="64" height="32" viewBox="0 0 64 32">\n<!-- ordinary metadata comment -->\n<defs><linearGradient id="tint"><stop stop-color="#ff0000"/><stop offset="1" stop-color="#00ffff"/></linearGradient></defs>\n<path id="motionPath" fill="url(#tint)" d="M 0.0000 0.0000 L 50.0000 0.0000 L 10.0000 31.0000 Z"/>\n</svg>'
                const src=new File([shape],'demo.svg',{type})
                const meta=await inspectVector(src)
                const plain=await encodeVector(src,{format:'svg',precision:3,passes:2,scale:100})
                const z=await encodeVector(src,{format:'svgz',precision:3,passes:2,scale:100})
                const packed=await inspectVector(z.blob)
                const resized=await encodeVector(z.blob,{format:'svg',scale:50})
                const output=await plain.blob.text()
                const a=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect id="square" width="16" height="16" fill="red"><animate attributeName="fill" values="red;blue;red" dur="1s" repeatCount="indefinite"/></rect></svg>'],{type})
                const am=await inspectVector(a)
                const af=await encodeVector(a,{format:'svgz'},{sampleFrames:5})
                async function pixel(blob){
                    const bitmap=await createImageBitmap(blob),canvas=new OffscreenCanvas(bitmap.width,bitmap.height)
                    const ctx=canvas.getContext('2d');ctx.drawImage(bitmap,0,0);bitmap.close()
                    return Array.from(ctx.getImageData(5,5,1,1).data)
                }
                const times=await Promise.all([0,.5].map(async time=>pixel(await previewVector(a,am,{time}))))
                const CSS=new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><style>@keyframes a {to{fill:red}}</style><rect width="5" height="5"/></svg>'],{type})
                const cssMeta=await inspectVector(CSS)
                let cssRejected=false;try{await encodeVector(CSS,{format:'svg'})}catch{cssRejected=true}
                const external=new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><image href="https://invalid.example/never.png"/></svg>'],{type})
                let externalRejected=false;try{await inspectVector(external)}catch{externalRejected=true}
                const gs=Array.from(new Uint8Array(await z.blob.slice(0,2).arrayBuffer()))
                return {width:meta.width,height:meta.height,compressed:plain.blob.size<src.size,score:plain.score,
                    decoded:packed.format,magic:gs,viewBox:output.includes('viewBox="0 0 64 32"'),refs:output.includes('url(#tint)')&&output.includes('id="tint"'),
                    resized:resized.width,poster:plain.preview.type,clock:am.vectorTiming,duration:am.duration,sampled:af.sampleCount,
                    timeScore:af.score,times,css:cssMeta.vectorTiming,cssRejected,externalRejected}
            }""")
            assert result["width"]==64 and result["height"]==32
            assert result["compressed"] and result["score"]>99
            assert result["decoded"]=="svgz" and result["magic"]==[31,139]
            assert result["viewBox"] and result["refs"] and result["resized"]==32 and result["poster"]=="image/png"
            assert result["clock"]=="clock" and result["duration"]==1 and result["sampled"]==5
            assert result["times"][0][0]>240 and result["times"][1][2]>240,result["times"]
            assert result["timeScore"]>99 and result["css"]=="unmeasurable" and result["cssRejected"]
            assert result["externalRejected"] and not external
            # Exercise compressed vector import, manual export, actual downloaded bytes and reopening.
            page.goto(f"http://127.0.0.1:{server.server_port}/")
            svg=(ROOT/"src/ui/mark.svg").read_bytes()
            page.locator('input[type=file]').set_input_files({"name":"mark.svgz","mimeType":"image/svg+xml","buffer":gzip.compress(svg)})
            page.locator('.file-summary').wait_for()
            for codec in ('svg','svgz'):
                assert page.locator(f'[data-format="{codec}"]').is_checked()
            page.locator('.expert summary').click()
            page.locator('[data-el=editFormat]').select_option('svgz')
            page.locator('[data-for-param=precision]').fill('2')
            page.locator('[data-action=manual]').click()
            with page.expect_download() as downloading:
                page.locator('a[download]').click(timeout=45000)
            output=downloading.value
            with tempfile.TemporaryDirectory() as temp:
                path=Path(temp)/output.suggested_filename
                output.save_as(path)
                xml=gzip.decompress(path.read_bytes())
                root=ElementTree.fromstring(xml)
                assert root.tag=='{http://www.w3.org/2000/svg}svg' and root.get('viewBox')=='0 0 36 36'
                result['uiSvgz']={'name':path.name,'bytes':path.stat().st_size,'svgBytes':len(xml)}
            print(result)
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
if __name__=="__main__":
    test_vectors()
