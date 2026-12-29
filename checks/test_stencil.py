"""The window "Stencil for sandblasting" in a real browser: shapes, words, a picture file, bridges, warnings, and the saved files read by another program (ezdxf, when it is there).   python3 checks/test_stencil.py"""
from up import SLOW, up  # noqa: F401
import base64, io, os, re, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; PORT = "8971"; U = f"http://127.0.0.1:{PORT}/"; good = bad = 0; SHOTS = os.environ.get("SHOTS")
def ok(c, t):
    global good, bad
    if c: good += 1
    else: bad += 1; print("WRONG:", t)
tmp = Path(tempfile.mkdtemp()); env = {**os.environ, "LOCALAPPDATA": str(tmp), "XDG_DATA_HOME": str(tmp), "HOME": str(tmp), "PAPERSHELF_MODELS": str(tmp / "none")}; srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", PORT, "--folder", str(tmp / "d")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); up(srv)
def lines(path):
    """Closed lines of a DXF as {layer: [points]}, without any library."""
    t = Path(path).read_text().split("\n"); P = list(zip(t[::2], t[1::2])); out = {}; cur = None; v = {}; kind = ""
    for c, x in P:
        if c.strip() == "0":
            if v: cur.append((float(v["10"]), float(v["20"]))); v = {}
            kind = x; new = x == "POLYLINE"
            if x == "SEQEND": cur = None
        elif c == "8" and kind == "POLYLINE": cur = []; out.setdefault(x, []).append(cur)
        elif kind == "VERTEX" and c in ("10", "20"): v[c] = x
    return out
span = lambda L: (min(p[0] for l in L for p in l), min(p[1] for l in L for p in l), max(p[0] for l in L for p in l), max(p[1] for l in L for p in l))
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(args=["--no-sandbox"]); p = b.new_page(viewport={"width": 1280, "height": 820}, accept_downloads=True); errs = []; p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.goto(U + "flowcraft-pro.html?new=1"); p.wait_for_timeout(1500); p.keyboard.press("Escape")
        shot = lambda n: SHOTS and p.screenshot(path=f"{SHOTS}/{n}.png"); notes = lambda: p.inner_text("#fcSt .notes"); done = lambda: (p.wait_for_timeout(330), p.wait_for_function("!/Working/.test(document.querySelector('#fcSt').innerText)", timeout=60000)); put = lambda k, v: (p.fill(f"#fcSt [data-k={k}]", str(v)), done())
        def save(k):
            with p.expect_download() as d: p.click(f"#fcSt [data-{k}]")
            f = tmp / d.value.suggested_filename; d.value.save_as(f); return f
        p.evaluate("makeStencil()"); p.wait_for_selector("#fcSt"); done(); ok("page is empty" in p.inner_text("#fcSt .see"), "an empty page"); ok(p.is_disabled("#fcSt [data-dxf]"), "nothing to save"); p.keyboard.press("Escape")
        p.evaluate("""()=>{const a=(t,x,y,w,h,o)=>{const s=makeShape({t,w,h},0,0);Object.assign(s,{x,y},o);state.shapes.push(s)};a('ellipse',100,100,400,400,{fill:'none',stroke:'#000000',strokeW:40,text:''});a('text',180,230,240,140,{text:'BOA',fontSize:110,fill:'none',stroke:'none',tColor:"#000000"});sel=new Set();renderAll()}"""); p.wait_for_timeout(500)
        p.evaluate("makeStencil()"); done(); put("size", 440); put("margin", 20); shot("s1"); n = notes(); ok("stand alone" in n and "Cutting way" in n, "film: " + n); f = save("dxf"); D = lines(f); s = span(D["CUT"]); ok(f.name == "stencil 480 x 480 mm.dxf", f.name); ok(all(abs(a - b) < .4 for a, b in zip(s, (20, 20, 460, 460))) and span(D["FRAME"]) == (0, 0, 480, 480), f"sizes in mm {s}")
        p.select_option("#fcSt [data-k=kind]", "plate"); done(); shot("s2"); n = notes(); ok("bridge" in n and "stand alone" not in n, "plate: " + n); D2 = lines(save("dxf"))
        try:
            from ezdxf import recover; from shapely.geometry import Polygon
            doc, a = recover.readfile(str(tmp / "stencil 480 x 480 mm.dxf")); G = [Polygon([(v.dxf.location.x, v.dxf.location.y) for v in e.vertices]) for e in doc.modelspace() if e.dxf.layer == "CUT"]; ok(not a.errors and all(e.is_closed for e in doc.modelspace()), "another program reads it"); ok(all(x.is_valid for x in G) and not any(x.contains(y) for x in G for y in G if x is not y), "no piece can fall out, no line crosses itself")
        except ImportError: print("ezdxf or shapely is missing: the file was not read by another program")
        t = save("svg").read_text(); ok('width="480mm"' in t and 'viewBox="0 0 480 480"' in t and 'fill="#000000"' in t, "SVG in mm"); p.check("#fcSt [data-k=lines]"); ok('fill="none" stroke="#ff0000"' in save("svg").read_text(), "SVG as lines")
        put("size", 40); n = notes(); ok("thinner than 1 mm" in n, "too small: " + n); shot("s3"); p.select_option("#fcSt [data-k=kind]", "film"); p.check("#fcSt [data-k=widen]"); done(); ok("blasted place" not in notes(), "made wide enough: " + notes()); p.uncheck("#fcSt [data-k=widen]"); p.select_option("#fcSt [data-k=kind]", "plate"); put("size", "") ; ok("size is missing" in p.inner_text("#fcSt .see"), "no size"); put("size", 300)
        from PIL import Image, ImageDraw
        im = Image.new("RGB", (900, 600), "white"); q = ImageDraw.Draw(im); q.polygon([(100, 100), (800, 100), (100, 500)], fill="black"); q.polygon([(200, 160), (500, 160), (200, 330)], fill="white"); im.save(tmp / "logo.png"); p.set_input_files("#fcSt input[type=file]", str(tmp / "logo.png")); done(); s = span(lines(save("dxf"))["CUT"]); ok(abs(s[2] - s[0] - 300) < .6 and abs(s[3] - s[1] - 300 * 401 / 701) < 1, f"a picture file {s}"); p.check("#fcSt [data-k=flip]"); done(); L = lines(save("dxf"))["CUT"]; q = [y for l in L for x, y in l if x < span(L)[0] + 3]; ok(max(q) - min(q) < 6, f"turned left to right {q}"); ok("thinner" not in notes(), "the point of a triangle is no warning: " + notes()); shot("s4")
        p.check("#fcSt [data-k=invert]"); done(); ok("Cutting way" in notes(), "light parts"); p.keyboard.press("Escape"); p.wait_for_timeout(200); ok(not p.evaluate("document.querySelector('#fcSt').open"), "closes"); ok(p.evaluate("state.shapes.length") == 2, "the drawing is as before"); p.evaluate("makeStencil()"); done(); ok(p.input_value("#fcSt [data-k=size]") == "300" and p.is_checked("#fcSt [data-k=flip]"), "sizes are kept"); ok(p.evaluate("document.querySelector('[data-tool=stencil]')&&document.querySelector('[data-act=stencil]')") is not None, "in both menus"); ok(not errs, errs); b.close()
finally: srv.terminate()
print(f"{good} right, {bad} wrong"); sys.exit(bad > 0)
