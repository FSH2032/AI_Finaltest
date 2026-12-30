import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(r"e:\TRAE_Projects\Final")
TRIP_URL = "http://localhost:4321/trips/3"
OUT = ROOT / "roamday" / "evidence" / "S05-RAG" / "S05-RAG-刘公岛门票-有依据问答-2026-12-30.png"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1300}, locale="zh-CN")
    page = ctx.new_page()
    page.goto(TRIP_URL, wait_until="networkidle")
    page.locator('button[data-action="qa-toggle"][data-item-id="6"]').click()
    panel = page.locator('[data-qa-panel="6"]')
    panel.wait_for(state="visible")
    panel.locator('textarea[name="question"]').fill("刘公岛景区门票多少钱？")
    with page.expect_response(lambda r: "/api/qa" in r.url, timeout=40000) as resp_info:
        panel.locator('[data-qa-submit]').click()
    resp = resp_info.value
    payload = resp.json()
    data = payload.get("data", {})
    print("HTTP:", resp.status, "STATUS:", data.get("status"))
    print("CLAIMS:", json.dumps(data.get("claims", []), ensure_ascii=False, indent=2))
    page.wait_for_function(
        "() => { const el = document.querySelector('[data-qa-panel=\"6\"] [data-qa-status]'); return el && el.hidden; }",
        timeout=10000,
    )
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(300)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(OUT), full_page=False)
    print("SAVED:", OUT, OUT.stat().st_size)
    browser.close()
