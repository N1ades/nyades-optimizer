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
        target_toggle=page.get_by_role('button',name='Заранее задать размер или качество')
        expect(page.locator('.settings-body')).to_be_hidden()
        with page.expect_file_chooser() as picker:
            page.get_by_role('button',name='Открыть файл').click()
        picker.value.set_files(Path(__file__).resolve().parents[1]/'assets/nyades-loop.png')
        expect(page.locator('.file-summary')).to_contain_text('nyades-loop.png')
        page.locator('[data-action=full]').click()
        assert page.locator('.stage').bounding_box()['height']>page.viewport_size['height']*.55
        page.keyboard.press('Escape')
        expect(page.locator('.preview-panel.expanded')).to_have_count(0)
        expect(page.locator('.settings-body')).to_be_visible()
        expect(target_toggle).to_be_hidden()
        page.get_by_role('button',name='Убрать файл').click()
        expect(target_toggle).to_have_attribute('aria-expanded','false')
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
        if engine=='chromium':
            page.set_viewport_size({'width':320,'height':640})
            expect(page.locator('[data-action=open]')).to_be_in_viewport()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.set_viewport_size({'width':390,'height':844})
            page.screenshot(path=args.capture/'mobile-entry.png')
        target_toggle.click()
        menu('unit')
        page.get_by_role('listbox').get_by_role('option',name='KB',exact=True).click()
        expect(page.locator('[data-el=unit]')).to_have_value('KB')
        page.locator('[data-el=size]').fill('60')
        if engine=='chromium':
            menu('unit')
            marker=page.locator('.select-menu [aria-selected=true]').evaluate(
                "(option) => getComputedStyle(option,'::after').content")
            assert '✓' in marker, marker
            page.screenshot(path=args.capture/'mobile-units.png')
            page.keyboard.press('Escape')
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        target_toggle.click()
        page.locator('[data-demo=still]').click()
        page.locator('.file-summary').wait_for()
        expect(page.locator('[data-el=size]')).to_have_value('60')
        expect(page.locator('[data-el=unit]')).to_have_value('KB')
        if engine=='chromium':
            page.get_by_role('button',name='Сжать файл',exact=True).click()
            link=page.get_by_role('link',name='Скачать файл',exact=True)
            expect(link).to_be_visible(timeout=160000)
            with page.expect_download() as downloaded:link.click()
            size=downloaded.value.path().stat().st_size
            assert 0<size<=60000
            print('Downloaded',downloaded.value.suggested_filename,size,flush=True)
            page.get_by_role('button',name='Убрать файл').click()
            expect(page.locator('a[download]')).to_have_count(0)
            expect(page.locator('[data-action=open]')).to_be_focused()
            page.set_viewport_size({'width':1280,'height':820})
            page.locator('[data-demo=video]').click()
            page.locator('.file-summary').wait_for()
            expect(page.get_by_role('button',name='Заменить файл')).to_have_count(0)
            expect(page.locator('.format-chips')).to_be_hidden()
            expect(page.locator('[data-el=sizeContext]')).to_contain_text('Исходный файл')
            page.screenshot(path=args.capture/'video-panel.png')
            page.get_by_role('button',name='Сжать файл',exact=True).click()
            page.get_by_role('button',name='Убрать файл').click()
            expect(page.locator('.file-summary')).to_have_count(0)
            expect(page.get_by_role('button',name='Сжать файл',exact=True)).to_be_hidden()
            page.wait_for_timeout(500)
            expect(page.locator('[data-media],.sample-list button,a[download]')).to_have_count(0)
            page.locator('[data-demo=animation]').click()
            expect(page.locator('.file-summary')).to_contain_text('motion-study.png')
        print(engine,'theme and menus passed',flush=True)
        browser.close()
