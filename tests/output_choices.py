"""Exercise the quick export controls, live measurements and plotted similarity scale."""
import argparse
import base64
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
    page = browser.new_page(locale="ru", color_scheme="dark", viewport={"width": 1200, "height": 850})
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

    media = Path(__file__).resolve().parents[1] / "assets" / "motion-study.png"
    payload = page.evaluate_handle("""({name,data}) => {
      const drop = new DataTransfer();
      drop.items.add(new File([Uint8Array.from(atob(data), c=>c.charCodeAt(0))], name, {type:'image/apng'}));
      return drop;
    }""", {"name":media.name, "data":base64.b64encode(media.read_bytes()).decode()})
    node('.stage').dispatch_event('drop', {"dataTransfer":payload})
    target = node('[data-action=file-target]')
    expect(target).to_have_text("Меньше оригинала")
    expect(done).to_be_visible(timeout=120000)
    assert 0<save().stat().st_size<media.stat().st_size
    page.set_viewport_size({"width":390,"height":850})
    expect(target).to_be_in_viewport()
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    target.click()
    expect(node('[data-el=size]')).to_be_focused()
    expected_size = media.stat().st_size / (1_000_000 if media.stat().st_size >= 1_000_000 else 1000)
    assert float(node('[data-el=size]').input_value()) == expected_size
    node('[data-el=size]').fill('1')
    expect(target).to_contain_text("Лимит")
    node('[data-action=auto-size]').click()
    expect(target).to_have_text("Меньше оригинала")
    page.goto(args.url)
    page.set_viewport_size({"width":1200,"height":850})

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

    # Check the measured range in the same chart users use to select a result.
    page.goto(args.url)
    page.evaluate("""async () => {
      const {createWorkbench} = await import(new URL('src/ui/workbench.js',location.href));
      const host = document.createElement('main'); document.querySelector('#app').replaceWith(host);
      const ui = createWorkbench(host,{onPoint(id){ui.setSelected(id)}});
      const url = new URL('src/ui/chromatic-loop.webp',location.href).href;
      ui.setSource({name:'scale.webp', kind:'still', mime:'image/webp', url, width:1160, height:520, bytes:4000});
      ui.setFormats([{id:'webp',label:'WebP',kind:'still',ext:'webp',mime:'image/webp'}]);
      window.plotScores = scores => ui.setPoints(scores.map((score,i)=>({
        id:'p'+i,score,bytes:178000+i**2*8185,profile:{format:'webp'},stage:i%3===0?'full':'sample'
      })),'p2');
    }""")
    chart = node('.tradeoff')
    ranges = {
        "clustered": [95, 95.1, 96.5, 98.6, 98.58, 98.8, 92.4, 94.8, 95.7, 99.02,
                      97.9, 97.5, 98.5, 98.8, 98.01, 97.8, 98.2, 99.35, 98.81, 98.97,
                      97.9, 99.49, 99.83, 99.83],
        "narrow": [99.9412, 99.943, 99.946, 99.9495],
        "wide": [14, 58, 89.99, 99, 99.9, 99.99, 100],
        "exact": [100, 100, 100],
    }
    for name, scores in ranges.items():
        page.evaluate("window.plotScores", scores)
        if node('.result-options').get_attribute('open') is None:
            node('.result-options > summary').click()
        positions = chart.locator('.plot-point').evaluate_all("points=>points.map(p=>parseFloat(p.style.top))")
        if name in ("clustered", "narrow"):
            assert max(positions)-min(positions)>80, positions
            assert "100%" not in chart.locator('.plot-y span').all_text_contents()
        elif name == "wide":
            offsets = [float(chart.locator(f'[data-point=p{i}]').evaluate("p=>parseFloat(p.style.top)")) for i in (3, 4, 5)]
            assert abs(offsets[0]-2*offsets[1]+offsets[2]) < 0.01
            assert min(positions)==0
        else:
            assert positions == [50, 50, 50]
        for width in (1200, 390):
            page.set_viewport_size({"width": width, "height": 820})
            chart.scroll_into_view_if_needed()
            chart.screenshot(path=args.capture / f"curve-{name}-{width}.png")
            labels = sorted((s.bounding_box() for s in chart.locator('.plot-y span').all()), key=lambda b:b["y"])
            assert all(a["y"]+a["height"]<b["y"] for a,b in zip(labels,labels[1:])), labels
            assert chart.bounding_box()["width"] <= width
    page.evaluate("window.plotScores", ranges["clustered"])
    chart.locator('[data-point=p4]').click()
    expect(chart.locator('[data-point=p4]')).to_have_class(re.compile("active"))
    assert not errors, errors
    print("Both Discord limits, restricted downloads, stats, H.264/AAC and logarithmic chart passed.")
