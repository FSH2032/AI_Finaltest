import json, os, re
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(r"e:\TRAE_Projects\Final")
TRIP_URL = "http://localhost:4321/trips/3"
OUT = ROOT / "roamday" / "evidence" / "S05-RAG" / "S05-RAG-刘公岛门票-有依据问答-2026-12-30.png"
KB = ROOT / "roamday" / "knowledge"
question = "刘公岛景区门票多少钱？"

with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 1440, "height": 1300}, locale="zh-CN")
    page = ctx.new_page()
    page.goto(TRIP_URL, wait_until="networkidle")
    page.locator('button[data-action="qa-toggle"][data-item-id="6"]').click()
    panel = page.locator('[data-qa-panel="6"]')
    panel.wait_for(state="visible")
    scene = panel.locator(".qa-scene").inner_text().replace("\n", " ")
    print("SCENE:", scene)
    panel.locator('textarea[name="question"]').fill(question)
    with page.expect_response(lambda r: "/api/qa" in r.url, timeout=40000) as resp_info:
        panel.locator('[data-qa-submit]').click()
        page.wait_for_function("() => { const el = document.querySelector('[data-qa-panel=\"6\"] [data-qa-status]'); return el && !el.hidden && el.textContent.includes('检索中'); }", timeout=5000)
        print("STATUS DURING WAIT:", panel.locator('[data-qa-status]').inner_text())
    resp = resp_info.value
    payload = resp.json()
    data = payload.get("data", {})
    print("HTTP:", resp.status, "STATUS:", data.get("status"))
    print("CLAIMS:", json.dumps(data.get("claims", []), ensure_ascii=False, indent=2))
    print("CANDIDATE IDS:", [c["chunkId"] for c in data.get("candidates", [])])

    page.wait_for_function("() => { const el = document.querySelector('[data-qa-panel=\"6\"] [data-qa-status]'); return el && el.hidden; }", timeout=10000)
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(300)
    OUT.parent.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(OUT), full_page=False)
    print("SAVED:", OUT, OUT.stat().st_size)

    # Verify quotes against MD files
    sources = json.loads((KB / "sources.json").read_text(encoding="utf-8"))
    source_map = {s["sourceId"]: s for s in sources}
    candidate_map = {c["chunkId"]: c for c in data.get("candidates", [])}
    for i, claim in enumerate(data.get("claims", []), 1):
        chunk_id = claim["chunkId"]
        source_id = chunk_id.split("#")[0]
        src = source_map.get(source_id)
        md_path = KB / src["file"] if src else None
        md = md_path.read_text(encoding="utf-8") if md_path and md_path.exists() else ""
        hit = claim["quote"] in md
        cand = candidate_map.get(chunk_id)
        print(f"CLAIM {i}: chunk={chunk_id} sourceActive={src and src.get('active')} verified={src and src.get('verified')}")
        print(f"  quote_in_md={hit} md={md_path}")
        print(f"  title={cand and cand.get('title')} publisher={cand and cand.get('publisher')} published={cand and cand.get('published_at')} fetched={cand and cand.get('fetched_at')}")
    browser.close()
