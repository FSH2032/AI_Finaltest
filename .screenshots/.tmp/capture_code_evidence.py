import html
import json
import re
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(r"e:\TRAE_Projects\Final")
APP = ROOT / "roamday" / "blue-belt"
DB = APP / "data" / "roamday.db"

OUT = {
    "fig11": ROOT / "roamday" / "evidence" / "S05-RAG" / "2026-12-30_RAG参数配置.png",
    "fig12": ROOT / "roamday" / "evidence" / "S05-RAG" / "2026-12-30_引用校验代码.png",
    "fig15": ROOT / "roamday" / "evidence" / "S04-CRUD" / "2026-12-30_数据库表.png",
    "fig18": ROOT / "roamday" / "evidence" / "S06-测试" / "2026-12-30_降级代码.png",
}

for p in OUT.values():
    p.parent.mkdir(parents=True, exist_ok=True)

KEYWORDS = {
    "const", "let", "function", "export", "import", "return", "if", "else", "try", "catch", "throw",
    "new", "await", "async", "for", "of", "continue", "break", "typeof", "interface", "type", "true",
    "false", "null", "undefined", "from", "as", "extends", "implements", "class", "void", "in",
}

TOKEN_RE = re.compile(
    r"(?P<comment>/\*[\s\S]*?\*/|//[^\n]*)"
    r"|(?P<string>'(?:\\.|[^'\\\n])*'|\"(?:\\.|[^\"\\\n])*\"|`(?:\\.|[^`\\])*`)"
    r"|(?P<number>\b\d[\d_]*(?:\.\d+)?\b)"
    r"|(?P<word>[A-Za-z_$][A-Za-z0-9_$]*)"
    r"|(?P<other>[\s\S])"
)


def highlight_chars(code: str):
    """Return list of (type, char) for syntax highlighting."""
    chars = []
    for m in TOKEN_RE.finditer(code):
        kind = m.lastgroup
        text = m.group()
        if kind == "word" and text in KEYWORDS:
            kind = "keyword"
        elif kind in ("word", "other"):
            kind = "plain"
        for ch in text:
            chars.append((kind, ch))
    return chars


def render_lines(code: str, start: int):
    chars = highlight_chars(code)
    lines = [[]]
    for kind, ch in chars:
        if ch == "\n":
            lines.append([])
        else:
            lines[-1].append((kind, ch))
    out = []
    for idx, pieces in enumerate(lines):
        spans = []
        buf_kind = None
        buf = []

        def flush():
            nonlocal buf_kind, buf
            if buf:
                spans.append(f'<span class="tok-{buf_kind}">{html.escape("".join(buf))}</span>')
                buf_kind = None
                buf = []

        for kind, ch in pieces:
            if kind != buf_kind:
                flush()
                buf_kind = kind
            buf.append(ch)
        flush()
        out.append(
            f'<div class="line"><span class="ln">{start + idx}</span><span class="src">{"".join(spans) or "&nbsp;"}</span></div>'
        )
    return "\n".join(out)


BASE_CSS = """
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 28px;
  background: #e9f1f5;
  font-family: "Cascadia Mono", Consolas, "Microsoft YaHei", monospace;
  color: #16324a;
}
.figure { width: 1500px; margin: 0 auto; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 6px 24px rgba(16, 48, 72, .14); }
.fig-head { background: #0f3a5c; color: #eaf4fa; padding: 18px 26px; }
.fig-head .label { font-size: 15px; letter-spacing: 1px; color: #8fc8e8; font-weight: 700; }
.fig-head .title { font-size: 24px; font-weight: 700; margin-top: 4px; }
.fig-head .sub { font-size: 14px; color: #b9d8ea; margin-top: 6px; }
.fig-body { padding: 22px 26px 26px; display: flex; flex-direction: column; gap: 18px; }
.grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 18px; align-items: start; }
.col { display: flex; flex-direction: column; gap: 18px; }
.panel { border: 1px solid #c5d9e6; border-radius: 10px; overflow: hidden; background: #ffffff; }
.panel-head { background: #eef5f9; border-bottom: 1px solid #c5d9e6; padding: 9px 14px; font-size: 14px; color: #0f3a5c; display: flex; justify-content: space-between; align-items: center; }
.panel-head .path { font-weight: 700; }
.panel-head .range { color: #42708d; font-size: 12.5px; background: #dcebf4; border-radius: 20px; padding: 2px 10px; }
.code { padding: 10px 0; font-size: 14.5px; line-height: 1.55; background: #fbfdff; }
.line { display: flex; white-space: pre; }
.line .ln { flex: 0 0 56px; text-align: right; padding-right: 14px; color: #9bb2c3; user-select: none; font-size: 13px; }
.line .src { flex: 1; padding-right: 14px; min-width: 0; }
.tok-comment { color: #6b7f8f; font-style: italic; }
.tok-string { color: #0a7d5a; }
.tok-keyword { color: #0b4f9c; font-weight: 600; }
.tok-number { color: #b45309; }
.tok-plain { color: #1c2b36; }
.note { margin: 0 26px 22px; font-size: 13px; color: #4a6478; border-left: 3px solid #7fb2d1; padding: 6px 12px; background: #f3f9fc; border-radius: 0 6px 6px 0; }
.footer { padding: 0 26px 18px; font-size: 12.5px; color: #6d8698; }
.compact .code { font-size: 12.5px; line-height: 1.45; }
.compact .line .src { white-space: pre-wrap; overflow-wrap: anywhere; }
"""


