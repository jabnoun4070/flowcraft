"""PowerPoint files from Pro and Poster: is the file whole, are words words and arrows tied, does it look like the drawing, is the drawing left alone.
Needs Chrome and playwright; the looks are compared only if LibreOffice, pdftoppm, Pillow and numpy are there."""
from up import SLOW, up  # noqa: F401
import posixpath, base64, io, json, os, re, shutil, subprocess, sys, tempfile, time, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; HERE = ROOT / "checks/pptx"; PORT = "8966"; U = f"http://127.0.0.1:{PORT}/"; good = bad = 0
A, P, R = "{http://schemas.openxmlformats.org/drawingml/2006/main}", "{http://schemas.openxmlformats.org/presentationml/2006/main}", "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
def ok(c, t):
    global good, bad
    if c: good += 1
    else: bad += 1; print("WRONG:", t)
try: from PIL import Image, ImageChops; import numpy as np; LOOK = bool(shutil.which("soffice") and shutil.which("pdftoppm"))
except ImportError: LOOK = False
MAKE = """async([app,o])=>{const m=await import('/flowcraft-pptx-make.js'),S=()=>JSON.stringify(app==='pro'?doc.pages.map((p,i)=>i===doc.cur?state:p.state):doc),b=S(),r=await m.makePptx({app,fonts:'keep',pages:null,title:'T & <x>',...o}),u=new Uint8Array(await r.blob.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));return {file:btoa(s),w:r.w,h:r.h,notes:r.notes,fonts:r.fonts,same:b===S()}}"""
DRAWN = {"poster": """async()=>{const c=doc.canvas;_exportImgMap=await inlineImageMap();const d=exportDefs();const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${c.w}" height="${c.h}">${d?`<defs>${d}</defs>`:""}<foreignObject width="100%" height="100%">${exportHTML()}</foreignObject></svg>`;_exportImgMap=null;const i=new Image();i.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg);await i.decode();const v=document.createElement('canvas');v.width=c.w;v.height=c.h;v.getContext('2d').drawImage(i,0,0);return v.toDataURL().split(',')[1]}""",
         "pro": """async()=>{const M=(await inlineImageMap()).map,x=exportSVGString(false,2,M),i=new Image();i.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(x.str);await i.decode();const c=document.createElement('canvas');c.width=x.w;c.height=x.h;c.getContext('2d').drawImage(i,0,0,c.width,c.height);return c.toDataURL().split(',')[1]}"""}
def whole(b, t):
    z = zipfile.ZipFile(io.BytesIO(b)); names = set(z.namelist()); ok(z.testzip() is None, t + ": the zip is sound"); types = z.read("[Content_Types].xml").decode(); out = []
    for n in names:
        if n.endswith((".xml", ".rels")): ET.fromstring(z.read(n))
        if n.endswith(".rels"):
            base = os.path.dirname(os.path.dirname(n))
            for r in ET.fromstring(z.read(n)): ok(posixpath.normpath(posixpath.join(base, r.get("Target"))) in names, f"{t}: {r.get('Target')} is in the file")
    for n in sorted(x for x in names if re.match(r"ppt/slides/slide\d+\.xml$", x)):
        s = ET.fromstring(z.read(n)); ids = [e.get("id") for e in s.iter(P + "cNvPr")]; ok(len(ids) == len(set(ids)), t + ": every thing has its own number"); ok(f"/{n}" in types, t + ": the slide is announced")
        ok(all(e.get("id") in ids for k in ("stCxn", "endCxn") for e in s.iter(A + k)), t + ": arrows hold on to things that exist")
        rel = {r.get("Id") for r in ET.fromstring(z.read(n.replace("slides/", "slides/_rels/") + ".rels"))}; ok(all(e.get(R + "embed") in rel for e in s.iter(A + "blip")), t + ": every picture is there")
        ok(all(int(e.get(k)) >= 0 for e in s.iter(A + "ext") if e.get("cx") for k in ("cx", "cy")), t + ": no size below zero"); ok(all(100 <= int(e.get("sz")) <= 400000 for e in s.iter(A + "rPr") if e.get("sz")), t + ": letters of a size PowerPoint takes")
        ok(all(0 <= int(e.get("pos")) <= 100000 for e in s.iter(A + "gs")), t + ": colour runs from 0 to 100"); out.append(s)
    return out
