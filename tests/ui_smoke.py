"""Exercise the browser workbench with deterministic measurements supplied by a test controller."""
import argparse
import functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
import re
from pathlib import Path
import tempfile
import threading

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
CONTROLLER = """
import { createWorkbench } from './ui/workbench.js';
import { formats } from './codecs/formats.js';
const art='./src/ui/chromatic-loop.webp';
const stills=formats.filter(f=>f.kind==='still');
const src={name:'Chromatic loop.webp',url:art,mime:'image/webp',kind:'still',width:1160,height:520,bytes:78292};
window.events=[];
const metrics=[
  {id:'sample1',bytes:16800,score:94.254,profile:{format:'webp',quality:70,scale:100},stage:'sample'},
  {id:'full2',bytes:25900,score:96.151,profile:{format:'avif',quality:79,scale:89},stage:'full'},
];
const output={url:art,mime:'image/webp',kind:'still'};
function open(file=src){
  ui.setSource(file);ui.setInitialBudget(file.bytes);
  ui.setFormats(stills);
}
function report(name,value){events.push({name,value})}
const ui=window.ui=createWorkbench(document.querySelector('#app'),{
  onFile(file){report('file',file.name);open({...src,name:file.name})},
  onDemo(type){report('demo',type);open()},
  onSearch(s){report('search',s);ui.setProgress({state:'searching',completed:1,total:2});ui.setPoints(metrics,'sample1');ui.setPreview({...output,sampled:true})},
  onStop(){report('stop');ui.setProgress({state:'paused'})},
  onPoint(id){report('point',id);if(window.holdPreview)return;ui.setPreview(output);if(id==='full2')ui.setDownload({url:art,name:'chromatic-loop.webp'})},
  onExport(id){report('export',id);ui.setPreview(output);ui.setDownload({url:art,name:'chromatic-loop.webp'})},
  onSettings(s){report('settings',s)}, onManual(s){report('manual',s)}, onSample(index){report('frame',index)}
});
ui.setInventory(formats);ui.setImportInventory([{id:'psd',label:'Photoshop document',kind:'still',ext:'psd'}])
"""

