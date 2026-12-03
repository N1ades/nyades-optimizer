"""Exercise every WebCodecs route advertised by the installed Google Chrome."""
import base64
import functools
import json
import subprocess
import tempfile
import threading
from pathlib import Path
from http.server import ThreadingHTTPServer

from playwright.sync_api import sync_playwright
from search_browser import ROOT, FixtureServer


def main():
    with ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(FixtureServer, directory=ROOT)) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(channel='chrome', headless=True)
        try:
            page = browser.new_page()
            page.goto(f'http://127.0.0.1:{server.server_port}/search-test')
            formats = page.evaluate("""async () => {
                globalThis.native = await import('/src/native/video.js');
                const blob = await (await fetch('/assets/chromatic-motion.mp4')).blob();
                globalThis.file = new File([blob],'demo.mp4',{type:'video/mp4'});
                globalThis.meta = await (await import('/src/codecs/index.js')).inspect(file);
                return (await native.availableNativeFormats(meta,file)).map(f=>f.id);
            }""")
            print(json.dumps({'chrome': browser.version, 'formats': formats}), flush=True)
            assert formats, 'No encodable native routes on this host'
            for name in formats:
                for count in [3, 0]:
                    result = page.evaluate("""async ({name,count}) => {
                        const p = {format:name,scale:50,fps:0,quality:65};
                        const r = await native.encodeNative(file,p,{metadata:meta,sampleFrames:count||undefined});
                        const data = await new Promise(resolve => {const rd=new FileReader(); rd.onload=()=>resolve(rd.result.split(',')[1]);rd.readAsDataURL(r.blob);});
                        return {name,count,bytes:r.blob.size,estimated:r.estimatedBytes,score:r.score,frames:r.encodedFrames,
                          duration:r.duration,audio:r.metadata.hasAudio,poster:r.preview.size,sampled:r.sampled,data};
                    }""", {'name': name, 'count': count})
                    encoded = base64.b64decode(result.pop('data'))
                    with tempfile.TemporaryDirectory() as tmp:
                        path = Path(tmp) / 'encoded'
                        path.write_bytes(encoded)
                        probe = subprocess.check_output(['ffprobe','-v','error','-count_frames','-show_entries',
                            'stream=codec_name,codec_type,width,height,nb_read_frames','-of','json',str(path)])
                    streams = json.loads(probe)['streams']
                    print(json.dumps({**result, 'streams':streams}), flush=True)
                    vid = next(s for s in streams if s['codec_type']=='video')
                    assert vid['width'] == 256 and vid['height'] == 144
                    assert int(vid['nb_read_frames']) == (count or 72)
                    assert result['sampled'] == bool(count) and result['poster'] > 0
                    assert result['score'] > 50 and result['estimated'] > 0
                    if not count:
                        assert any(s['codec_type']=='audio' for s in streams)
                        assert abs(result['duration'] - 3) < 0.06
            controls = page.evaluate("""async name=>{
                const controller=new AbortController();
                let canceled=false;
                try {
                    await native.encodeNative(file,{format:name,scale:50},{metadata:meta,signal:controller.signal,
                      onProgress:()=>controller.abort()});
                } catch(e) {canceled=e.name==='AbortError';}
                const outputs=[];
                for(const quality of [25,90]){
                    const r=await native.encodeNative(file,{format:name,scale:50,fps:12,quality,
                      rateControl:'variable',keyInterval:8},{metadata:meta});
                    outputs.push({bytes:r.blob.size,frames:r.encodedFrames,audio:r.metadata.hasAudio});
                }
                return {canceled,outputs};
            }""",'native-h264' if 'native-h264' in formats else formats[0])
            print(json.dumps(controls),flush=True)
            assert controls['canceled']
            lower,higher = controls['outputs']
            assert lower['audio'] and higher['audio'] and lower['frames']==higher['frames']==36
            assert lower['bytes'] < higher['bytes']
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    main()
