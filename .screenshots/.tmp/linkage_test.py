import json
from playwright.sync_api import sync_playwright

TRIP_URL = "http://localhost:4321/trips/3"
OUT = r"e:\TRAE_Projects\Final\.screenshots\.tmp"

def dump_panels(page):
    return page.locator('[data-qa-panel]').evaluate_all("""els => els.map(e => ({
        id: e.dataset.itemId,
        hidden: e.hidden,
        scene: e.querySelector('.qa-scene')?.innerText.replace(/\\n/g,' | '),
        result: e.querySelector('[data-qa-result]')?.innerText.trim(),
        status: e.querySelector('[data-qa-status]')?.innerText.trim()
    }))""")

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1000}, locale="zh-CN")
    page = ctx.new_page()
    page.goto(TRIP_URL, wait_until="networkidle")
    page.evaluate("window.__noReloadMarker = 'same-page'")

    # Step 1: ask 刘公岛
    page.locator('button[data-action="qa-toggle"][data-item-id="6"]').click()
    p6 = page.locator('[data-qa-panel="6"]')
    p6.wait_for(state="visible")
    p6.locator('textarea[name="question"]').fill("刘公岛景区门票多少钱？")
    with page.expect_response(lambda r: "/api/qa" in r.url, timeout=40000):
        p6.locator('[data-qa-submit]').click()
    page.wait_for_function("() => { const el = document.querySelector('[data-qa-panel=\"6\"] [data-qa-status]'); return el && el.hidden && document.querySelector('[data-qa-panel=\"6\"] [data-qa-result]').innerText.trim().length > 0; }", timeout=10000)
    print("AFTER LIUGONGDAO:", json.dumps(dump_panels(page), ensure_ascii=False, indent=2))

    # Step 2: switch to 华夏城 without reload
    page.locator('button[data-action="qa-toggle"][data-item-id="8"]').click()
    p8 = page.locator('[data-qa-panel="8"]')
    p8.wait_for(state="visible")
    print("AFTER SWITCH TO HUAXIACHENG:", json.dumps(dump_panels(page), ensure_ascii=False, indent=2))
    print("MARKER:", page.evaluate("window.__noReloadMarker"))
    p8.scroll_into_view_if_needed()
    page.screenshot(path=OUT + r"\04-switch-huaxiacheng.png")

    # Ask a question in 华夏城 so we have an answer to test stale behavior
    p8.locator('textarea[name="question"]').fill("威海华夏城景区日最大承载量是多少？")
    with page.expect_response(lambda r: "/api/qa" in r.url, timeout=40000) as resp_info:
        p8.locator('[data-qa-submit]').click()
    print("HXC QA HTTP:", resp_info.value.status, resp_info.value.text()[:1500])
    try:
        page.wait_for_function("() => { const el = document.querySelector('[data-qa-panel=\"8\"] [data-qa-status]'); return el && el.hidden && document.querySelector('[data-qa-panel=\"8\"] [data-qa-result]').innerText.trim().length > 0; }", timeout=10000)
    except Exception as e:
        print("HXC ANSWER WAIT ISSUE:", e)
    print("AFTER HXC ANSWER:", json.dumps(dump_panels(page), ensure_ascii=False, indent=2))
    p8.scroll_into_view_if_needed()
    page.screenshot(path=OUT + r"\05-hxc-answer.png")

    # Step 3: select 海边散步 (item 7) - click row title, then check
    row7 = page.locator('li.item-row[data-item-id="7"]')
    row7.locator('.item-title').click()
    page.wait_for_timeout(500)
    print("AFTER CLICK 海边散步 ROW:", json.dumps(dump_panels(page), ensure_ascii=False, indent=2))
    row7.scroll_into_view_if_needed()
    page.screenshot(path=OUT + r"\06-after-click-haibian.png")

    # click 海边散步 edit button, check again
    row7.locator('button[data-action="edit-toggle"]').click()
    page.wait_for_timeout(500)
    print("AFTER CLICK 海边散步 EDIT:", json.dumps(dump_panels(page), ensure_ascii=False, indent=2))
    print("EDIT PANEL 7 HIDDEN:", page.locator('[data-edit-panel="7"]').evaluate("e => e.hidden"))
    page.screenshot(path=OUT + r"\07-after-edit-haibian.png")
    print("MARKER END:", page.evaluate("window.__noReloadMarker"))
    browser.close()