class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def test_workbench(capture_dir=None):
    handler = functools.partial(QuietHandler, directory=ROOT)
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as runtime:
            kwargs = {}
            installed = Path(os.environ.get("PROGRAMFILES", "")) / "Google/Chrome/Application/chrome.exe"
            if installed.is_file():
                kwargs["executable_path"] = str(installed)
            browser = runtime.chromium.launch(headless=True, **kwargs)
            page = browser.new_page(viewport={"width": 1365, "height": 900}, locale="en-US")
            errors = []
            page.on("pageerror", lambda exc: errors.append(str(exc)))
            page.route("**/src/main.js", lambda route: route.fulfill(content_type="text/javascript", body=CONTROLLER))
            page.goto(f"http://127.0.0.1:{server.server_port}")
            by = page.get_by_role
            expect(by("button", name="Compress file")).to_be_hidden()
            expect(by("heading", name="Make your file smaller")).to_be_visible()
            if capture_dir:
                page.screenshot(path=capture_dir / "desktop-initial.png")
            by("button", name="Codec library").click()
            expect(by("dialog").get_by_text("JPEG XL")).to_be_visible()
            by("button",name="Import",exact=True).click()
            expect(by("dialog").get_by_text("Photoshop document")).to_be_visible()
            search=by("searchbox",name="Find a format or extension")
            search_y=search.bounding_box()["y"]
            search.fill(".PSD")
            expect(by("dialog").get_by_text("Photoshop document")).to_be_visible()
            search.fill("missing-format")
            expect(by("dialog").get_by_text("Photoshop document")).to_be_hidden()
            expect(by("dialog").get_by_role("status")).to_be_visible()
            assert abs(search.bounding_box()["y"]-search_y)<1
            search.fill("")
            expect(by("dialog").get_by_text("Photoshop document")).to_be_visible()
            assert by("link",name="Tested formats").get_attribute("href")=="https://github.com/N1ades/nyades-optimizer/blob/main/docs/FORMATS.md"
            page.keyboard.press("Escape")
            expect(by("dialog")).to_have_count(0)
            by("button", name="Image", exact=True).click()
            expect(by("img", name="Original preview")).to_be_visible()
            by("button",name="Compression settings").click()
            assert page.evaluate("ui.getSettings().goal.targetBytes")==78291
            size_slider=page.get_by_label("Adjust size limit")
            size_slider.fill("5")
            assert page.evaluate("ui.getSettings().goal.targetBytes")==100000
            assert page.evaluate("events.at(-1).name")=="settings"
            page.evaluate("ui.setInitialBudget(500)")
            assert page.evaluate("ui.getSettings().goal.targetBytes")==100000
            assert page.evaluate("ui.getSettings().locks.scale && ui.getSettings().locks.fps")
            by("radio", name="Similarity").locator("..").click()
            page.get_by_label("Minimum similarity", exact=True).first.fill("93.2")
            by("button", name="Compress file").click()
            expect(by("button", name="Pause search")).to_be_enabled()
            by("button", name="Pause search").click()
            expect(by("button", name="Resume search")).to_be_enabled()
            assert abs(page.evaluate("events.find(e=>e.name==='search').value.goal.targetSimilarity")-.932)<1e-10
            page.get_by_label("Comparison view").select_option("swipe")
            page.get_by_label("Comparison divider").fill("73")
            assert page.locator(".stage").evaluate("n=>n.style.getPropertyValue('--wipe')")=="73%"
            page.get_by_label("Comparison view").select_option("split")
            expect(page.locator(".view-pane.side")).to_have_count(2)
            page.get_by_label("Preview zoom").select_option("1")
            assert page.locator(".comparison-plane").first.bounding_box()["width"] == 1160
            by("button", name="Expand preview").click()
            expect(page.locator(".preview-panel")).to_have_class(re.compile("expanded"))
            assert page.locator(".stage").bounding_box()["height"]>page.viewport_size["height"]*.6
            page.keyboard.press("Escape")
            expect(page.locator('.tradeoff')).to_be_hidden()
            page.locator('.result-options > summary').click()
            dot=page.locator('.plot-point[tabindex="0"]')
            dot.focus();page.keyboard.press('End');page.keyboard.press('Enter')
            assert page.evaluate("events.filter(e=>e.name==='point').at(-1).value")=="full2"
            with page.expect_download() as downloaded:
                by("link",name="Download file").click()
            assert downloaded.value.suggested_filename == "chromatic-loop.webp"
            assert page.locator(".current-result").bounding_box()["y"]<page.locator(".tradeoff").bounding_box()["y"]
            save=Path(tempfile.gettempdir())/"nyades-ui-download-test.webp"
            downloaded.value.save_as(save)
            assert save.read_bytes() == (ROOT/"src/ui/chromatic-loop.webp").read_bytes()
            save.unlink(missing_ok=True)
            page.get_by_label("Preview zoom").select_option("fit")
            page.get_by_label("Comparison view").select_option("swipe")
            if capture_dir:
                page.screenshot(path=capture_dir/"desktop-comparison.png",full_page=True)
            page.get_by_text("Advanced settings",exact=True).click()
            assert page.evaluate("ui.getSettings().concurrency")==0
            page.locator('[data-for-field=concurrency]').fill('2')
            assert page.evaluate("ui.getSettings().concurrency")==2
            assert not page.evaluate("ui.getSettings().continuous")
            page.get_by_label("Keep refining until stopped").check()
            assert page.evaluate("ui.getSettings().continuous")
            page.get_by_label("Format",exact=True).select_option("jpeg")
            page.get_by_label("Chroma sampling",exact=True).select_option("4:4:4")
            page.get_by_label("Quality · slider").fill("72")
            assert page.evaluate("ui.getSettings().baseByFormat.jpeg.quality")==72
            by("button",name="Encode these settings").click()
            assert page.evaluate("events.find(e=>e.name==='manual').value.profile.chroma")=="4:4:4"
            assert page.evaluate("ui.getSettings().profile.scale")==89
            page.get_by_label("Interface language").select_option("ru")
            expect(by("heading",name="Сжатие файлов")).to_be_visible()
            page.locator('input[type=file]').set_input_files({"name":"unusual.xyz","mimeType":"application/octet-stream","buffer":b"test"})
            expect(page.get_by_text("unusual.xyz",exact=True)).to_be_visible()
            page.evaluate("ui.setSource(null);ui.setFormats([])")
            page.set_viewport_size({"width":390,"height":844})
            expect(by("heading",name="Уменьшите размер файла")).to_be_visible()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            if capture_dir:
                page.screenshot(path=capture_dir/"mobile-initial.png",full_page=True)
            page.locator('[data-el=language]').select_option("en")
            page.evaluate("""()=>{
                window.holdPreview=true;
                const src={url:'./assets/chromatic-motion.mp4',name:'motion.mp4',kind:'video',mime:'video/mp4',width:512,height:288,duration:3,bytes:100299}
                ui.setSource(src);ui.setPoints(['p1','p2','p3'].map((id,i)=>({id,bytes:10+i,score:95+i,profile:{format:'h264'},stage:'full'})),'p1');
                ui.setPreview(src);ui.setDownload({url:src.url,name:'previous.mp4'});
                window.playingOutput=document.querySelector('video[data-media=output]');
            }""")
            page.get_by_role('button',name='Play',exact=True).click()
            page.wait_for_function('playingOutput.currentTime>.15 && !playingOutput.paused')
            by("button",name="Expand preview").click()
            assert page.evaluate("document.querySelector('[data-media=output]')===playingOutput && !playingOutput.paused")
            page.keyboard.press("Escape")
            page.evaluate("""()=>{window.before=playingOutput.currentTime;ui.setSelected('p2');ui.setProgress({state:'searching'});}""")
            page.locator('.result-options > summary').click()
            page.locator('tbody button').nth(2).click()
            page.wait_for_function('playingOutput.currentTime>before+.1')
            assert page.evaluate("document.querySelector('[data-media=output]')===playingOutput && !playingOutput.paused")
            expect(page.locator('.view-caption.right')).to_have_text('Previous result')
            expect(page.locator('[download]')).to_have_count(0)
            page.evaluate("""()=>ui.setPreview({url:'./assets/chromatic-motion.mp4?next',mime:'video/mp4',kind:'video'})""")
            page.wait_for_function("document.querySelector('video[data-media=output]')!==playingOutput && document.querySelector('video[data-media=output]').currentTime>before && !document.querySelector('video[data-media=output]').paused")
            expect(page.locator('.view-caption.right')).to_have_text('After')
            assert not errors, errors
            browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--captures",type=Path)
    args=parser.parse_args()
    if args.captures:
        args.captures.mkdir(parents=True,exist_ok=True)
    test_workbench(args.captures)
    print("Workbench browser checks passed.")
