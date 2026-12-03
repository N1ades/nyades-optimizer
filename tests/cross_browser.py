"""Run an end-to-end search and validate its actual download in three browser engines."""
import argparse
import io
import json
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright

def choose_format(page,codec):
    page.locator('[data-action=entry-target]').click()
    if page.locator('[data-action=stop]').is_visible():page.locator('[data-action=stop]').click()
    page.locator(".format-disclosure:not([open]) > summary").click()
    page.locator('[data-action=all-formats]').click()
    if page.locator('[data-format]:checked').count():page.locator('[data-action=all-formats]').click()
    item=page.locator('[data-format='+codec+']')
    if not item.count():page.locator('[data-action=more-formats]').click()
    item.locator('..').click()

def run(name, browser, url):
    page=browser.new_page(locale='en-US',viewport={'width':1050,'height':800},accept_downloads=True)
    page.set_default_timeout(90000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url)
    page.locator('[data-demo=still]').click()
    page.locator('.file-summary').wait_for()
    choose_format(page,'mozjpeg')
    page.locator('[data-el=unit]').select_option('KB')
    page.locator('[data-el=size]').fill('50')
    page.locator('[data-action=search]').click()
    link=page.locator('a[download]')
    link.wait_for(timeout=150000)
    with page.expect_download() as downloaded:link.click()
    stream=downloaded.value.path().read_bytes()
    with Image.open(io.BytesIO(stream)) as image:
        image.load();assert image.format=='JPEG' and image.size==(1160,520)
    assert 0<len(stream)<=50000
    assert not errors,errors
    result=dict(engine=name,version=browser.version,bytes=len(stream),width=1160,height=520)
    page.close();return result

def run_motion(browser,url):
    frames=[]
    delays=[70,80,40,120,100,60]*2
    for i in range(len(delays)):
        im=Image.new('RGBA',(96,64),(10,32,28,255))
        ImageDraw.Draw(im).ellipse((i*5,12,i*5+23,37),fill=(160+i*7,60,130,255))
        frames.append(im)
    data=io.BytesIO()
    frames[0].save(data,format='PNG',save_all=True,append_images=frames[1:],duration=delays,loop=0)
    page=browser.new_page(locale='en-US',accept_downloads=True)
    page.set_default_timeout(60000)
    try:
        page.goto(url)
        page.locator('input[type=file]').set_input_files({'name':'variable-timing.png','mimeType':'image/apng','buffer':data.getvalue()})
        page.locator('.file-summary').wait_for()
        choose_format(page,'webp-animation')
        page.locator('[data-el=unit]').select_option('KB')
        page.locator('[data-el=size]').fill('50')
        page.locator('[data-action=search]').click()
        link=page.locator('a[download]')
        page.locator('a[download], [data-el=error]:not([hidden])').first.wait_for()
        if not link.is_visible():
            raise AssertionError(page.locator('[data-el=error]').inner_text())
        with page.expect_download() as downloaded:link.click()
        encoded=downloaded.value.path().read_bytes()
        with Image.open(io.BytesIO(encoded)) as result:
            assert result.format=='WEBP' and result.n_frames==12 and result.size==(96,64)
            actual=[]
            for i in range(result.n_frames):
                result.seek(i);result.load();actual.append(result.info['duration'])
        assert actual==delays,actual
        return {'format':'webp-animation','bytes':len(encoded),'frames':len(actual),'durationMs':sum(actual)}
    finally:
        page.close()

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--url',default='http://127.0.0.1:4177')
    args.add_argument('--engines',nargs='+',default=['chrome','firefox','webkit'])
    args.add_argument('--report',type=Path)
    args.add_argument('--motion',action='store_true',help='Also search, export and reopen a variable-timing animation')
    opt=args.parse_args()
    outcomes=[]
    with sync_playwright() as pw:
        for name in opt.engines:
            engine=pw.chromium if name=='chrome' else getattr(pw,name)
            browser=engine.launch(**({'channel':'chrome'} if name=='chrome' else {}))
            try:
                item=run(name,browser,opt.url)
                if opt.motion:item['motion']=run_motion(browser,opt.url)
                outcomes.append(item);print(item,flush=True)
            finally:browser.close()
    if opt.report:opt.report.write_text(json.dumps(outcomes,indent=2)+'\n','utf-8')