def panel(rel_path: str, start: int, end: int, highlight: tuple[int, int] | None = None) -> str:
    full = APP / rel_path
    lines = full.read_text(encoding="utf-8").splitlines()
    code = "\n".join(lines[start - 1:end])
    rendered = render_lines(code, start)
    if highlight:
        hs, he = highlight
        out = []
        for line in rendered.split("\n"):
            m = re.search(r'<span class="ln">(\d+)</span>', line)
            if m and hs <= int(m.group(1)) <= he:
                line = line.replace('class="line"', 'class="line hl"', 1)
            out.append(line)
        rendered = "\n".join(out)
    return (
        f'<div class="panel"><div class="panel-head"><span class="path">roamday/blue-belt/{rel_path}</span>'
        f'<span class="range">L{start}–L{end}</span></div><div class="code">{rendered}</div></div>'
    )


DB_CSS = """
.dbmeta { display: flex; gap: 14px; flex-wrap: wrap; }
.chip { background: #eef5f9; border: 1px solid #c5d9e6; border-radius: 8px; padding: 7px 12px; font-size: 13px; color: #24485f; }
.chip b { color: #0f3a5c; }
.sql { font-size: 12.5px; color: #4a6478; margin: 0 0 6px 2px; }
.tbl-title { font-size: 15px; font-weight: 700; color: #0f3a5c; margin: 2px 0 2px; }
.tbl-title span { font-weight: 400; color: #5c7c92; font-size: 13px; margin-left: 8px; }
table.db { border-collapse: collapse; width: 100%; font-size: 13px; background: #fff; }
table.db th { background: #dfeef7; color: #0f3a5c; text-align: left; padding: 7px 9px; border: 1px solid #c5d9e6; white-space: nowrap; }
table.db td { padding: 6px 9px; border: 1px solid #d5e4ee; white-space: nowrap; color: #1c2b36; }
table.db tr:nth-child(even) td { background: #f8fbfd; }
td.num { text-align: right; }
td.null { color: #9bb2c3; }
"""


def figure(label: str, title: str, sub: str, body: str, footer: str = "") -> str:
    return f"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>{BASE_CSS}
