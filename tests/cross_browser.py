"""Run an end-to-end search and validate its actual download in three browser engines."""
import argparse
import io
import json
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

def run(name, browser, url):
    page=browser.new_page(locale='en-US',viewport={'width':1050,'height':800},accept_downloads=True)
    page.set_default_timeout(90000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url)
    page.locator('[data-demo=still]').click()
    page.locator('.file-summary').wait_for()
    page.locator('[data-action=all-formats]').click()
    if page.locator('[data-format]:checked').count():page.locator('[data-action=all-formats]').click()
    item=page.locator('[data-format=mozjpeg]')
    if not item.count():page.locator('[data-action=more-formats]').click()
    item.locator('..').click()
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

if __name__=='__main__':
    args=argparse.ArgumentParser()
    args.add_argument('--url',default='http://127.0.0.1:4177')
    args.add_argument('--engines',nargs='+',default=['chrome','firefox','webkit'])
    args.add_argument('--report',type=Path)
    opt=args.parse_args()
    outcomes=[]
    with sync_playwright() as pw:
        for name in opt.engines:
            engine=pw.chromium if name=='chrome' else getattr(pw,name)
            browser=engine.launch(**({'channel':'chrome'} if name=='chrome' else {}))
            try:
                item=run(name,browser,opt.url);outcomes.append(item);print(item,flush=True)
            finally:browser.close()
    if opt.report:opt.report.write_text(json.dumps(outcomes,indent=2)+'\n','utf-8')
