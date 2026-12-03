"""Exercise the real video encoder, finalist verification and durable cache in Chromium."""
import functools
import json
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]


class FixtureServer(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.path == '/search-test':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.end_headers()
            self.wfile.write(b'<title>Search integration fixture</title>')
        else:
            super().do_GET()


SEARCH = """async ({frames, ceiling}) => {
    const {startSearch} = await import('/src/search/index.js');
    const {formats, inspect, encode} = await import('/src/codecs/index.js');
    const blob = await (await fetch('/assets/chromatic-motion.mp4')).blob();
    const file = new File([blob], 'chromatic-motion.mp4', {type:'video/mp4'});
    const metadata = await inspect(file);
    const actual = { sample: 0, full: 0 };
    const start = performance.now();
    const result = await startSearch({file, metadata, formats: formats.filter(f => f.id === 'h264'),
      base:{scale:50}, goal:{type:'size',value:ceiling}, sampleFrames:frames, concurrency:2, budget:6, finalists:2,
      encode: async (...args) => {
        actual[args[2].sampleFrames ? 'sample' : 'full']++;
        return encode(...args);
      }
    });
    if (!result.best) throw Error(JSON.stringify({errors:result.errors, closest:result.closest}));
    const chosen = result.best;
    const decoded = await inspect(new File([chosen.blob],'output.mp4',{type:chosen.blob.type}));
    const sample = result.candidates.find(p => p.stage === 'sample' && p.id === chosen.id);
    return { elapsed:Math.round(performance.now()-start), actual, bytes: chosen.blob.size,
      estimate:sample?.bytes ?? null, score:chosen.score, profile:chosen.profile, cached:result.candidates.filter(p=>p.cached).length,
      preview:chosen.preview?.size, decoded:{width:decoded.width,height:decoded.height,frames:decoded.frames,
        duration:decoded.duration,hasAudio:decoded.hasAudio}, sourceFrames:metadata.frames, sourceDuration:metadata.duration };
}"""


def main():
    serve = functools.partial(FixtureServer, directory=ROOT)
    with ThreadingHTTPServer(('127.0.0.1', 0), serve) as server, sync_playwright() as pw:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch()
        try:
            page = browser.new_page()
            page.goto(f'http://127.0.0.1:{server.server_port}/search-test')
            ceiling = 85_000
            for frames, reload in [(3, False), (9, False), (9, True)]:
                if reload:
                    page.reload()
                measured = page.evaluate(SEARCH, {'frames': frames, 'ceiling': ceiling})
                print(json.dumps({'chromium': browser.version, 'sampleFrames': frames, 'reload': reload, **measured}), flush=True)
                assert 0 < measured['bytes'] <= ceiling and measured['preview'] > 0
                assert measured['decoded']['frames'] == measured['sourceFrames']
                assert abs(measured['decoded']['duration'] - measured['sourceDuration']) < 0.05
                assert measured['decoded']['hasAudio'] and measured['decoded']['width'] == 256
                if reload:
                    assert measured['actual'] == {'sample': 0, 'full': 1}
                else:
                    assert measured['actual']['sample'] == 6
        finally:
            browser.close()
            server.shutdown()


if __name__ == '__main__':
    main()
