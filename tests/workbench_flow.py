"""Exercise the shipped application with demo media and inspect its actual downloads."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
from time import perf_counter
from PIL import Image
from playwright.sync_api import expect, sync_playwright


def run(url, evidence):
    evidence.mkdir(parents=True,exist_ok=True)
    stats={}
    with sync_playwright() as runtime:
        exe=Path(os.environ.get("PROGRAMFILES",""))/"Google/Chrome/Application/chrome.exe"
        browser=runtime.chromium.launch(headless=True,**({"executable_path":str(exe)} if exe.is_file() else {}))
        page=browser.new_page(viewport={"width":1365,"height":920},locale="en-US",accept_downloads=True)
        page.set_default_timeout(45000)
        failures=[]
        page.on("pageerror",lambda e: failures.append(str(e)))
        uploads=[]
        page.on("request",lambda req:uploads.append((req.method,req.url)) if req.method not in ["GET","HEAD"] else None)
        def select_only(codec):
            page.locator('[data-action=entry-target]').click()
            if page.locator('[data-action=stop]').is_visible():
                page.locator('[data-action=stop]').click()
            page.locator(".format-disclosure:not([open]) > summary").click()
            page.locator('[data-action=all-formats]').click()
            # A partial previous selection becomes "all"; a second click clears it.
            if page.locator('[data-format]:checked').count():
                page.locator('[data-action=all-formats]').click()
            target=page.locator('[data-format="'+codec+'"]')
            if not target.count():
                page.locator('[data-action=more-formats]').click()
            target.locator('..').click()
        def demo(kind):
            page.goto(url)
            page.locator('[data-demo="'+kind+'"]').click()
            page.locator('.file-summary').wait_for()
        def complete():
            page.wait_for_function("""() => document.querySelector('[data-el=progress]')?.textContent.includes('complete') || document.querySelector('[data-el=progress]')?.textContent.includes('завершён')""",timeout=180000)
            page.locator('a[download]').wait_for(timeout=45000)
        def download():
            with page.expect_download() as downloaded:
                page.locator('a[download]').click()
            item=downloaded.value
            location=evidence/item.suggested_filename
            item.save_as(location); return location
        demo('still')
        assert page.locator('.file-summary').inner_text().endswith('B')
        select_only('webp')
        page.locator('[data-el=unit]').select_option('KB')
        page.locator('[data-el=size]').fill('60')
        start=perf_counter()
        page.locator('[data-action=search]').click()
        complete()
        stats['stillSeconds']=round(perf_counter()-start,2)
        stats['stillCount']=int(page.locator('[data-el=count]').inner_text())
        stats['stillFrontiers']=page.locator('.frontier-curves polyline').count()
        still=download()
        still_bytes=still.read_bytes()
        with Image.open(still) as image:
            image.load(); stats['still']=[image.format,image.size,still.stat().st_size]
        assert stats['still'][0]=='WEBP' and stats['still'][1]==(1160,520) and stats['still'][2]<=60000
        page.locator('[data-el=view]').select_option('split')
        page.locator('[data-el=zoom]').select_option('1')
        assert page.locator('.comparison-plane').first.bounding_box()['width']==1160
        page.locator('[data-el=zoom]').select_option('fit')
        page.locator('[data-el=view]').select_option('swipe')
        page.locator('[data-el=wipe]').fill('27')
        expect(page.locator('.stage')).to_have_css('--wipe','27%')
        # Opening a measured curve point restores its profile for manual adjustment.
        expect(page.get_by_role('heading',name='Recommended file')).to_be_visible()
        expect(page.locator('.tradeoff')).to_be_hidden()
        page.locator('.result-options > summary').click()
        expect(page.locator('.choice-reason')).to_contain_text('60 KB')
        rows=page.locator('tbody button')
        rows.nth(min(1,rows.count()-1)).click()
        page.locator('a[download]').wait_for(timeout=60000)
        page.locator('.expert summary').click()
        assert page.locator('[data-el=editFormat]').input_value()=='webp'
        stats['selectedQuality']=page.locator('[data-param=quality]').input_value()
        page.locator('.expert summary').click()
        expect(page.get_by_role('heading',name='Selected version')).to_be_visible()
        page.get_by_role('button',name='Use recommended file').click()
        expect(page.get_by_role('heading',name='Recommended file')).to_be_visible(timeout=60000)
        assert download().read_bytes()==still_bytes
        page.locator('[value=similarity][name=goal-mode]').locator('..').click()
        page.locator('[data-el=simRange]').fill('92')
        # Goal changes re-rank immediately and trigger a debounced cache-backed search.
        page.wait_for_timeout(650)
        complete()
        stats['similarityRows']=page.locator('tbody tr').count()
        stats['similaritySelected']=page.locator('.current-result').inner_text()
        expect(page.locator('.choice-reason')).to_contain_text('at least 92%')
        assert float(page.locator('tr.is-selected td').nth(2).inner_text().rstrip('%'))>=92
        page.screenshot(path=evidence/'desktop-live.png',full_page=True)
        demo('video')
        select_only('h264')
        page.locator('[data-el=language]').select_option('ru')
        page.set_viewport_size({"width":390,"height":844})
        expect(page.get_by_role('heading',name='Сжатие файлов')).to_be_visible()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        page.locator('.expert summary').click()
        page.locator('[data-for-field=sampleCount]').fill('3')
        page.locator('.expert summary').click()
        page.locator('[data-action=search]').click()
        stop=page.locator('[data-action=stop]')
        stop.wait_for();stop.click()
        expect(page.locator('[data-el=progress]')).to_contain_text('приостановлен')
        page.locator('[data-action=search]').click()
        complete()
        video=download()
        streams=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=codec_name,codec_type,width,height,nb_frames,duration','-of','json',str(video)],text=True))['streams']
        stats['video']={'bytes':video.stat().st_size,'streams':streams,'count':int(page.locator('[data-el=count]').inner_text())}
        assert any(s['codec_name']=='h264' and int(s['nb_frames'])>1 for s in streams)
        assert any(s['codec_type']=='audio' for s in streams)
        page.locator('.sample-list button').nth(1).click()
        expect(page.locator('[data-media=output]')).to_be_visible(timeout=60000)
        page.wait_for_function("() => document.querySelector('[data-media=source]')?.naturalWidth===512 && document.querySelector('[data-media=output]')?.naturalWidth===512",timeout=45000)
        stats['frameWidths']=page.locator('[data-media]').evaluate_all("(nodes)=>nodes.map(n=>n.naturalWidth)")
        stats['sampleFrameCaption']=page.locator('.view-caption.right').inner_text()
        page.screenshot(path=evidence/'mobile-live.png',full_page=True)
        assert not uploads,uploads
        assert not failures,failures
        stats['browser']=browser.version
        stats['uploads']=uploads;stats['pageErrors']=failures
        browser.close()
    print(json.dumps(stats,indent=2))
    (evidence/'metrics.json').write_text(json.dumps(stats,ensure_ascii=False,indent=2),encoding='utf-8')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--url',default='http://127.0.0.1:4177')
    parser.add_argument('--evidence',type=Path,default=Path(tempfile.gettempdir())/'nyades-workbench-live')
    args=parser.parse_args()
    run(args.url,args.evidence)
