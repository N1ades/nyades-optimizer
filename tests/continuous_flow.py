"""Verify continuous exploration, pause, resume and an impossible byte budget."""
import argparse
from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:4177")
args = parser.parse_args()
with sync_playwright() as pw, pw.chromium.launch(channel="chrome") as browser:
    page = browser.new_page(locale="en-US")
    page.goto(args.url)
    page.locator("[data-demo=still]").click()
    page.locator(".file-summary").wait_for()
    page.locator("[data-action=entry-target]").click()
    if page.locator("[data-action=stop]").is_visible():page.locator("[data-action=stop]").click()
    page.locator(".format-disclosure:not([open]) > summary").click()
    page.locator("[data-action=all-formats]").click()
    if page.locator("[data-format]:checked").count():
        page.locator("[data-action=all-formats]").click()
    if not page.locator("[data-format=mozjpeg]").count():
        page.locator("[data-action=more-formats]").click()
    page.locator("[data-format=mozjpeg]").locator("..").click()
    page.locator(".expert summary").click()
    page.locator("[data-el=continuous]").check()
    page.locator("[data-action=search]").click()
    count = page.locator("[data-el=count]")
    page.wait_for_function("() => Number(document.querySelector('[data-el=count]').textContent)>14",timeout=120000)
    page.locator("[data-action=stop]").click()
    expect(page.locator("[data-el=progress]")).to_contain_text("paused")
    paused = int(count.inner_text())
    page.wait_for_timeout(500)
    assert int(count.inner_text()) == paused
    page.locator("[data-action=search]").click()
    page.wait_for_function("n=>Number(document.querySelector('[data-el=count]').textContent)>n",arg=paused,timeout=120000)
    page.locator("[data-action=stop]").click()
    resumed = int(count.inner_text())
    page.locator("[data-el=continuous]").uncheck()
    page.locator("[data-el=unit]").select_option("B")
    page.locator("[data-el=size]").fill("1")
    page.locator("[data-action=search]").click()
    expect(page.locator("[data-el=progress]")).to_contain_text("No verified result",timeout=120000)
    assert page.locator("a[download]").count() == 0
    print({"pausedPoints":paused,"resumedPoints":resumed,"infeasibleBytes":1})
