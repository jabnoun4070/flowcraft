"""Animate, in a real browser: the order, copies of a page, the player, the web page, the GIF, the slides. Needs playwright, Chrome, pillow and lxml: python checks/test_animate.py"""
from up import SLOW, up  # noqa: F401
import io, json, os, re, shutil, subprocess, sys, tempfile, time, zipfile
from pathlib import Path
from lxml import etree
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
T = Path(tempfile.mkdtemp()); os.environ.update(LOCALAPPDATA=str(T / "app"), HOME=str(T / "home")); (T / "home").mkdir()
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", "8937", "--folder", str(T / "docs")], cwd=ROOT, stdout=subprocess.DEVNULL); up(srv)
U, good, bad, log = "http://127.0.0.1:8937/flowcraft-pro.html", [], [], []


def ok(name, x, more=""):
    (good if x else bad).append(name); print("ok  " if x else "FAIL", name, "" if x else str(more)[:400], flush=True)


try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=shutil.which("google-chrome"), args=["--no-sandbox"]); c = b.new_context(viewport={"width": 1360, "height": 820}, accept_downloads=True)
        c.route(lambda u: not u.startswith("http://127.0.0.1:8937/") and not u.startswith("file:"), lambda r: r.abort())

        def page(template=""):
            p = c.new_page(); p.on("pageerror", lambda e: log.append(str(e))); p.on("dialog", lambda d: d.accept()); p.goto(U + "?new=1"); p.wait_for_timeout(2300)
            if template: p.evaluate("t=>FCStarters._sets.pro.find(x=>x.id===t).build()", template)
            p.evaluate("FCStarters.close()"); p.wait_for_timeout(300); return p

        def steps(p): return [t.strip() for t in p.locator("#fcAnim .what span").all_inner_texts()]

        def take(p, k):
            with p.expect_download(timeout=120000) as d: p.click(f"#fcAnim [data-{k}]")
            f = T / d.value.suggested_filename; d.value.save_as(f); p.wait_for_function("!document.querySelector('#fcAnim .ex .b').disabled"); return f
        p = page("flowchart"); p.keyboard.press("Control+Shift+A"); p.wait_for_selector("#fcAnim li")
        ok("the order follows the arrows", steps(p) == ["Request arrives", "Read the request", "Is it complete?", "Ask for the missing part", "Handle it", "Done"], steps(p))
        seen = lambda: p.evaluate("[...document.querySelectorAll('#fcAnim .film svg > g > g')].length")
        n = [];
        for i in range(6): p.locator("#fcAnim .no").nth(i).click(); p.wait_for_timeout(900); n.append(seen())
        ok("each step adds its thing and its arrows", n == [1, 3, 5, 8, 10, 12], n)
        p.locator("#fcAnim li input").nth(0).fill("It begins"); p.keyboard.press("Tab"); p.wait_for_timeout(400); p.locator("#fcAnim li select").nth(1).select_option("800")
        p.locator("#fcAnim [data-d]").nth(3).click(); p.wait_for_timeout(400); ok("a step can be moved", steps(p)[3:5] == ["Handle it", "Ask for the missing part"], steps(p))
        p.locator("#fcAnim [data-j]").nth(5).click(); p.wait_for_timeout(400); ok("two steps become one", len(steps(p)) == 5 and p.locator("#fcAnim .how select").input_value() == "own", steps(p))
        ok("words and times stay", p.evaluate("state.anim.steps[0].say") == "It begins" and p.evaluate("state.anim.steps[1].ms") == 800, p.evaluate("JSON.stringify(state.anim)"))
        # a copy: what differs glides
        p.click("#fcAnim [data-copy]"); p.wait_for_timeout(300)
        ok("the copy keeps the numbers of its things", p.evaluate("doc.pages.length===2 && doc.cur===1 && doc.pages[0].state.shapes.map(s=>s.id).join()===state.shapes.map(s=>s.id).join() && state.anim.line===doc.pages[0].state.anim.line"))
        p.evaluate("()=>{const s=state.shapes.find(s=>s.text==='Handle it');window.X0=s.x;s.x+=300;s.fill='#FF0000';const g=state.shapes.find(s=>s.text==='Done');state.shapes=state.shapes.filter(s=>s!==g);state.conns=state.conns.filter(c=>c.to.shapeId!==g.id);renderAll()}")
        p.keyboard.press("Control+Shift+A"); p.wait_for_selector("#fcAnim li[data-n]"); ok("both pages are one film", p.locator("#fcAnim li[data-n]").count() == 6)
        half = p.evaluate("""async()=>{const m=await import('./flowcraft-play.js'),a=await import('./flowcraft-animate.js'),f=await a.Film.film([0,1]),h=document.createElement('div');document.body.append(h);const s=m.scene(h,f),n=f.steps.length-1,x=()=>{const g=[...s.svg.querySelectorAll('svg > g > g')].find(g=>/Handle it/.test(g.textContent));return [g.getBoundingClientRect().x-s.svg.getBoundingClientRect().x,(g.outerHTML.match(/fill="(rgb[^"]+|#[0-9A-Fa-f]{6})"/)||[])[1]]};const o=[];for(const t of [0,.5,1]){s.show(n,t);o.push(x())}h.remove();return o}""")
        ok("a moved box is halfway at half time, also in its colour", half[1] and abs(half[1][0] - (half[0][0] + half[2][0]) / 2) < 3 and half[1][1].startswith("rgb(") and half[2][1].upper() == "#FF0000", half)
        w = take(p, "web"); g = take(p, "gif"); s = take(p, "ppt")
        q = c.new_page(); q.on("pageerror", lambda e: log.append("web page: " + str(e))); q.goto(w.as_uri()); q.wait_for_selector(".fcp-n")
        ok("the web page stands alone", q.inner_text(".fcp-n") == "1 / 6" and "It begins" in q.inner_text(".fcp-say") and not re.search(r'(src|href)="(?!data:|#)', w.read_text()), q.inner_text("body"))
        q.keyboard.press("ArrowRight"); q.wait_for_timeout(900); a1 = q.inner_text(".fcp-n"); q.keyboard.press("End"); a2 = q.inner_text(".fcp-n"); q.keyboard.press("Home"); q.click(".fcp-b[title=Play]"); q.wait_for_timeout(4200)
        ok("keys and Play work there", a1 == "2 / 6" and a2 == "6 / 6" and q.inner_text(".fcp-n")[0] in "34", [a1, a2, q.inner_text(".fcp-n")]); q.close()
        im = Image.open(g); d = []
        for i in range(im.n_frames): im.seek(i); d.append(im.info["duration"])
        ok("the GIF has its pictures and stays on each step", im.size[0] == 720 and im.n_frames > 30 and max(d) >= 1500 and im.info.get("loop") == 0, [im.size, im.n_frames, max(d)])
        z = zipfile.ZipFile(s); X = sorted((n for n in z.namelist() if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)), key=lambda n: int(re.search(r"(\d+)\.xml", n)[1])); [etree.fromstring(z.read(n)) for n in z.namelist() if n.endswith((".xml", ".rels"))]
        N = [set(re.findall(r'name="(!![^"]+)"', z.read(n).decode())) for n in X]
        ok("one slide for each step, with the same names from one to the next", len(X) == 6 and all(a & e for a, e in zip(N, N[1:])) and all("p159:morph" in z.read(n).decode() for n in X[1:]) and "morph" not in z.read(X[0]).decode(), [len(X), N[:2]])
        p.close()
        # the three examples
        for t, n in (("pointer-steps", 6), ("sharding-steps", 7), ("queue-steps", 6)):
            p = page(t); p.wait_for_timeout(400); ok(f"{t}: {n} pages, the first in front", p.evaluate("[doc.pages.length,doc.cur]") == [n, 0]); p.keyboard.press("Control+Shift+A"); p.wait_for_selector("#fcAnim li[data-n]")
            ok(f"{t}: every step has its words", p.locator("#fcAnim li[data-n]").count() == n and all(p.locator("#fcAnim li[data-n] input").nth(i).input_value() for i in range(n)))
            if t == "sharding-steps":
                r = p.evaluate("(async()=>{const a=await import('./flowcraft-animate.js'),f=await a.Film.film([0,1]);return f.pages[0].parts.filter(x=>x[0][0]==='c').map(x=>x[1].match(/ d=\"([^\"]+)/)[1])})()"); w_ = p.evaluate("state.conns.map(c=>connMarkup(c,true).match(/ d=\"([^\"]+)/)[1])")
                ok("arrows of a page never take the way of another page", r == w_, [r, w_])
            p.close()
        # nothing to animate, one thing, hidden things, no arrows
        p = page(); p.evaluate("openAnimate()"); p.wait_for_timeout(600); ok("an empty page says so", p.locator("#fcAnim").count() == 0)
        p.evaluate("()=>{for(const [t,x,y,h] of [['B',300,10,0],['A',10,12,0],['C',10,200,0],['no',600,300,1]]){const s=makeShape({t:'rect',w:80,h:50,text:t},x,y);s.hidden=!!h;state.shapes.push(s)}renderAll();openAnimate()}"); p.wait_for_selector("#fcAnim li")
        ok("without arrows, the order of reading, and nothing hidden", steps(p) == ["A", "B", "C"], steps(p))
        p.click("#fcAnim [data-pick]"); p.wait_for_timeout(200); u = p.locator("#fcAnim .u"); u.nth(2).click(); u.nth(0).click(); p.click("#fcAnim [data-pick]"); p.wait_for_timeout(400); ok("clicked in one's own order", [x.split(",")[0] for x in steps(p)] == ["C", "B"] and "A" in steps(p)[1], steps(p))
        ok("no error on any page", not log, log); b.close()
finally: srv.terminate(); time.sleep(.3); shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(good)} passed, {len(bad)} failed"); sys.exit(bool(bad))