def words(s): return " ".join("".join(x.text or "" for x in p.iter(A + "t")) for p in s.iter(A + "p"))
tmp = Path(tempfile.mkdtemp()); env = {**os.environ, "LOCALAPPDATA": str(tmp), "XDG_DATA_HOME": str(tmp)}; srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", PORT, "--folder", str(tmp / "d")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL); up(srv); looks = []
try:
    with sync_playwright() as pw:
        chrome = next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None); b = pw.chromium.launch(executable_path=chrome, args=["--no-sandbox"]); ctx = b.new_context(viewport={"width": 1366, "height": 800}, accept_downloads=True); errs = []
        def page(u):
            p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.on("dialog", lambda d: d.accept()); p.goto(U + u); p.wait_for_timeout(1800); p.keyboard.press("Escape"); p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); return p
        def one(p, app, name, limit, **o):
            t = f"{app} {name}"; r = p.evaluate(MAKE, [app, o]); f = base64.b64decode(r["file"]); S = whole(f, t); ok(r["same"], t + ": the drawing is as before"); looks.append((app, name, f, base64.b64decode(p.evaluate(DRAWN[app])) if LOOK else None, limit)); return S, r
        p = page("flowcraft-pro.html")
        LIMITS = {"kinds": 1.6, "looks": 2.4, "words": 3.4, "lines": 1.6, "charts": 1.0}
        for n, lim in LIMITS.items():
            p.evaluate((HERE / f"pro-{n}.js").read_text("utf-8")); p.wait_for_timeout(400); S, r = one(p, "pro", n, lim); s = S[0]; w = words(s)
            if n == "kinds": ok(all(k in w for k in "rect pill hexagon cloudshape shieldShape frame".split()), "the words are words"); names = [e.get("prst") for e in s.iter(A + "prstGeom")]; ok({"rect", "roundRect", "ellipse"} <= set(names), f"figures keep their names: {set(names)}")
            if n == "looks": ok(len(list(s.iter(A + "gradFill"))) >= 6, "colour runs stay colour runs"); ok(len(list(s.iter(A + "outerShdw"))) == 2 and len(list(s.iter(A + "glow"))) == 1, "shadow and glow are those of PowerPoint")
            if n == "words":
                ok("supercalifragilisticexpialidocious_word_without_spaces" in w and "مرحبا بكم في هذا العرض" in w and "漢字" in w, "all words are there"); ok(len(list(s.iter(A + "buChar"))) == 4 and len(list(s.iter(A + "buAutoNum"))) == 2, "points and numbers are real lists"); ok(any(e.get("rtl") == "1" for e in s.iter(A + "pPr")), "Arabic goes from right to left")
                R1 = list(s.iter(A + "rPr")); ok(any(e.get("baseline") == "30000" for e in R1) and any(e.get("strike") for e in R1) and any(e.find(A + "highlight") is not None for e in R1), "raised, struck out and marked words"); ok(sum(1 for q in s.iter(A + "p") if "quick brown fox" in "".join(x.text or "" for x in q.iter(A + "t"))) == 4 and not any(q.find(A + "br") is not None for q in s.iter(A + "p") if "quick brown" in "".join(x.text or "" for x in q.iter(A + "t"))), "a paragraph is one paragraph, not a row of lines")
            if n == "lines": ok(len(list(s.iter(A + "stCxn"))) >= 14 and len(list(s.iter(P + "cxnSp"))) >= 18, "arrows are arrows, tied to their boxes"); ok(sum(1 for e in s.iter(A + "tailEnd")) >= 14, "with heads")
        r = p.evaluate(MAKE, ["pro", {"fonts": "office"}]); whole(base64.b64decode(r["file"]), "office fonts"); f = {e.get("typeface") for e in whole(base64.b64decode(r["file"]), "x")[0].iter(A + "latin")}; ok(f <= {"Arial", "Times New Roman", "Consolas", "Courier New", "Segoe UI Emoji"}, f"only fonts that every computer has: {f}"); ok(not r["fonts"], "nothing to install")
        # pages of several sizes, an empty one between them, from the menu
        p.evaluate("""()=>{doc.pages.splice(1);doc.cur=0;state.page={x:0,y:0,w:1280,h:720,bg:'#ffffff'};state.conns=[];state.shapes=[makeShape({t:'rect',w:200,h:90,text:'one'},300,300)];renderAll();addPage();state.page={x:10,y:10,w:794,h:1123,bg:'#FFF4DE'};state.shapes=[makeShape({t:'table',w:1,h:1},397,300)];renderAll();addPage();renderAll();addPage();delete state.page;state.shapes=[makeShape({t:'image',w:90,h:60,href:'data:image/png;base64,AAAA'},0,0),makeShape({t:'text',w:300,h:60,text:'a\\u0000b\\ud800c & <d>'},300,0)];renderAll()}"""); r = p.evaluate(MAKE, ["pro", {}]); S = whole(base64.b64decode(r["file"]), "pages"); ok(len(S) == 3 and [round(r["w"]), round(r["h"])] == [1280, 720], "each page with something on it is a slide"); ok(len(list(S[1].iter(A + "tbl"))) == 1 and "Alpha" in words(S[1]), "a table is a table"); ok("abc & <d>" in words(S[2]), "signs that a file cannot hold are left out"); ok(r["notes"], "a broken picture is told")
        p.click("#exportBtn"); p.click('#exportMenu [data-act="pptx"]'); p.wait_for_selector("#fcPptx[open]"); p.screenshot(path=str(tmp / "ask.png"))
        with p.expect_download() as d: p.click("#fcPptx [data-ok]")
        ok(d.value.suggested_filename.endswith(".pptx") and len(whole(Path(d.value.path()).read_bytes(), "menu")) == 3, "saved from the menu"); p.wait_for_timeout(300); ok(not p.locator("#fcPptx").count(), "the question is gone"); p.click("#exportBtn"); p.click('#exportMenu [data-act="pptx"]'); p.wait_for_selector("#fcPptx[open]"); p.keyboard.press("Escape"); p.wait_for_timeout(200); ok(not p.locator("#fcPptx").count(), "Escape leaves"); p.close()
        p = page("flowcraft-poster.html")
        for n, lim in {"looks": 3.0, "more": 3.2}.items():
            p.evaluate("()=>{doc.layers=[]}"); p.evaluate((HERE / f"poster-{n}.js").read_text("utf-8")); p.wait_for_timeout(700); S, r = one(p, "poster", n, lim); s = S[0]; w = words(s)
            if n == "looks": ok("Gradient text and outline" in w and any(e.find(A + "gradFill") is not None for e in s.iter(A + "rPr")), "words with a colour run stay words"); ok(len(list(s.iter(P + "pic"))) == 3, "only the 3D look, the tilted one and the picture are pictures")
            if n == "more": ok(len(list(s.iter(A + "srcRect"))) >= 5, "pictures are cropped, not cut"); ok("upper case spaced" in w and any(e.get("cap") == "all" for e in s.iter(A + "rPr")), "capitals are a look, not other words")
        p.click("#exportBtn"); p.click("#pptxBtn"); p.wait_for_selector("#fcPptx[open]")
        with p.expect_download() as d: p.click("#fcPptx [data-ok]")
        ok(len(whole(Path(d.value.path()).read_bytes(), "menu")) == 1, "a poster is one slide"); ok(not errs, f"no error in the pages: {errs[:3]}")
