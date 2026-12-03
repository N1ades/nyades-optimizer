"""Run from any directory with Python, Pillow, Playwright and Google Chrome installed."""
import functools
import hashlib
import io
import json
import platform
import secrets
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

from PIL import Image, PngImagePlugin
from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]


class Fixture(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def parse_request(self):
        ok = super().parse_request()
        if ok:
            self.server.trace.append((self.command, self.path, int(self.headers.get('Content-Length', 0))))
        return ok

    def do_GET(self):
        if self.path != '/benchmark-fixture':
            return super().do_GET()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html')
        self.end_headers()
        self.wfile.write(b'<title>Local media fixture</title><input type="file">')


def fixture_page(browser, origin, filename):
    context = browser.new_context()
    page = context.new_page()
    page.goto(origin+'/benchmark-fixture')
    page.locator('input').set_input_files(str(ROOT/filename))
    return context, page


def network_check(browser, server, origin):
    context = browser.new_context(accept_downloads=True)
    outgoing, sockets, inputs, outputs = [], [], [], []
    context.on('request', lambda req: outgoing.append((req.method, req.url, len(req.post_data_buffer or b''))))
    page = context.new_page()
    page.on('websocket', lambda ws: sockets.append(ws.url))
    server.trace.clear()
    page.goto(origin+'/')
    name = 'private-'+secrets.token_hex(8)+'.png'
    for iteration in range(2):
        pixels = secrets.token_bytes(64*48*3)
        local = Image.frombytes('RGB', (64,48), pixels)
        mark = PngImagePlugin.PngInfo()
        mark.add_text('Private fixture',secrets.token_hex(32))
        payload = io.BytesIO()
        local.save(payload, format='PNG', pnginfo=mark, compress_level=0)
        data = payload.getvalue()
        inputs.append((len(data),hashlib.sha256(data).hexdigest()))
        page.locator('input[type=file]').set_input_files({'name':name,'mimeType':'image/png','buffer':data})
        page.locator('button[data-action=search]:enabled').wait_for(timeout=60000)
        page.locator('button[data-action=search]').click()
        link = page.locator('a[data-el=download]')
        link.wait_for(timeout=90000)
        with page.expect_download() as downloaded:
            link.click()
        output = Path(downloaded.value.path()).read_bytes()
        with Image.open(io.BytesIO(output)) as image:
            image.load()
            assert image.size==(64,48)
        outputs.append(hashlib.sha256(output).hexdigest())
    context.close()
    remote = [r for r in outgoing if urlsplit(r[1]).scheme in ('http','https')]
    outside = [r for r in remote if not r[1].startswith(origin+'/')]
    writes = [r for r in remote if r[0] not in ('GET','HEAD') or r[2]]
    static = True
    for method, url, body in server.trace:
        u = urlsplit(url)
        path = (ROOT / unquote(u.path).lstrip('/')).resolve()
        static &= method in ('GET','HEAD') and not body and not u.query and path.is_relative_to(ROOT) and (path==ROOT or path.is_file() or u.path=='/favicon.ico')
    assert inputs[0][0]==inputs[1][0] and inputs[0][1]!=inputs[1][1] and outputs[0]!=outputs[1]
    assert not outside and not writes and not sockets and static, (outside,writes,sockets,server.trace)
    return {'inputs':2,'inputBytes':inputs[0][0],'distinctOutputs':len(set(outputs)),'browserHttpRequests':len(remote),
        'serverRequests':len(server.trace),'offOriginRequests':len(outside),'requestsWithBodyOrWriteMethod':len(writes),
        'webSockets':len(sockets),'staticPaths':sorted(set(row[1] for row in server.trace))}


def main():
    result = {'platform':platform.platform()}
    handler = functools.partial(Fixture,directory=ROOT)
    with ThreadingHTTPServer(('127.0.0.1',0),handler) as server, sync_playwright() as pw:
        server.trace = []
        threading.Thread(target=server.serve_forever,daemon=True).start()
        origin = f'http://127.0.0.1:{server.server_port}'
        browser = pw.chromium.launch(channel='chrome')
        try:
            result['chrome'] = browser.version
            result['motion'] = []
            for name, fmt in [('assets/nyades-loop.png','webp-animation'),('assets/chromatic-motion.mp4','h264'),('assets/chromatic-motion.mp4','native-h264')]:
                context,page = fixture_page(browser, origin, name)
                try:
                    case = page.evaluate("""async format=>(await import('/benchmarks/measure.js')).motion(document.querySelector('input').files[0],format)""",fmt)
                    result['motion'].append(case)
                    print(fmt,json.dumps(case),flush=True)
                finally:
                    context.close()
            context,page = fixture_page(browser,origin,'src/ui/chromatic-loop.webp')
            try:
                result['still'] = page.evaluate("""async ()=>(await import('/benchmarks/measure.js')).still(document.querySelector('input').files[0])""")
                print('still',json.dumps(result['still']),flush=True)
            finally:
                context.close()
            result['network'] = network_check(browser,server,origin)
            print('network',json.dumps(result['network']),flush=True)
        finally:
            browser.close()
            server.shutdown()
    (ROOT/'benchmarks/results.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf-8')


if __name__ == '__main__':
    main()
