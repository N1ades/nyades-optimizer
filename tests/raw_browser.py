"""Verify RAW imports in Chrome. The external CC0 corpus is cached outside the repository."""
import argparse
import functools
import hashlib
import json
import struct
import tempfile
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright
from search_browser import ROOT, FixtureServer


BASE = 'https://github.com/tellodaniel/revelraw-sample-raw-files/releases/download/v1/'
MANIFEST_SHA = '9f0ba538a223c1a9bfb2022ddeab489f152251006c94df72d951f0c15d4ce8e8'


def fixtures(path):
    path.mkdir(parents=True,exist_ok=True)
    manifest=path/'SHA256SUMS.txt'
    if not manifest.exists():
        urllib.request.urlretrieve(BASE+manifest.name,manifest)
    assert hashlib.sha256(manifest.read_bytes()).hexdigest()==MANIFEST_SHA
    for line in manifest.read_text().splitlines():
        sha,name=line.split(None,1)
        file=path/name.strip()
        if not file.exists():
            urllib.request.urlretrieve(BASE+file.name,file)
        with file.open('rb') as stream:
            assert hashlib.file_digest(stream,'sha256').hexdigest()==sha
        yield file


def remove_jpeg_previews(source):
    """Erase the Nikon fixture's TIFF IFD JPEG previews without touching the image strips."""
    data=bytearray(source.read_bytes())
    endian='<' if data[:2]==b'II' else '>'
    def get(fmt,pos):
        return struct.unpack_from(endian+fmt,data,pos)[0]
    assert get('H',2)==42
    todo=[get('I',4)]
    seen=set()
    erased=[]
    while todo:
        pos=todo.pop()
        if not pos or pos in seen:
            continue
        seen.add(pos)
        n=get('H',pos)
        values={}
        for i in range(n):
            entry=pos+2+12*i
            tag,dtype,count=struct.unpack_from(endian+'HHI',data,entry)
            if tag not in (330,513,514) or dtype!=4:
                continue
            start=entry+8 if count==1 else get('I',entry+8)
            values[tag]=[get('I',start+4*j) for j in range(count)]
        todo.extend(values.get(330,[]))
        todo.append(get('I',pos+2+12*n))
        if 513 in values and 514 in values:
            start,size=values[513][0],values[514][0]
            assert data[start:start+2]==b'\xff\xd8' and start+size<=len(data)
            data[start:start+size]=bytes(size)
            erased.append(size)
    return data,erased


TRIAL="""async full=>{
  const {inspect,previewSource,encode}=await import('/src/media.js');
  const file=document.querySelector('input').files[0], meta=await inspect(file);
  const blob=await previewSource(file,meta,{maxEdge:640});
  const bit=await createImageBitmap(blob),canvas=new OffscreenCanvas(bit.width,bit.height);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.drawImage(bit,0,0);bit.close();
  const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data;
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',pixels));
  const shades=new Set();for(let i=0;i<pixels.length;i+=40)shades.add(pixels[i]);
  const checked={name:file.name,coder:meta.format,backend:meta.backend,width:meta.width,height:meta.height,
    pw:canvas.width,ph:canvas.height,shades:shades.size,hash:[...digest].map(n=>n.toString(16).padStart(2,'0')).join('')};
  if(full){
    const r=await encode(file,{format:'jpeg',scale:10,quality:78},{metadata:meta});
    const output=await createImageBitmap(r.blob);checked.output=[output.width,output.height,r.blob.size];output.close();
  }
  return checked;
}"""


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('--fixtures',type=Path,default=Path(tempfile.gettempdir())/'nyades-raw-corpus-v1')
    args=parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(FixtureServer,directory=ROOT)) as srv,sync_playwright() as pw:
        threading.Thread(target=srv.serve_forever,daemon=True).start()
        b=pw.chromium.launch(channel='chrome')
        try:
            p=b.new_page()
            p.goto(f'http://127.0.0.1:{srv.server_port}/search-test')
            p.set_content('<input type=file>')
            results={}
            for f in fixtures(args.fixtures):
                p.locator('input').set_input_files(str(f))
                r=p.evaluate(TRIAL,f.name=='Nikon-Coolpix-P1000.NRW')
                print(json.dumps(r),flush=True)
                assert r['backend']=='magick' and r['coder']==f.suffix[1:]
                assert max(r['pw'],r['ph'])==640 and r['shades']>20
                assert abs(r['pw']/r['ph']-r['width']/r['height'])<0.015
                if 'output' in r:
                    assert r['output'][:2]==[round(r['width']/10),round(r['height']/10)] and r['output'][2]>1000
                results[f.name]=r
            assert len(results)==14
            f=args.fixtures/'Nikon-Coolpix-P1000.NRW'
            altered,erased=remove_jpeg_previews(f)
            assert len(erased)==3
            with tempfile.TemporaryDirectory() as tmp:
                modified=Path(tmp)/f.name
                modified.write_bytes(altered)
                p.locator('input').set_input_files(str(modified))
                repeated=p.evaluate(TRIAL,False)
            assert repeated['hash']==results[f.name]['hash']
            print(json.dumps({'Chrome':b.version,'files':len(results),'embeddedJPEGBytesErased':erased,'sameDevelopedPixels':True}),flush=True)
        finally:
            b.close()
            srv.shutdown()


if __name__=='__main__':
    main()
