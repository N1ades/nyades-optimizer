"""Verify actual local artwork conversion using independently produced drawings."""
import argparse
import base64
import functools
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import tempfile
import shutil
import subprocess
from urllib.parse import urlparse
import threading
import urllib.request
from http.server import ThreadingHTTPServer
from PIL import Image,ImageChops,ImageStat
from playwright.sync_api import sync_playwright
from ui_smoke import QuietHandler, ROOT

LO='https://raw.githubusercontent.com/LibreOffice/core/adc1b2e5c0f9e4d43c31926e5a6b91e7e7b29014/emfio/qa/cppunit/'
NPM='https://raw.githubusercontent.com/npm/logos/cc343d8c50139f645d165aedfe4d375240599fd1/npm%20logo/classic/npm-2009-logo.ai'
FIXTURES={
    'TestFillRegion.emf':(LO+'emf/data/TestFillRegion.emf','8bbaf56669e6d1d8352ff320ab57c5b9dbba52e483d7e8abb42c6537175403a0'),
    'TestAngleArc.emf':(LO+'emf/data/TestAngleArc.emf','99b7ff6a97680829e316d7d11a7e17561a2e293147fdbbeaef109b756be35143'),
    'TestDrawLine.emf':(LO+'emf/data/TestDrawLine.emf','2a23a0f5105bfdb9fa1e489a206981eab37bdb301669808eec4dc4bf55c79570'),
    'TestLineTo.wmf':(LO+'wmf/data/TestLineTo.wmf','e173024874e5e6ca7c309abd96f995dede184edd992c0980823d94014f3c4c44'),
    'TestHatchBkMode.wmf':(LO+'wmf/data/TestHatchBkMode.wmf','e9bd2ff113792e3f93276b647ffbc93ddcef86d7348256989e3f4eb4331cc3f4'),
    'npm-2009-logo.ai':(NPM,'382302fa235be3c149678339d09229aa42f8fb78afe80c052e49571ad8dd5c5d')
}

def get_fixtures(folder):
    folder.mkdir(exist_ok=True,parents=True)
    data={}
    for name,(url,digest) in FIXTURES.items():
        path=folder/name
        if not path.exists():
            path.write_bytes(urllib.request.urlopen(url).read())
        content=path.read_bytes()
        assert hashlib.sha256(content).hexdigest()==digest, name
        data[name]=content
    data['arc.emz']=gzip.compress(data['TestAngleArc.emf'])
    data['line.wmz']=gzip.compress(data['TestLineTo.wmf'])
    pages=io.BytesIO()
    a=Image.new('RGB',(72,36),'red');b=Image.new('RGB',(72,36),'lime')
    a.save(pages,format='PDF',save_all=True,append_images=[b],resolution=72)
    data['two-pages.pdf']=pages.getvalue()
    return data

