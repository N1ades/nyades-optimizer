"""Use the published entry points to change themes and compress a sample as a new visitor."""
import argparse
import tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

parser=argparse.ArgumentParser()
parser.add_argument('--url',default='http://127.0.0.1:4177/')
parser.add_argument('--capture',type=Path,default=Path(tempfile.gettempdir())/'compressor-first-visit')
args=parser.parse_args()
args.capture.mkdir(exist_ok=True,parents=True)
with sync_playwright() as pw:
    for engine in ('chromium','firefox','webkit'):
        browser=getattr(pw,engine).launch(**({'channel':'chrome'} if engine=='chromium' else {}))
        page=browser.new_page(locale='ru',color_scheme='dark',viewport={'width':1280,'height':820},accept_downloads=True)
        page.goto(args.url)
        expect(page.get_by_role('heading',name='Сжатие файлов')).to_be_visible()
        expect(page.locator('.brand')).to_have_count(0)
        assert page.title()=='Сжатие файлов'
        page.locator('.quick-guide summary').click()
        expect(page.locator('.quick-guide li')).to_have_count(3)
        page.locator('.quick-guide summary').click()
        def menu(key):
            page.locator('[data-el='+key+']').click()
            expect(page.get_by_role('listbox')).to_be_visible()
        def color():return page.locator('html').evaluate('n=>getComputedStyle(n).backgroundColor')
        bg=color()
        menu('theme')
        page.get_by_role('listbox').get_by_role('option',name='Светлая',exact=True).click()
        assert color()!=bg
        page.reload()
        expect(page.locator('[data-el=theme]')).to_have_value('light')
        if engine=='chromium':page.screenshot(path=args.capture/'light.png')
        menu('theme')
        page.get_by_role('listbox').get_by_role('option',name='Системная',exact=True).click()
        assert color()==bg
        page.emulate_media(color_scheme='light')
        assert color()!=bg
        menu('theme')
        page.get_by_role('listbox').get_by_role('option',name='Тёмная',exact=True).click()
        assert color()==bg
        menu('language')
        if engine=='chromium':page.screenshot(path=args.capture/'language.png')
        page.keyboard.press('Escape')
        menu('unit')
        page.get_by_role('listbox').get_by_role('option',name='KB',exact=True).click()
        expect(page.locator('[data-el=unit]')).to_have_value('KB')
        if engine=='chromium':
            page.set_viewport_size({'width':390,'height':844})
            menu('unit')
            page.screenshot(path=args.capture/'mobile-units.png')
            page.keyboard.press('Escape')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.locator('[data-demo=still]').click()
            page.locator('.file-summary').wait_for()
            page.locator('[data-el=size]').fill('60')
            page.get_by_role('button',name='Сжать файл',exact=True).click()
            link=page.get_by_role('link',name='Скачать файл',exact=True)
            expect(link).to_be_visible(timeout=160000)
            with page.expect_download() as downloaded:link.click()
            size=downloaded.value.path().stat().st_size
            assert 0<size<=60000
            print('Downloaded',downloaded.value.suggested_filename,size,flush=True)
        print(engine,'theme and menus passed',flush=True)
        browser.close()
