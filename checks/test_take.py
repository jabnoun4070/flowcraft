"""A figure from another program: a page and a border become shapes. python checks/test_take.py
The PDF is written here: a figure placed at half its size, a gradient, a letter of mathematics, and a line of text at the edge that must stay out."""
import json, os, shutil, struct, subprocess, sys, tempfile, time, urllib.error, urllib.request, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
T = Path(tempfile.mkdtemp())
os.environ.update(LOCALAPPDATA=str(T / "app"), HOME=str(T / "home"), USERPROFILE=str(T / "home"), PAPERSHELF_MODELS=str(T / "shelfhome"))
(T / "home").mkdir()
P, F = 8947, T / "FlowCraft"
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


def pdf(to):
    page = (b"BT /F1 11 Tf 60 745 Td (This line of the text runs over the top edge of the figure and must stay out.) Tj ET\n"
            b"q .5 0 0 .5 100 600 cm /X1 Do Q\n"
            b"q 300 600 80 60 re W n /S1 sh Q\n"
            b"BT /F2 12 Tf 320 680 Td <0001> Tj ET\n"
            b"BT /F1 11 Tf 100 500 Td (A paragraph far below.) Tj ET\n")
    form = b"1 0 0 RG .9 .95 1 rg 2 w 10 10 200 100 re B 0 g BT /F1 24 Tf 40 50 Td (Half size) Tj ET\n"
    cmap = b"/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /A def 1 begincodespacerange <0000> <ffff> endcodespacerange 1 beginbfchar <0001> <D835DC65> endbfchar endcmap end end"
    S = lambda d, b: b"<<" + d + b"/Length %d>>stream\n" % len(b) + b + b"\nendstream"
    O = [b"<</Type/Catalog/Pages 2 0 R>>", b"<</Type/Pages/Kids[3 0 R]/Count 1>>",
         b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R/Resources<</Font<</F1 5 0 R/F2 8 0 R>>/XObject<</X1 6 0 R>>/Shading<</S1 7 0 R>>>>>>",
         S(b"", page), b"<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>",
         S(b"/Type/XObject/Subtype/Form/BBox[0 0 220 120]/Resources<</Font<</F1 5 0 R>>>>", form),
         b"<</ShadingType 2/ColorSpace/DeviceRGB/Coords[300 0 380 0]/Function<</FunctionType 2/Domain[0 1]/C0[1 0 0]/C1[0 0 1]/N 1>>/Extend[true true]>>",
         b"<</Type/Font/Subtype/Type0/BaseFont/STIXMath/Encoding/Identity-H/ToUnicode 9 0 R/DescendantFonts[<</Type/Font/Subtype/CIDFontType2/BaseFont/STIXMath/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/DW 600/FontDescriptor 10 0 R>>]>>",
         S(b"", cmap), b"<</Type/FontDescriptor/FontName/STIXMath/Flags 4/ItalicAngle 0/Ascent 800/Descent -200/CapHeight 700/StemV 80/FontBBox[0 -200 1000 800]>>"]
    out, at = b"%PDF-1.5\n", []
    for n, o in enumerate(O, 1):
        at.append(len(out))
        out += b"%d 0 obj" % n + o + b"endobj\n"
    x = len(out)
    out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(O) + 1) + b"".join(b"%010d 00000 n \n" % a for a in at) + b"trailer<</Size %d/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF" % (len(O) + 1, x)
    to.write_bytes(out)


def png(to, w=60, h=40):
    c = lambda k, b: struct.pack(">I", len(b)) + k + b + struct.pack(">I", zlib.crc32(k + b))
    to.write_bytes(b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + c(b"IDAT", zlib.compress(b"".join(b"\0" + b"\x20\x80\xc0" * w for _ in range(h)))) + c(b"IEND", b""))