def test_artwork(folder,public_url=None):
    fixtures=get_fixtures(folder)
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(QuietHandler,directory=ROOT))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as runtime:
            exe=Path(os.environ.get('PROGRAMFILES',''))/'Google/Chrome/Application/chrome.exe'
            browser=runtime.chromium.launch(headless=True,**({'executable_path':str(exe)} if exe.is_file() else {}))
            page=browser.new_page(); remote=[]
            address=public_url or f'http://127.0.0.1:{server.server_port}/'
            origin=urlparse(address).netloc
            page.on('request',lambda r: remote.append(r.url) if (r.url.startswith(('http://','https://')) and urlparse(r.url).netloc!=origin) or r.method!='GET' else None)
            page.goto(address)
            rows={}
            for name,data in fixtures.items():
                result=page.evaluate("""async ([name,base64])=>{
                    const {isArtwork,importArtwork}=await import('./src/artwork.js')
                    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0)),src=new File([bytes],name)
                    if(!isArtwork(src))throw Error('Unrecognized '+name)
                    const {file,note,pages}=await importArtwork(src)
                    let blob=file;
                    if(file.type==='image/svg+xml'){
                        const {inspectVector,previewVector}=await import('./src/vector.js')
                        blob=await previewVector(file,await inspectVector(file),{maxEdge:640})
                    }
                    const bmp=await createImageBitmap(blob)
                    const ratio=Math.min(1,640/Math.max(bmp.width,bmp.height))
                    const canvas=new OffscreenCanvas(Math.ceil(bmp.width*ratio),Math.ceil(bmp.height*ratio)),ctx=canvas.getContext('2d')
                    ctx.drawImage(bmp,0,0,canvas.width,canvas.height)
                    const p=ctx.getImageData(0,0,canvas.width,canvas.height).data
                    let ink=0;for(let i=0;i<p.length;i+=4)if(p[i+3]>16&&Math.min(p[i],p[i+1],p[i+2])<226)ink++
                    const mid=ctx.getImageData(Math.floor(canvas.width/2),Math.floor(canvas.height/2),1,1).data
                    return {name:file.name,mime:file.type,bytes:file.size,note,pages,size:[bmp.width,bmp.height],ink,mid:[...mid]}
                }""",[name,base64.b64encode(data).decode()])
                print(name,json.dumps(result),flush=True)
                assert result['ink']>0,name
                rows[name]=result
            assert rows['arc.emz']['size']==rows['TestAngleArc.emf']['size'] and rows['arc.emz']['ink']==rows['TestAngleArc.emf']['ink']
            assert rows['line.wmz']['size']==rows['TestLineTo.wmf']['size'] and rows['line.wmz']['ink']==rows['TestLineTo.wmf']['ink']
            assert rows['TestFillRegion.emf']['mime']=='image/svg+xml' and rows['TestLineTo.wmf']['mime']=='image/svg+xml'
            assert rows['two-pages.pdf']['pages']==2 and rows['two-pages.pdf']['size']==[96,48]
            assert rows['two-pages.pdf']['mid'][0]>235 and rows['two-pages.pdf']['mid'][1]<20
            assert rows['npm-2009-logo.ai']['pages']>=1 and rows['npm-2009-logo.ai']['mime']=='image/png'
            # Reopen a third-party WMF and a true AI through the ordinary picker.
            # Verify their on-screen conversion notes, export choices and downloaded vector/bitmap data.
            for name in ['TestLineTo.wmf','npm-2009-logo.ai']:
                page.locator('input[type=file]').set_input_files({'name':name,'mimeType':'application/octet-stream','buffer':fixtures[name]})
                page.get_by_text(name,exact=True).wait_for()
                page.locator('.import-note').wait_for()
                note=page.locator('.import-note').inner_text()
                assert ('SVG' in note if name.endswith('.wmf') else 'Page 1 of 1' in note)
                page.locator('.expert summary').click()
                fmt='svgz' if name.endswith('.wmf') else 'png'
                page.locator('[data-el=editFormat]').select_option(fmt)
                page.locator('[data-action=manual]').click()
                page.wait_for_function("() => document.querySelector('a[download]') || document.querySelector('[data-el=error]')?.innerText.trim()",timeout=30000)
                assert page.locator('a[download]').count(),(name,page.locator('[data-el=error]').inner_text())
                with page.expect_download() as downloading:
                    page.locator('a[download]').click(timeout=60000)
                output=downloading.value
                with tempfile.TemporaryDirectory() as temp:
                    path=Path(temp)/output.suggested_filename
                    output.save_as(path)
                    if fmt=='svgz': assert b'<svg' in gzip.decompress(path.read_bytes())
                    else:
                        with Image.open(path) as im:
                            assert im.size==(1008,420) and im.format=='PNG'
                            if shutil.which('pdftoppm'):
                                ref=Path(temp)/'poppler'
                                subprocess.run(['pdftoppm','-r','96','-f','1','-l','1','-singlefile','-png',str(folder/name),str(ref)],check=True,capture_output=True)
                                with Image.open(ref.with_suffix('.png')) as reference:
                                    bg=Image.new('RGBA',im.size,'white')
                                    bg.alpha_composite(im.convert('RGBA'))
                                    left=bg.convert('RGB').resize((252,105),Image.Resampling.LANCZOS)
                                    right=reference.convert('RGB').resize((252,105),Image.Resampling.LANCZOS)
                                    mae=sum(ImageStat.Stat(ImageChops.difference(left,right)).mean)/3
                                    rows[name]['popplerMeanAbsoluteRgbError']=round(mae,3)
                                    assert mae<3,mae
                    rows[name]['uiExport']={'filename':path.name,'bytes':path.stat().st_size}
                page.locator('.expert summary').click()
            page.locator('[data-el=language]').select_option('ru')
            assert '96 dpi' in page.locator('.import-note').inner_text() and page.locator('.import-note').inner_text()[0] != 'P'
            assert not remote,remote
            (folder/'results.json').write_text(json.dumps(rows,indent=2),encoding='utf-8')
            browser.close()
    finally:
        server.shutdown();server.server_close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--fixtures',type=Path,default=Path(tempfile.gettempdir())/'nyades-workbench-art')
    parser.add_argument('--url')
    args=parser.parse_args()
    test_artwork(args.fixtures,args.url)
