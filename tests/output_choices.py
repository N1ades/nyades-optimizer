"""Exercise the quick export controls, live measurements and plotted similarity scale."""
import argparse
import re
import subprocess
import tempfile
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:4177/")
parser.add_argument("--capture", type=Path, default=Path(tempfile.gettempdir()) / "compressor-choices")
args = parser.parse_args()
args.capture.mkdir(exist_ok=True, parents=True)

with sync_playwright() as runtime, runtime.chromium.launch(channel="chrome") as browser:
    page = browser.new_page(locale="ru", viewport={"width": 1200, "height": 850})
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(args.url)
    node = page.locator
    done = node('[data-el=progress][data-phase=done]')
    choices = node('.output-picker')
    download = node('a[download]')

    def choose(type_name):
        if choices.get_attribute("open") is None:
            choices.locator("summary").click()
        node(f'[data-output-type="{type_name}"]').click()

    def save():
        with page.expect_download() as downloaded:
            download.click()
        item = downloaded.value
        path = args.capture / item.suggested_filename
        item.save_as(path)
        return path

    page.get_by_role("button", name=re.compile("Discord.*20")).click()
    expect(node('[data-el=size]')).to_have_value("20")
    node('[data-demo=still]').click()
    expect(node('[data-el=progress]:is([data-phase=searching],[data-phase=verifying]) [data-el=progressNumbers]')).to_contain_text(re.compile(r'\d'))
    expect(done).to_be_visible(timeout=90000)
    expect(node('[data-el=progressNumbers]')).to_contain_text(re.compile(r'[1-9]'))
    image = save()
    assert image.suffix in (".png", ".jpg") and image.stat().st_size <= 20_000_000
    node('[data-limit="50"]').click()
    expect(node('[data-el=size]')).to_have_value("50")
    expect(done).to_be_visible(timeout=90000)
    choices.locator("summary").click()
    node('[data-action=auto-types]').click()
    choose("WEBP")
    expect(node('[data-el=typeSummary]')).to_have_text("WEBP")
    expect(download).to_have_attribute("download", re.compile(r'\.webp$'), timeout=90000)
    assert save().read_bytes()[8:12] == b"WEBP"
    choose("PNG")
    expect(node('[data-el=typeSummary]')).to_contain_text("PNG")
    choose("WEBP")
    expect(download).to_have_attribute("download", re.compile(r'\.png$'), timeout=90000)
    assert save().read_bytes()[:8] == bytes.fromhex("89504e470d0a1a0a")
    choose("PNG")
    expect(download).to_have_count(0)
    expect(node('[data-el=typeHint]')).to_be_visible()
    node('[data-action=remove]').click()
    node('[data-limit="20"]').click()
    node('[data-demo=video]').click()
    expect(node('[data-el=typeSummary]')).to_have_text("MP4", timeout=40000)
    expect(download).to_have_attribute("download", re.compile(r'\.mp4$'), timeout=120000)
    clip = save()
    streams = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries",
                                       "stream=codec_name", "-of", "csv=p=0", str(clip)], text=True)
    assert "h264" in streams and "aac" in streams and clip.stat().st_size <= 20_000_000
    node('[data-action=remove]').click()
    node('[data-demo=animation]').click()
    expect(node('[data-el=typeSummary]')).to_have_text("GIF")
    expect(download).to_have_attribute("download", re.compile(r'\.gif$'), timeout=120000)
    assert save().read_bytes()[:3] == b"GIF"
    node('[data-action=remove]').click()
    if choices.get_attribute("open") is None:
        choices.locator("summary").click()
    node('[data-action=auto-types]').click()
    choose("WEBM")
    node('[data-demo=still]').click()
    expect(node('[data-el=typeHint]')).to_be_visible()
    expect(download).to_have_count(0)
    node('[data-action=auto-types]').click()
    expect(download).to_be_visible(timeout=90000)

    # Render a controlled set of near-perfect and exact results through the same workbench.
    page.goto(args.url)
    page.evaluate("""async () => {
      const {createWorkbench} = await import(new URL('src/ui/workbench.js',location.href));
      const host = document.createElement('main'); document.querySelector('#app').replaceWith(host);
      const ui = createWorkbench(host,{onPoint(id){ui.setSelected(id)}});
      const url = new URL('src/ui/chromatic-loop.webp',location.href).href;
      ui.setSource({name:'scale.webp', kind:'still', mime:'image/webp', url, width:1160, height:520, bytes:4000});
      ui.setFormats([{id:'webp',label:'WebP',kind:'still',ext:'webp',mime:'image/webp'}]);
      ui.setPoints([55,90,99,99.9,99.99,100].map((score,i)=>({
        id:'p'+i,score,bytes:1000+500*i,profile:{format:'webp'},stage:'full'
      })),'p2');
    }""")
    node('.result-options > summary').click()
    chart = node('.tradeoff')
    for width in (1200, 390):
        page.set_viewport_size({"width": width, "height": 820})
        chart.scroll_into_view_if_needed()
        chart.screenshot(path=args.capture / f"curve-{width}.png")
        centers = [p.bounding_box()["y"] for p in chart.locator('.plot-point[data-point]').all()
                   if p.get_attribute("data-point") in ("p2", "p3", "p4", "p5")]
        gaps = [b-a for a,b in zip(sorted(centers), sorted(centers)[1:])]
        assert min(gaps)>20 and max(gaps)-min(gaps)<2, gaps
        labels = sorted((s.bounding_box() for s in chart.locator('.plot-y span').all()), key=lambda b:b["y"])
        assert all(a["y"]+a["height"]<b["y"] for a,b in zip(labels,labels[1:])), labels
        assert chart.bounding_box()["width"] <= width
    chart.locator('[data-point=p4]').click()
    expect(chart.locator('[data-point=p4]')).to_have_class(re.compile("active"))
    assert not errors, errors
    print("Both Discord limits, restricted downloads, stats, H.264/AAC and logarithmic chart passed.")