finally: srv.terminate()
if LOOK:
    for app, n, f, d, _ in looks: (tmp / f"{app}-{n}.pptx").write_bytes(f); (tmp / f"{app}-{n}-a.png").write_bytes(d)
    subprocess.run(["soffice", "--headless", "--convert-to", "pdf", "--outdir", str(tmp)] + [str(tmp / f"{a}-{n}.pptx") for a, n, *_ in looks], capture_output=True)
    for app, n, f, d, lim in looks:
        a = Image.open(tmp / f"{app}-{n}-a.png").convert("RGB"); subprocess.run(["pdftoppm", "-r", "96", "-png", "-singlefile", "-scale-to-x", str(a.width), "-scale-to-y", str(a.height), str(tmp / f"{app}-{n}.pdf"), str(tmp / f"{app}-{n}-b")]); q = tmp / f"{app}-{n}-b.png"; ok(q.exists(), f"{app} {n}: another program opens it")
        if q.exists(): w = float((np.asarray(ImageChops.difference(a, Image.open(q).convert("RGB").resize(a.size))).max(2) > 90).mean() * 100); ok(w <= lim, f"{app} {n}: looks like the drawing, {w:.2f}% is different, {lim} allowed")
print(f"{good} right, {bad} wrong" + ("" if LOOK else " (looks not compared: LibreOffice is not here)")); shutil.rmtree(tmp, ignore_errors=True) if not bad else print(tmp); sys.exit(bool(bad))
