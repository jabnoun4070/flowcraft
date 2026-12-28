"""A page that Papershelf built again from a photo: words, equations, tables, figures, hidden handwriting. python checks/test_page.py
The page is written here, in the form of docs/TOGETHER.md, part 5."""
import json, os, shutil, struct, subprocess, sys, tempfile, time, urllib.error, urllib.request, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
T = Path(tempfile.mkdtemp())
os.environ.update(LOCALAPPDATA=str(T / "app"), HOME=str(T / "home"), USERPROFILE=str(T / "home"), PAPERSHELF_MODELS=str(T / "shelfhome"))
(T / "home").mkdir()
P, F = 8948, T / "FlowCraft"
U, good, bad = f"http://127.0.0.1:{P}/", [], []


def ok(name, x, more=""):
    (good if x else bad).append(name)
    print("ok  " if x else "FAIL", name, "" if x else str(more)[:500], flush=True)


def ask(path, body=None):
    r = urllib.request.Request(U + path, None if body is None else json.dumps(body).encode(), {"X-FlowCraft": "1"})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r) as a:
            return a.status, json.load(a)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


A = lambda x, y, w, *runs, **k: {"x": x, "y": y, "w": w, "runs": list(runs), **k}
text = lambda n, lines, **k: {"id": n, "type": "text", "kind": "text", "font": "carlito", "size": 12, "stretch": 1, "lead": 15, "align": "left", "colour": "#161616", "x": lines[0]["x"], "w": lines[0]["w"], "lines": lines, **k}
cell = lambda n, g, c, x, y, t, **k: text(n, [A(x, y, 20, {"t": t, **k})], g=g, cell=c)
ITEMS = [
    {"id": 1, "type": "table", "x": 60, "y": 60, "w": 180, "h": 60, "xs": [0, 60, 120, 180], "ys": [0, 20, 40, 60], "cells": [[r, c, r + 1, c + 1] for r in range(3) for c in range(3)], "stroke": "#161616", "sw": 1, "g": 1},
    *[cell(10 + n, 1, n, 66 + 60 * (n % 3), 74 + 20 * (n // 3), t, **({"b": 1} if n < 3 else {})) for n, t in enumerate("Day Rain Sun Mon 12 3 Tue 7 8".split())],
    {"id": 2, "type": "table", "x": 60, "y": 150, "w": 200, "h": 40, "xs": [0, 100, 200], "ys": [0, 20, 40], "cells": [[0, 0, 1, 2], [1, 0, 2, 1], [1, 1, 2, 2]], "stroke": "#161616", "sw": 1, "g": 2},
    cell(20, 2, 0, 120, 164, "Joined"), cell(21, 2, 1, 66, 184, "left"), cell(22, 2, 2, 166, 184, "=1+1"),
    text(30, [A(60, 230, 200, {"t": "Let "}, {"f": "\\overrightarrow{AB}=\\frac{1}{2}", "w": 48, "h": [16, 9], "d": "M0 0L48 0L48 25Z", "s": 1}, {"t": " be"}, at=[[60, 0, 76], [84, 0, 132], [138, 0, 150]])]),
    text(31, [A(60, 260, 60, {"f": "\\notacommand{x}", "w": 20, "h": [9, 3], "d": "M0 0L20 0L20 12L0 12Z", "s": 1})]),
    text(32, [A(75, 300, 185, {"t": "The first line is set in a "}, {"t": "little", "b": 1}), A(60, 315, 200, {"t": "and the second one is not."})]),
    {"id": 40, "type": "path", "kind": "figure", "d": "M300 300L400 300L400 302L300 302Z", "fill": "#161616", "box": [300, 300, 400, 302], "g": 3}, text(41, [A(296, 296, 8, {"t": "A"})], g=3, kind="figure_letter"),
    {"id": 50, "type": "mark", "x": 60, "y": 290, "w": 80, "h": 14, "fill": "#ffe45c", "layer": "notes", "by": "mark"},
    {"id": 51, "type": "path", "d": "M300 400L340 400L340 420Z", "fill": "#3355aa", "box": [300, 400, 340, 420], "layer": "notes", "by": "hand", "t": "see page 4"},
    {"id": 60, "type": "table", "x": 60, "y": 500, "w": 100, "h": 40, "xs": [0, 50, 100], "ys": [0, 20, 40], "cells": [[0, 0, 1, 1], [0, 1, 1, 2], [1, 0, 2, 1], [1, 1, 2, 2]], "tints": ["#ccddee", None, None, None], "stroke": "#161616", "sw": 1, "g": 6}, cell(61, 6, 0, 66, 514, "Blue"),
    {"id": 62, "type": "line", "x0": 60, "y0": 600, "x1": 260, "y1": 600, "stroke": "#161616", "sw": 1.2, "dots": 1},
    {"id": 63, "type": "path", "d": "M300 600L400 600L400 640Z", "fill": "#fff0cc", "box": [300, 600, 400, 640], "back": 1},
    {"id": 52, "type": "something new"}, {"id": 53, "type": "image", "x": 1, "y": 1, "w": 5, "h": 5, "src": "https://example.org/a.png"},
]
page = lambda name, items, **k: (T / name).write_text(json.dumps({"papershelf": "page", "together": 2, "page": {"w": 595, "h": 842, "items": items, **k}, "show": {"mark": True, "line": True, "hand": False}}), encoding="utf-8")
page("page-1.json", ITEMS); page("bad.json", 5); (T / "other.json").write_text('{"a": 1}')
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", str(P), "--folder", str(F)], cwd=ROOT, env=os.environ)
try:
    for _ in range(80):
        try:
            ask("api/where"); break
        except OSError:
            time.sleep(.1)
    r = ask("api/open", {"file": str(T / "other.json")}); ok("another JSON file is not a page", r[0] != 200 or "take=" not in r[1].get("page", "") or ask("api/take/" + r[1]["page"].split("take=")[1])[1].get("kind") != "page", r)
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=shutil.which("google-chrome") or None, args=["--no-sandbox"]); c = br.new_context(viewport={"width": 1280, "height": 800}); er = []

        def show(f, wait=True):
            u = ask("api/open", {"file": str(T / f), "title": "My page", "source": {"file": "abc", "title": "A photo", "page": 1}})[1]["page"]; p = c.new_page(); p.on("pageerror", lambda e: er.append(str(e)[:300])); p.goto(U + u)
            if wait: p.wait_for_function("typeof state!=='undefined'&&state.shapes.length&&!location.search.includes('take=')", timeout=20000)
            p.wait_for_timeout(2000); return p
        p = show("page-1.json"); S = p.evaluate("JSON.parse(JSON.stringify(state.shapes))"); K = 96 / 72; by = lambda t: [s for s in S if s["type"] == t]; near = lambda a, b, d=2: abs(a - b) < d
        t = {s["text"]: s for s in by("text")}
        g = by("table"); ok("a simple table is a real table", len(g) == 1 and g[0]["data"] == [["Day", "Rain", "Sun"], ["Mon", "12", "3"], ["Tue", "7", "8"]] and g[0]["headerRow"] is True, g)
        ok("it stands where it stood", near(g[0]["x"], 60 * K) and near(g[0]["w"], 180 * K) and near(g[0]["h"], 60 * K), g[0])
        ok("its words are not there twice", not {"Day", "Mon", "12"} & set(t), list(t))
        own = [s for s in S if s.get("grp") and s["grp"] == t["Joined"].get("grp")]; ok("one with joined cells comes as cells and words, in one group", len(own) == 6 and "=1+1" in t, [(s["type"], s.get("text")) for s in own])
        e = by("equation"); ok("a formula is an equation", len(e) == 1 and e[0]["latex"] == "\\overrightarrow{AB}=\\frac{1}{2}" and near(e[0]["x"], 84 * K, 12), e)
        ok("the words beside it are in its group", {"Let", "be"} <= {s.get("text") for s in S if s.get("grp") == e[0]["grp"]})
        ok("its arrow is drawn", p.evaluate("!TEX.render('\\\\overrightarrow{AB}\\\\widehat{ABC}\\\\Bigl(x\\\\Bigr)\\\\sum\\\\nolimits_{i=1}^{n}i',20,'#000').odd") and "path" in p.evaluate("TEX.render('\\\\overrightarrow{AB}',20,'#000').svg"))
        ok("a formula it cannot set keeps its printed form", any(s.get("name") == "Formula, as printed" and near(s["x"], 60 * K) and near(s["y"], 251 * K) for s in S), [s.get("name") for s in S])
        q = next((s for x, s in t.items() if "first line" in x), {}); ok("a paragraph is one text, set in, with its bold word", q.get("text", "").count("\n") == 1 and q["text"].startswith("\u00a0") and any(r[2].get("b") for r in q.get("rich", {}).get("r", [])), q)
        f = [s for s in S if s.get("name") == "Figure"]; ok("a figure moves with its letters", len(f) == 1 and f[0]["grp"] == t["A"]["grp"], f)
        h = [s for s in S if s.get("hidden")]; ok("handwriting is there, hidden", len(h) == 1 and h[0]["name"] == "Handwriting" and not next(s for s in S if s.get("name") == "Highlight").get("hidden"), h)
        tc = [s for s in S if s.get("name") == "Cell" and near(s["y"], 500 * K, 4)]; ok("a tinted cell keeps its colour", len(tc) == 2 and sorted(str(s.get("fill")).lower() for s in tc)[0] == "#ccddee", [(s.get("fill"), s["x"]) for s in tc])
        d = [s for s in S if s.get("name") == "Line to write on"]; ok("a line to write on is dotted", len(d) == 1 and d[0].get("dash") == "dotted", d)
        ok("a coloured ground lies under everything", S.index(next(s for s in S if str(s.get("fill")).lower() == "#fff0cc")) == 0)
        ok("nothing comes from the internet", not by("image"))
        ok("the page has its size", p.evaluate("[state.page.w,state.page.h].map(Math.round)") == [793, 1123])
        p.evaluate("undo()"); p.wait_for_timeout(300); ok("no broken state after undo", p.evaluate("Array.isArray(state.shapes)"))
        p = show("bad.json", False); ok("a damaged page says so", "not understood" in p.evaluate("document.body.innerText"), p.evaluate("document.body.innerText.slice(0,300)"))
        ok("no error in the window", not er, er); br.close()
finally:
    srv.terminate(); srv.wait(5); shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(good)} ok, {len(bad)} failed" + (": " + ", ".join(bad) if bad else ""))
sys.exit(bool(bad))
