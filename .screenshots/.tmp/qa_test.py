import json, sys, time
from playwright.sync_api import sync_playwright

TRIP_URL = "http://localhost:4321/trips/3"
OUT = r"e:\TRAE_Projects\Final\.screenshots\.tmp"
question = "刘公岛景区门票多少钱？"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
    page = ctx.new_page()
    console_msgs = []
    page.on("console", lambda m: console_msgs.append(f"{m.type}: {m.text}"))
    page.goto(TRIP_URL, wait_until="networkidle")
    print("TITLE:", page.title())
    print("H1:", page.locator("h1").first.inner_text())
    page.screenshot(path=OUT + r"\01-detail.png", full_page=True)

    btn = page.locator('button[data-action="qa-toggle"][data-item-id="6"]')
    print("BTN COUNT:", btn.count())
    btn.click()
    panel = page.locator('[data-qa-panel="6"]')
    panel.wait_for(state="visible")
    print("SCENE:", panel.locator(".qa-scene").inner_text().replace("\n", " | "))
    print("PANEL HIDDEN ITEMS:", page.locator('[data-qa-panel]').evaluate_all("els => els.map(e => ({id: e.dataset.itemId, hidden: e.hidden}))"))

    panel.locator('textarea[name="question"]').fill(question)
    with page.expect_response(lambda r: "/api/qa" in r.url, timeout=40000) as resp_info:
        panel.locator('[data-qa-submit]').click()
        # Wait briefly for status
        try:
            page.wait_for_function("() => { const el = document.querySelector('[data-qa-panel=\"6\"] [data-qa-status]'); return el && !el.hidden && el.textContent.includes('检索中'); }", timeout=5000)
            print("RETRIEVING STATUS SEEN:", panel.locator('[data-qa-status]').inner_text())
            page.screenshot(path=OUT + r"\02-retrieving.png")
        except Exception as e:
            print("RETRIEVING STATUS NOT SEEN:", type(e).__name__, e)
    resp = resp_info.value
    print("QA HTTP:", resp.status)
    try:
        payload = resp.json()
        print("QA PAYLOAD:", json.dumps(payload, ensure_ascii=False)[:3000])
    except Exception as e:
        print("QA PAYLOAD RAW:", resp.text()[:1000])

    # wait for result render / status gone
    try:
        page.wait_for_function("() => { const el = document.querySelector('[data-qa-panel=\"6\"] [data-qa-status]'); return el && el.hidden; }", timeout=10000)
    except Exception as e:
        print("STATUS DID NOT HIDE:", e)
    print("STATUS NOW:", panel.locator('[data-qa-status]').inner_text(), "hidden=", panel.locator('[data-qa-status]').is_hidden())
    print("RESULT TEXT:\n", panel.locator('[data-qa-result]').inner_text())
    print("RESULT HTML:\n", panel.locator('[data-qa-result]').inner_html()[:4000])
    panel.scroll_into_view_if_needed()
    page.screenshot(path=OUT + r"\03-answer-viewport.png")
    page.screenshot(path=OUT + r"\03-answer-full.png", full_page=True)
    print("CONSOLE:", console_msgs[:10])
    browser.close()