.line.hl {{ background: #fff6d9; }}
{DB_CSS}
</style></head><body><div class="figure">
<div class="fig-head"><div class="label">{label}</div><div class="title">{title}</div><div class="sub">{sub}</div></div>
<div class="fig-body">{body}</div>{f'<div class="footer">{footer}</div>' if footer else ''}</div></body></html>"""


# ---------- 图 11：切分策略与检索参数 ----------
fig11_html = figure(
    "图 11",
    "本地知识库切分策略与检索参数（源码配置）",
    "切片长度常量、检索 topK / 相似度阈值 / 模型配置、active 与景点范围过滤逻辑",
    panel("scripts/kb-ingest.ts", 4, 9)
    + panel("src/lib/rag/config.ts", 41, 57)
    + panel("src/lib/rag/retrieval.ts", 28, 59),
    "来源：项目实际源码文件（roamday/blue-belt），2026-12-30 采集。",
)

# ---------- 图 12：代码校验引用出处 ----------
fig12_html = figure(
    "图 12",
    "服务端引用校验与出处元数据拼装",
    "validateModelOutput 校验 chunkId 必须命中本次候选、quote 为候选原文的连续子串、结论数字必须出现在引文中；qa.ts 按 chunkId 从服务端候选元数据拼装 citation，不使用模型自报来源",
    panel("src/lib/rag/qa-validation.ts", 71, 110)
    + panel("src/lib/rag/qa.ts", 61, 84)
    + panel("src/lib/rag/qa.ts", 178, 199),
    "来源：项目实际源码文件（roamday/blue-belt），2026-12-30 采集。",
)

# ---------- 图 18：降级处理逻辑 ----------
fig18_html = figure(
    "图 18",
    "问答链路超时与降级处理（try-catch / 超时 / 无候选不调模型）",
    "服务端缺 Key、索引异常、embedding 与 LLM 请求失败或超时均降级为 HTTP 503 UNAVAILABLE，不影响行程 CRUD；客户端 35s 超时进入“服务不可用”并可重试",
    '<div class="grid2 compact">'
    '<div class="col">'
    + panel("src/lib/rag/qa.ts", 108, 133)
    + panel("src/lib/rag/qa.ts", 148, 172)
    + '</div><div class="col">'
    + panel("src/lib/rag/embeddings.ts", 16, 34)
    + panel("src/lib/rag/llm.ts", 14, 36)
    + panel("src/client/qa-panel.ts", 18, 18)
    + panel("src/client/qa-panel.ts", 214, 218)
    + panel("src/client/qa-panel.ts", 253, 263)
    + '</div></div>',
    "来源：项目实际源码文件（roamday/blue-belt），2026-12-30 采集。",
)


# ---------- 图 15：SQLite 数据表 ----------
def sql_json(sql: str):
    out = subprocess.run(
        ["sqlite3.exe", "-readonly", "-json", str(DB), sql],
        capture_output=True, text=True, encoding="utf-8", check=True,
    )
    return json.loads(out.stdout or "[]")


trips = sql_json("SELECT id, title, start_date, end_date, budget_cents, created_at, updated_at FROM trips ORDER BY id;")
items = sql_json(
    "SELECT id, trip_id, day_date, start_time, end_time, attraction_id, title, note, cost_cents, sort_order "
    "FROM itinerary_items ORDER BY trip_id, day_date, sort_order, id;"
)

def render_table(title: str, count: int, columns: list[tuple[str, str]], rows: list[dict], numeric=(), null_cols=()):
    ths = "".join(f"<th>{html.escape(c)}</th>" for c, _ in columns)
    trs = []
    for row in rows:
        tds = []
        for c, _ in columns:
            val = row.get(c)
            if val is None or val == "":
                tds.append('<td class="null">NULL</td>')
            else:
                cls = ' class="num"' if c in numeric else ""
                tds.append(f'<td{cls}>{html.escape(str(val))}</td>')
        trs.append("<tr>" + "".join(tds) + "</tr>")
    return (
        f'<div class="tbl-title">{html.escape(title)}<span>共 {count} 行</span></div>'
        f'<table class="db"><thead><tr>{ths}</tr></thead><tbody>{"".join(trs)}</tbody></table>'
    )


trip_cols = [("id", "INT PK"), ("title", "TEXT"), ("start_date", "TEXT"), ("end_date", "TEXT"),
             ("budget_cents", "INT"), ("created_at", "TEXT"), ("updated_at", "TEXT")]
item_cols = [("id", "INT PK"), ("trip_id", "FK"), ("day_date", "TEXT"), ("start_time", "TEXT"),
             ("end_time", "TEXT"), ("attraction_id", "TEXT"), ("title", "TEXT"), ("note", "TEXT"),
             ("cost_cents", "INT"), ("sort_order", "INT")]

db_body = (
    '<div class="dbmeta">'
    f'<div class="chip"><b>数据库文件</b>　roamday/blue-belt/data/roamday.db</div>'
    '<div class="chip"><b>引擎</b>　SQLite（Node 内置 node:sqlite）</div>'
    f'<div class="chip"><b>数据表</b>　trips（{len(trips)} 行）、itinerary_items（{len(items)} 行）</div>'
    '<div class="chip"><b>外键</b>　itinerary_items.trip_id → trips.id（ON DELETE CASCADE）</div>'
    '</div>'
    '<div><div class="sql">sqlite3 -readonly data/roamday.db "SELECT id, title, start_date, end_date, budget_cents, created_at, updated_at FROM trips ORDER BY id;"</div>'
    + render_table("trips（行程表）", len(trips), trip_cols, trips, numeric=("id", "budget_cents"))
    + '</div>'
    '<div><div class="sql">sqlite3 -readonly data/roamday.db "SELECT id, trip_id, day_date, start_time, end_time, attraction_id, title, note, cost_cents, sort_order FROM itinerary_items ORDER BY trip_id, day_date, sort_order, id;"</div>'
    + render_table("itinerary_items（行程项表）", len(items), item_cols, items, numeric=("id", "trip_id", "cost_cents", "sort_order"))
    + '</div>'
)

fig15_html = figure(
    "图 15",
    "本地 SQLite 数据库中的数据表（data/roamday.db）",
    "对项目实际数据库文件执行只读查询得到的两张业务表：trips 与 itinerary_items",
    db_body,
    "说明：以上为 2026-12-30 对项目 data/roamday.db 的实际查询结果（只读），未修改数据；金额字段以“分”为单位存储。",
)


def capture(page, content: str, out_path: Path):
    page.set_content(content, wait_until="load")
    page.wait_for_timeout(250)
    el = page.locator(".figure")
    el.screenshot(path=str(out_path))
    print("SAVED:", out_path, out_path.stat().st_size)


with sync_playwright() as p:
    browser = p.chromium.launch(channel="chrome", headless=True)
    ctx = browser.new_context(viewport={"width": 1560, "height": 1200}, device_scale_factor=2, locale="zh-CN")
    page = ctx.new_page()
    capture(page, fig11_html, OUT["fig11"])
    capture(page, fig12_html, OUT["fig12"])
    capture(page, fig15_html, OUT["fig15"])
    capture(page, fig18_html, OUT["fig18"])
    browser.close()