pdf(T / "book.pdf"); png(T / "photo.png"); (T / "sort.py").write_text("def f(a):\n    if a > 2:\n        return a\n    return 0\n"); (T / "note.docx").write_bytes(b"PK\3\4 no")
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", str(P), "--folder", str(F)], cwd=ROOT, env=os.environ)
try:
    for _ in range(80):
        try:
            ask("api/where"); break
        except OSError:
            time.sleep(.1)
    end = time.monotonic() + 8
    while not (T / "app/FlowCraftApp/together.json").is_file() and time.monotonic() < end: time.sleep(.2)
    ok("the card says what it can take", json.loads((T / "app/FlowCraftApp/together.json").read_text())["does"] == ["figure", "code", "page", "exam"])
    for name, q in (("a kind it cannot draw", {"file": str(T / "note.docx")}), ("a file that is not there", {"file": str(T / "no.pdf")}), ("a wrong border", {"file": str(T / "book.pdf"), "box": [5, 5, 5, 9]})):
        r = ask("api/open", q); ok("refused: " + name, r[0] == 400 and r[1]["error"], r)
    src = {"file": "abc", "title": "A book", "page": 3, "other": "x"}
    give = lambda **q: ask("api/open", {"title": "My figure", "source": src, **q})[1]["page"]
    page = give(file=str(T / "book.pdf"), page=1, box=[95, 50, 400, 200]); token = page.split("take=")[1]
    m = ask("api/take/" + token)[1]; ok("what comes is told without the place of the file", m["kind"] == "pdf" and m["name"] == "book.pdf" and "path" not in m and m["source"] == {"file": "abc", "title": "A book", "page": 3}, m)
    with sync_playwright() as pw:
        br = pw.chromium.launch(executable_path=shutil.which("google-chrome") or None, args=["--no-sandbox"]); c = br.new_context(viewport={"width": 1280, "height": 800}); er = []

        def show(u):
            p = c.new_page(); p.on("pageerror", lambda e: er.append(str(e)[:300])); p.goto(U + u)
            p.wait_for_function("typeof state!=='undefined'&&(state.shapes.length||document.querySelector('#fcMake[open]'))&&!location.search.includes('take=')", timeout=20000); p.wait_for_timeout(2500); return p
        p = show(page); S = p.evaluate("state.shapes.map(s=>({t:s.type,x:s.x,y:s.y,w:s.w,h:s.h,text:s.text||'',size:s.fontSize||s.size||0,i:JSON.stringify(s)}))"); t = {s["text"]: s for s in S if s["text"]}
        ok("the text around it stays out", set(t) == {"Half size", "x"}, list(t))
        ok("words of a figure placed at half size have half the size", abs((t["Half size"]["size"] or 0) - 16) < 1.5, t.get("Half size"))
        ok("a letter of mathematics is a plain slanted letter", "x" in t and ("italic" in t["x"]["i"].lower() or '"i":true' in t["x"]["i"]), t.get("x"))
        g = [s for s in S if s["t"] == "image"]; ok("a gradient comes as a picture of its own size", len(g) == 1 and abs(g[0]["w"] - 107) < 5 and abs(g[0]["h"] - 80) < 5, g)
        ok("the box is a shape", any(s["t"] == "path" and abs(s["w"] - 133) < 3 for s in S), S)
        ok("the page is as large as the piece", p.evaluate("[state.page.w,state.page.h].map(Math.round)") == [407, 200], p.evaluate("state.page"))
        ok("the token works once", ask("api/take/" + token)[0] == 404)
        p.wait_for_timeout(2500); row = ask("api/table", {"table": "projects", "do": "select", "row": {}, "where": []})[1].get("rows") or []
        f = next(F.glob("My figure*.flowcraft")); head = json.loads(f.open(encoding="utf-8").readline().rstrip().rstrip(",") + "}")["meta"]
        ok("the project knows its book", head.get("source") == {"file": "abc", "title": "A book", "page": 3}, head)
        # a text of Papershelf shows it: from now on a sharp picture follows each change
        lib = T / "lib"; (lib / "together").mkdir(parents=True); (lib / "source.json").write_text(json.dumps({"folder": str(T)})); (T / "shelfhome").mkdir()
        (T / "shelfhome/together.json").write_text(json.dumps({"program": "papershelf", "version": "2.5.0", "together": 2, "start": [], "library": str(lib)}))
        change = "pushHistory();state.shapes[0].x+=3;renderAll();scheduleAutosave()"; sharp = F / ".flowcraft-more/figures" / (head["id"] + ".png")
        p.evaluate(change); p.wait_for_timeout(6000); ok("not used: no sharp picture", not sharp.exists())
        (lib / "together/uses.json").write_text(json.dumps({"projects": [head["id"]]})); p.evaluate(change); p.wait_for_timeout(6000); ok("used: a sharp picture is kept", sharp.is_file())
        if sharp.is_file():
            b = sharp.read_bytes(); w = struct.unpack(">I", b[16:20])[0]; k = b.index(b"pHYs"); d = struct.unpack(">I", b[k + 4:k + 8])[0] * .0254; h = json.loads(f.open(encoding="utf-8").readline().rstrip().rstrip(",") + "}")["meta"]
            ok("it tells its true size and the state it shows", abs(w / d * 96 - 407) < 2 and w > 1200 and h["updated_at"].encode() in b[:400], (w, d))
        p.close()
        p = show(give(file=str(T / "photo.png"), box=[10, 10, 50, 30])); ok("a picture is cut to its border", p.evaluate("[state.shapes.length,state.shapes[0].type,state.shapes[0].w,state.shapes[0].h]") == [1, "image", 40, 20], p.evaluate("state.shapes.map(s=>[s.type,s.w,s.h])")); p.close()
        p = show(give(file=str(T / "sort.py"))); ok("a program opens as a flowchart, not run", p.evaluate("document.querySelector('#fcMakeCode').value.includes('def f(a)')") and p.evaluate("document.querySelectorAll('#fcMake .see svg').length") == 1); p.close()
        ok("no faults in the pages", not er, er); br.close()
finally:
    srv.terminate(); time.sleep(.5); shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(good)} passed, {len(bad)} failed")
sys.exit(bool(bad))
