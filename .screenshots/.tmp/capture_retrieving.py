from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(r"e:\TRAE_Projects\Final")
TRIP_URL = "http://127.0.0.1:4321/trips/5"
OUT = ROOT / "roamday" / "evidence" / "S05-RAG" / "S05-RAG-刘公岛门票-检索中-2026-12-30.png"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1300}, locale="zh-CN")
    page = ctx.new_page()
    page.goto(TRIP_URL, wait_until="networkidle")
    page.locator('button[data-action="qa-toggle"][data-item-id="10"]').click()
    panel = page.locator('[data-qa-panel="10"]')
    panel.wait_for(state="visible")
    panel.locator('textarea[name="question"]').fill("刘公岛景区门票多少钱？")
    with page.expect_response(lambda r: "/api/qa" in r.url, timeout=40000) as resp_info:
        panel.locator('[data-qa-submit]').click()
        page.wait_for_function(
            "() => { const p = document.querySelector('[data-qa-panel=\"10\"]'); const s = p && p.querySelector('[data-qa-status]'); return p && p.dataset.qaState === 'searching' && s && !s.hidden && s.textContent.includes('检索中'); }",
            timeout=5000,
        )
        print("CAPTURED_STATE:", panel.get_attribute("data-qa-state"), panel.locator("[data-qa-status]").inner_text())
        print("SUBMIT_TEXT:", panel.locator("[data-qa-submit]").inner_text(), "DISABLED:", panel.locator("[data-qa-submit]").is_disabled())
        OUT.parent.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(OUT), full_page=False)
        print("SAVED:", OUT, OUT.stat().st_size)
    resp = resp_info.value
    payload = resp.json()
    data = payload.get("data", {})
    print("HTTP:", resp.status, "STATUS:", data.get("status"), "CLAIMS:", len(data.get("claims", [])))
    browser.close()
