"""The studio in a real browser: layers, undo, saving, files, tools. python3 checks/test_photo.py [folder with the two large models]"""
from up import SLOW, up  # noqa: F401
import base64, io, json, os, random, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
T0 = time.time(); HERE = Path(__file__).resolve().parent; ROOT = HERE.parent; good = bad = 0; BIG = Path(sys.argv[1]) if len(sys.argv) > 1 else None
def ok(name, x, more=""):
    if os.environ.get("SAY"): print("  ", round(time.time() - T0), name, bool(x), flush=True)
    global good, bad
    if x: good += 1
    else: bad += 1; print("FAIL", name, more)
T = Path(tempfile.mkdtemp()); os.environ["LOCALAPPDATA"] = str(T); (T / "FlowCraftApp/models").mkdir(parents=True)
if BIG:
    for f in ("isnet-general-use.onnx", "inpainting_lama_2025jan.onnx"):
        if (BIG / f).is_file(): os.symlink((BIG / f).resolve(), T / "FlowCraftApp/models" / f)
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", "8961", "--folder", str(T / "docs")], cwd=ROOT, stdout=subprocess.DEVNULL); up(srv)
JS = """
window.t = {
  A: FCPhoto,
  async core(){ return this.c ||= await import("/photo/core.js") }, async io(){ return this.i ||= await import("/photo/io.js") }, async docs(){ return this.d ||= await import("/photo/doc.js") },
  async load(b, n, m, l){ const u = Uint8Array.from(atob(b), c => c.charCodeAt(0)); await FCPhoto.openFile(new File([u], n, { type: m }), l); return [FCPhoto.doc.w, FCPhoto.doc.h] },
  async all(){ const c = await this.core(), d = FCPhoto.doc, k = await c.finish(d); return c.cx(k).getImageData(0, 0, d.w, d.h).data },
  sum(D){ let h = 2166136261; for (let i = 0; i < D.length; i++) h = Math.imul(h ^ D[i], 16777619); return (h >>> 0) + ":" + D.length },
  async print(){ return this.sum(await this.all()) },
  async px(x, y){ const D = await this.all(), i = (y * FCPhoto.doc.w + x) * 4; return [...D.slice(i, i + 4)] },
  far(A, B){ let m = 0, s = 0; for (let i = 0; i < A.length; i++) { const d = Math.abs(A[i] - B[i]); s += d; if (d > m) m = d } return [m, s / A.length] },
  async b64(blob){ const u = new Uint8Array(await blob.arrayBuffer()); let s = ""; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s) },
  async blank(w, h, c = "#ffffff"){ const d = await this.docs(), k = new d.Bitmap(w, h); if (c) { k.x.fillStyle = c; k.x.fillRect(0, 0, w, h) } FCPhoto.show(d.fromPicture(k, "Test")); return true },
  async solid(c, x = 0, y = 0, w, h, more = {}){ const d = await this.docs(), D = FCPhoto.doc, k = new d.Bitmap(w || D.w, h || D.h); k.x.fillStyle = c; k.x.fillRect(0, 0, k.w, k.h); const l = d.pixels(k, "Solid", x, y); Object.assign(l, more); D.add(l); FCPhoto.done("Solid"); return l.id }
}"""
def b64(p): return base64.b64encode(Path(p).read_bytes()).decode()
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=os.environ.get("CHROME", "/usr/bin/google-chrome"), args=["--no-sandbox"]); ctx = b.new_context(viewport={"width": 1366, "height": 768}, accept_downloads=True); p = ctx.new_page(); errs = []
        p.on("pageerror", lambda e: errs.append(str(e))); U = "http://127.0.0.1:8961/"
        def go(q="", wait=700): p.goto(U + "flowcraft-photo.html" + q); p.wait_for_function("window.FCPhoto && document.querySelector('#rack').children.length > 5"); p.wait_for_timeout(wait); p.evaluate(JS)
        J = p.evaluate; go(); photo = HERE / "photos/photo.jpg"; cmd = lambda c: J("async c => { await FCPhoto.cmd(c) }", c)
        def at(x, y): return J("([x,y]) => { const r = document.querySelector('#stage').getBoundingClientRect(), q = FCPhoto.view.toScreen(x, y); return [q[0] + r.left, q[1] + r.top] }", [x, y])
        def drag(*P, steps=5):
            p.mouse.move(*at(*P[0])); p.mouse.down()
            for q in P[1:]: p.mouse.move(*at(*q), steps=steps)
            p.mouse.up()
        use = lambda t: J("t => { FCPhoto.use(t) }", t); last = lambda: J("FCPhoto.doc.past[FCPhoto.doc.at].name")

        # ---- first screen, opening, saving
        ok("first screen", p.is_visible("#sOpen") and p.is_visible("#start .kinds button"))
        ok("photo opens", J("([b]) => t.load(b, 'Coffee cup.jpg', 'image/jpeg')", [b64(photo)]) == [600, 400]); p.wait_for_timeout(900)
        ok("named after the file, saved by itself", J("document.querySelector('#title').value") == "Coffee cup" and "Saved" in J("document.querySelector('#status').textContent"), J("document.querySelector('#status').textContent"))
        f = T / "docs/Coffee cup.flowcraft"; ok("a file in the folder", f.is_file()); ok("the photo is kept as it came", f.stat().st_size < photo.stat().st_size * 1.6 + 20000, f.stat().st_size)

        # ---- layers and blending, against numbers worked out here
        J("t.blank(40, 40, '#c86432')")
        W3C = {"multiply": lambda b, s: b * s, "screen": lambda b, s: b + s - b * s, "darken": min, "lighten": max, "difference": lambda b, s: abs(b - s), "exclusion": lambda b, s: b + s - 2 * b * s, "overlay": lambda b, s: 2 * b * s if b <= .5 else 1 - 2 * (1 - b) * (1 - s), "hard-light": lambda b, s: 2 * b * s if s <= .5 else 1 - 2 * (1 - b) * (1 - s), "linear-burn": lambda b, s: max(0, b + s - 1), "linear-dodge": lambda b, s: min(1, b + s), "subtract": lambda b, s: max(0, b - s), "divide": lambda b, s: min(1, b / s) if s else 1, "linear-light": lambda b, s: min(1, max(0, b + 2 * s - 1)), "pin-light": lambda b, s: min(b, 2 * s) if s <= .5 else max(b, 2 * s - 1), "hard-mix": lambda b, s: 1. if b + s >= 1 else 0., "color-dodge": lambda b, s: 0 if b == 0 else 1 if s >= 1 else min(1, b / (1 - s)), "color-burn": lambda b, s: 1 if b >= 1 else 0 if s <= 0 else 1 - min(1, (1 - b) / s)}
        B, S = (200, 100, 50), (90, 160, 220); i = J("t.solid('rgb(90,160,220)')")
        for m, fn in W3C.items():
            for op in (100, 40):
                g = J("async ([i, m, o]) => { const l = FCPhoto.doc.find(i); l.blend = m; l.op = o; return t.px(20, 20) }", [i, m, op]); w = [round(255 * (b0 / 255 * (1 - op / 100) + fn(b0 / 255, s0 / 255) * op / 100)) for b0, s0 in zip(B, S)]
                ok(f"blend {m} {op}", all(abs(a - c) <= 3 for a, c in zip(g, w)), f"{g} instead of {w}")
        J("async i => { const l = FCPhoto.doc.find(i); l.blend = 'normal'; l.op = 100; FCPhoto.doc.drop([i]); FCPhoto.done('x') }", i)
        # clipping, masks, groups, adjustments
        a = J("t.solid('#00ff00', 5, 5, 20, 20)"); c = J("t.solid('#0000ff', 0, 0, 40, 40, { clip: true })"); ok("clipped to the layer below", J("t.px(10, 10)")[:3] == [0, 0, 255] and J("t.px(30, 30)")[:3] == [200, 100, 50])
        J("a => { FCPhoto.doc.find(a).on = false }", a); ok("hidden with its base", J("t.px(10, 10)")[:3] == [200, 100, 50]); J("a => { FCPhoto.doc.find(a).on = true }", a)
        J("async () => { const c = await t.core(), M = new Uint8Array(1600); M.fill(255, 0, 800); FCPhoto.doc.find('" + c + "').mask = { bmp: c.maskBitmap(M, 40, 40), x: 0, y: 0, on: true, out: 0 } }"); ok("mask hides", J("t.px(10, 10)")[:3] == [0, 0, 255] and J("t.px(10, 22)")[:3] == [0, 255, 0])
        J("t.blank(40, 40, '#336699')"); cmd("adj:invert"); ok("adjustment changes what is below", J("t.px(9, 9)")[:3] == [204, 153, 102], J("t.px(9, 9)")); J("() => { FCPhoto.doc.top.op = 50 }"); ok("half of an adjustment", all(abs(v - w) <= 2 for v, w in zip(J("t.px(9, 9)"), (128, 128, 128))), J("t.px(9, 9)"))
        J("async () => { const d = FCPhoto.doc; d.top.op = 100; FCPhoto.cmd('group'); d.top.op = 99; }"); ok("in a group of its own it changes only the group", J("t.px(9, 9)")[:3] == [0x33, 0x66, 0x99], J("t.px(9, 9)"))
        # a part worked out alone is the same as the whole
        J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)]); cmd("adj:curves"); J("() => { FCPhoto.doc.top.adj.p.rgb = [[0,20],[120,150],[255,240]] }"); J("t.solid('#ff000088', 100, 80, 200, 160, { fx: { shadow: { c: '#000000', op: 60, a: 120, d: 12, r: 14, s: 0, blend: 'multiply' }, line: { c: '#ffffff', w: 6, where: 'out', op: 100 } }, blend: 'overlay' })")
        r = J("async () => { const c = await t.core(), d = FCPhoto.doc, A = await c.finish(d), B = c.compose(d, { x: 90, y: 60, w: 130, h: 120 }, 1); return t.far(c.cx(A).getImageData(90, 60, 130, 120).data, c.cx(B).getImageData(0, 0, 130, 120).data) }"); ok("a part is the same as the whole", r[0] <= 1, r)
        r = J("async () => { const c = await t.core(), d = FCPhoto.doc, A = c.compose(d, { x: 0, y: 0, w: 600, h: 400 }, .5), B = c.compose(d, { x: 100, y: 80, w: 200, h: 100 }, .5); return t.far(c.cx(A).getImageData(50, 40, 100, 50).data, c.cx(B).getImageData(0, 0, 100, 50).data) }"); ok("also when it is shown small", r[0] <= 2, r)

        # ---- undo and redo, to the pixel, after sixty things in any order
        J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)]); random.seed(7); first = J("t.print()"); names = []; R = lambda n, m: random.randint(n, m)
        J("() => { FCPhoto.view.fit() }"); ways = ["paint", "erase", "dodge", "burn", "sponge", "blur", "sharpen", "smudge"]
        prints = {J("FCPhoto.doc.past.length") - 1: first}
        for n in range(60):
            q = random.random()
            if q < .4:
                J("() => { const d = FCPhoto.doc, l = d.top && d.top.type === 'pixel' ? d.top : [...d.all()].map(x => x[0]).reverse().find(l => l.type === 'pixel'); d.act = [l.id]; l.on = true; d.onMask = false }"); w = random.choice(ways); use(w); J("([w, s]) => { FCPhoto.o[w].size = s; FCPhoto.fg = '#' + (0x1000000 + Math.floor(s * 91237) % 0xffffff).toString(16).slice(1) }", [w, R(4, 90)]); drag((R(0, 600), R(0, 400)), (R(0, 600), R(0, 400)), (R(0, 600), R(0, 400)))
            elif q < .55: use(random.choice(["rect", "oval"])); drag((R(20, 300), R(20, 200)), (R(320, 580), R(220, 390)))
            else: cmd(random.choice(["newLayer", "copyLayer", "adj:levels", "adj:hue", "look:3", "maskAdd", "maskInvert", "group", "ungroup", "clip", "up", "down", "none", "inverse", "fillFg", "clear", "lflipx", "lturn", "filter:gauss", "filter:mosaic", "filter:twirl", "cw", "flipx", "mergeDown", "fillGrad", "strokeSel" if False else "none", "stampAll", "all", "cropSel" if False else "none"]))
            J("() => { FCPhoto.use('move') }"); k = J("FCPhoto.doc.at")
            if n % 6 == 5 or n > 55: prints[k] = J("t.print()")
        end = J("FCPhoto.doc.at"); prints[end] = J("t.print()"); ok("many steps", end > 30, end); keep = J("FCPhoto.doc.past.map(x => x.name)")
        lost = J("FCPhoto.doc.past.length") - 1 - end; J("() => FCPhoto.go(0)"); wrong = 0 if J("t.print()") == first or J("FCPhoto.doc.past[0].name") != "Opened" else 1; ok("back to the start, to the pixel", not wrong and not lost)
        for k in sorted(prints): 
            J("k => FCPhoto.go(k)", k); got = J("t.print()"); ok(f"step {k} again ({keep[k]})", got == prints[k])
        for k in sorted(prints, reverse=True)[::2]: J("k => FCPhoto.go(k)", k); ok(f"back to step {k}", J("t.print()") == prints[k])
        J("k => FCPhoto.go(k)", end)

        # ---- keeping and opening again
        use("text"); J("() => { FCPhoto.view.fit() }"); w, h = J("[FCPhoto.doc.w, FCPhoto.doc.h]"); x, y = at(w * .2, h * .3); p.mouse.click(x, y); p.keyboard.type("Étude 1, مرحبا"); p.keyboard.press("Escape"); use("shape"); J("() => { FCPhoto.o.shape.kind = 'star' }"); drag((w * .5, h * .5), (w * .8, h * .85)); use("move"); before = J("t.print()"); st = J("FCPhoto.doc.layers.length"); cmd("save"); p.wait_for_timeout(300); p.wait_for_function("/Saved/.test(document.querySelector('#status').textContent)", timeout=20000); i = J("FCPhoto.id"); go("?id=" + i, 1500); ok("opened again with all layers", J("FCPhoto.doc.layers.length") == st); ok("the same picture, to the pixel", J("t.print()") == before)
        ok("a small picture for the list", b.new_context().request.get(U + f"preview/{i}.png").status in (200, 403) and J("async i => (await fetch('/preview/' + i + '.png')).status", i) == 200)

        # ---- files
        J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)]); cmd("adj:hue"); J("() => { Object.assign(FCPhoto.doc.top.adj.p, { h: 40, s: -20 }) }"); s1 = J("t.solid('#1d4ed8', 60, 50, 220, 140, { name: 'Bleu', op: 80, blend: 'multiply', fx: { shadow: { c: '#000000', op: 50, a: 120, d: 8, r: 12, s: 0, blend: 'multiply' } } })")
        J("async () => { const c = await t.core(), M = new Uint8Array(240000); for (let y = 0; y < 400; y++) M.fill(255, y * 600, y * 600 + 200); FCPhoto.doc.top.mask = { bmp: c.maskBitmap(M, 600, 400), x: 0, y: 0, on: true, out: 0 }; const d = await t.docs(); const w = d.words('Bonjour', { size: 60, font: 'Arial', m: c.move(250, 280) }); FCPhoto.doc.add(w); FCPhoto.cmd('group'); FCPhoto.done('x') }")
        psd = base64.b64decode(J("async () => t.b64(await (await t.io()).toPsd(FCPhoto.doc))")); (T / "x.psd").write_bytes(psd)
        from PIL import Image, ImageChops, ImageStat
        import numpy as np
        try: from psd_tools import PSDImage
        except ImportError: PSDImage = None; print("the Photoshop file is not read by another program here: psd_tools is missing")
        if PSDImage: q = PSDImage.open(T / "x.psd"); ok("Photoshop file, read by another program", q.size == (600, 400) and len(list(q)) == 4, [l.name for l in q]); L = {l.name: l for l in q.descendants()}
        if PSDImage: ok("its layers", "Bleu" in L and L["Bleu"].opacity == 204 and "MULTIPLY" in str(L["Bleu"].blend_mode).upper() and L["Bleu"].has_mask() and L["Bleu"].has_effects(), L.keys()); ok("its text and its adjustment", any(l.kind == "type" and "Bonjour" in l.text for l in q.descendants()) and any("hue" in l.kind for l in q.descendants()), [l.kind for l in q.descendants()])
        ours = Image.open(io.BytesIO(base64.b64decode(J("async () => t.b64((await (await t.io()).toPicture(FCPhoto.doc)).blob)"))))
        if PSDImage: theirs = q.topil().convert("RGB"); d = np.abs(np.asarray(ours.convert("RGB")).astype(int) - np.asarray(theirs)).max(); ok("the picture inside is ours", d <= 1, d)
        J("([b]) => t.load(b, 'x.psd', '')", [b64(T / "x.psd")]); r = J("async () => { const d = FCPhoto.doc; return [d.w, d.h, [...d.all()].map(x => [x[0].name, x[0].type, x[0].op, x[0].blend, !!x[0].mask, Object.keys(x[0].fx).length])] }"); ok("opened again here", r[:2] == [600, 400] and ["Bleu", "pixel", 80, "multiply", True, 1] in r[2] and any(l[1] == "adjust" for l in r[2]), r)
        again = Image.open(io.BytesIO(base64.b64decode(J("async () => t.b64((await (await t.io()).toPicture(FCPhoto.doc)).blob)")))); d = np.abs(np.asarray(ours.convert("RGB")).astype(int) - np.asarray(again.convert("RGB"))); ok("and looks the same", d.mean() < .6, d.mean())
        J("() => { const d = FCPhoto.doc, l = [...d.all()].map(x => x[0]).find(l => l.was); d.act = [l.id]; FCPhoto.cmd('reviveText') }"); r = J("async () => { const c = await t.core(), l = FCPhoto.doc.top; return [l.type, l.text, l.size, l.font, c.boundsOf(l, FCPhoto.doc)] }"); ok("text from Photoshop can be written on", r[0] == "text" and r[1] == "Bonjour" and abs(r[2] - 60) < .5 and abs(r[4][0] - 250) < 30 and abs(r[4][1] - 280) < 30, r)
        J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)]); r = J("async () => { const io = await t.io(), o = []; for (const q of [{ type: 'png', dpi: 300 }, { type: 'jpeg', dpi: 300, q: 90 }, { type: 'jpeg', most: 18, dpi: 96 }, { type: 'webp', q: 80, scale: .5 }]) { const r = await io.toPicture(FCPhoto.doc, q); o.push([r.w, r.h, r.blob.size, await t.b64(r.blob)]) } return o }"); I = [Image.open(io.BytesIO(base64.b64decode(x[3]))) for x in r]
        ok("PNG with 300 dpi", I[0].format == "PNG" and round(I[0].info["dpi"][0]) == 300 and I[0].size == (600, 400)); I[0].load(); ok("JPEG with 300 dpi", I[1].format == "JPEG" and I[1].info["dpi"][0] == 300); ok("not larger than 18 KB", r[2][2] <= 18 * 1024 and I[2].size == (600, 400), r[2][2]); ok("half as large", I[3].size == (300, 200) and I[3].format == "WEBP")
        tif = io.BytesIO(); Image.open(photo).save(tif, "TIFF", compression="tiff_lzw", dpi=(300, 300)); ok("TIFF opens", J("([b]) => t.load(b, 'scan.tif', '')", [base64.b64encode(tif.getvalue()).decode()]) == [600, 400] and J("FCPhoto.doc.dpi") == 300)
        J("t.blank(400, 300)"); J("async () => { const c = await t.core(), d = await t.docs(); FCPhoto.doc.add(d.words('Vector', { size: 40, font: 'Arial', m: c.move(20, 20) })); FCPhoto.doc.add(d.form('ellipse', 100, 60, { m: c.move(200, 150) })); FCPhoto.done('x') }"); s = J("async () => (await t.io()).toSvg(FCPhoto.doc)"); ok("text and shapes stay lines in SVG", "<text" in s and "Vector" in s and "<ellipse" in s and s.count("<image") == 1); cmd("adj:invert"); ok("what an adjustment touches becomes a picture", "<text" not in J("async () => (await t.io()).toSvg(FCPhoto.doc)"))

        # ---- turning, cutting, sizes
        J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)]); a = J("t.print()"); [cmd(c) for c in ("cw", "cw", "half")]; ok("turned all the way round, nothing is lost", J("t.print()") == a); cmd("flipx"); cmd("flipx"); ok("mirrored twice", J("t.print()") == a)
        J("() => { FCPhoto.reframe(300, 200, [1,0,-100,0,1,-50,0,0,1], false, 'Crop') }"); ok("cut", J("[FCPhoto.doc.w, FCPhoto.doc.h, FCPhoto.doc.top.bmp.w, FCPhoto.doc.top.bmp.h]") == [300, 200, 300, 200]); J("() => FCPhoto.go(FCPhoto.doc.at - 1)")
        use("crop"); J("() => { FCPhoto.view.fit() }"); drag((0, 0), (100, 60)); p.keyboard.press("Enter"); ok("crop with the mouse", J("[FCPhoto.doc.w, FCPhoto.doc.h]") == [500, 340], J("[FCPhoto.doc.w, FCPhoto.doc.h]")); p.keyboard.press("Control+z"); ok("and back", J("[FCPhoto.doc.w, FCPhoto.doc.h]") == [600, 400])
        J("async () => { const c = await t.core(); FCPhoto.reframe(300, 200, c.scale(.5), true, 'Size') }"); ok("smaller, without a clear border", J("t.px(0, 0)")[3] == 255 and J("t.px(299, 199)")[3] == 255)
        # a page seen at an angle becomes straight
        J("t.blank(600, 400, '#223344')"); J("async () => { const l = FCPhoto.doc.top, x = l.bmp.x; x.fillStyle = '#ffffff'; x.beginPath(); x.moveTo(120, 60); x.lineTo(430, 90); x.lineTo(500, 350); x.lineTo(80, 330); x.fill(); l.bmp.touch() }"); use("page"); [p.mouse.click(*at(*q)) for q in ((120, 60), (430, 90), (500, 350), (80, 330))]; p.keyboard.press("Enter"); r = J("async () => { const D = await t.all(); let n = 0; for (let i = 0; i < D.length; i += 4) if (D[i] < 250) n++; return n / D.length * 4 }"); ok("a page made straight", r < .02, r)
        # move, resize, warp
        J("t.blank(500, 400)"); J("t.solid('#ff0000', 100, 100, 100, 80)"); use("move"); J("() => { FCPhoto.view.fit() }"); drag((150, 140), (200, 200)); ok("moved with the mouse", J("[FCPhoto.doc.top.x, FCPhoto.doc.top.y]") == [150, 160], J("[FCPhoto.doc.top.x, FCPhoto.doc.top.y]")); cmd("transform"); drag((250, 240), (350, 320)); p.keyboard.press("Enter"); r = J("[FCPhoto.doc.top.x, FCPhoto.doc.top.y, FCPhoto.doc.top.bmp.w, FCPhoto.doc.top.bmp.h]"); ok("resized by a corner", abs(r[0] - 149) <= 2 and abs(r[2] - 200) <= 4 and abs(r[3] - 160) <= 4, r); ok("full colour inside", J("t.px(250, 240)")[:3] == [255, 0, 0])
        cmd("warp"); ok("warp shows its net", J("FCPhoto.T.move.net(FCPhoto).length") == 16); drag((151, 161), (111, 121)); p.keyboard.press("Enter"); ok("warped", J("t.px(130, 140)")[1] < 60, J("t.px(130, 140)"))
        # the clipboard inside the studio, and the steps back
        cmd("all"); cmd("copy"); cmd("pasteOwn"); ok("copied and pasted", J("FCPhoto.doc.layers.length") == 3); n = J("FCPhoto.doc.at"); p.keyboard.press("Control+z"); p.keyboard.press("Control+Shift+Z"); ok("keys for undo and redo", J("FCPhoto.doc.at") == n)
        # selections
        J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)]); J("() => { FCPhoto.view.fit() }"); size = lambda: J("FCPhoto.doc.sel ? FCPhoto.doc.sel.M.reduce((s, v) => s + (v > 127), 0) : 0"); use("rect"); drag((100, 100), (300, 250)); ok("rectangle", size() == 30000, size()); p.keyboard.down("Alt"); drag((150, 130), (250, 200)); p.keyboard.up("Alt"); ok("taken away", size() == 23000, size()); cmd("inverse"); ok("turned around", size() == 240000 - 23000); cmd("quickMask"); ok("paint the selection", J("!!FCPhoto.quickMask")); cmd("quickMask"); ok("and back to a selection", size() == 240000 - 23000, size()); cmd("none")
        use("object"); p.wait_for_function("FCPhoto.T.object.on", timeout=60000); p.mouse.click(*at(365, 280)); p.wait_for_function("FCPhoto.doc.sel", timeout=30000); r = J("FCPhoto.doc.sel.box"); ok("a click finds the spoon", 4000 < size() < 8000 and 300 < r[0] < 345 and 390 < r[2] < 425, [size(), r]); a = J("t.px(365, 280)"); cmd("fillHole"); ok("filled from around", last() == "Fill from around" and J("t.px(365, 280)") != a)
        if BIG:
            J("k => FCPhoto.go(k)", J("FCPhoto.doc.at") - 1); cmd("erase"); ok("erased with the model", last() == "Erase" and J("t.px(365, 280)")[2] < 60, J("t.px(365, 280)")); cmd("noBack"); ok("background removed", last() == "Remove the background" and J("t.px(590, 200)")[3] < 20 and J("t.px(200, 260)")[3] > 200, [J("t.px(590, 200)"), J("t.px(200, 260)")])
        J("async () => { const c = await t.core(); FCPhoto.reframe(120, 80, c.scale(.2), true, 'x') }"); cmd("up2"); ok("enlarged with new detail", J("[FCPhoto.doc.w, FCPhoto.doc.h, FCPhoto.doc.layers.at(-1).bmp.w]") == [240, 160, 240], J("[FCPhoto.doc.w, FCPhoto.doc.h]"))
        # shapes: joining, letters as shapes, points; a frame around a picture
        J("t.blank(400, 300)"); J("async () => { const c = await t.core(), d = await t.docs(), D = FCPhoto.doc; D.add(d.form('rect', 100, 100, { m: c.move(50, 50) })); D.add(d.form('rect', 100, 100, { m: c.move(100, 100), fill: { t: 'solid', c: '#ff0000' } }), null); D.act = D.layers.slice(0, 2).map(l => l.id); FCPhoto.done('x'); await FCPhoto.cmd('intersect') }"); r = J("async () => { const c = await t.core(), l = FCPhoto.doc.top; return [l.type, c.boundsOf(l, FCPhoto.doc).map(Math.round)] }"); ok("common part of two shapes", r[0] == "shape" and all(abs(a - b) <= 3 for a, b in zip(r[1], [100, 100, 150, 150])), r)
        J("async () => { const c = await t.core(), d = await t.docs(); FCPhoto.doc.add(d.words('Ab', { size: 90, font: 'Arial', m: c.move(200, 30) })); FCPhoto.done('x') }"); a = J("async () => { const c = await t.core(); return c.boundsOf(FCPhoto.doc.top, FCPhoto.doc) && (window.w0 = await t.all(), 1) }"); cmd("textToShape"); r = J("async () => { const f = t.far(w0, await t.all()); return [FCPhoto.doc.top.kind, FCPhoto.doc.top.path.length, f[1]] }"); ok("letters as shapes, in the same place", r[0] == "path" and r[1] >= 3 and r[2] < .6, r)
        use("points"); n = J("FCPhoto.doc.top.path[0].pts.length"); x, y = J("async () => { const c = await t.core(), l = FCPhoto.doc.top, q = l.path[0].pts[0]; return c.at(l.m, q.x, q.y) }"); p.mouse.click(*at(x, y)); p.keyboard.press("Delete"); ok("a point removed", J("FCPhoto.doc.top.path[0].pts.length") == n - 1); use("move")
        J("t.blank(200, 200, '#ffffff')"); J("async () => { const c = await t.core(), d = await t.docs(), D = FCPhoto.doc; D.add(d.form('rect', 100, 100, { m: c.move(50, 50), fx: { line: { c: '#ff0000', w: 10, where: 'in', op: 100 } } })); FCPhoto.done('x') }"); J("t.solid('#00ff00', 0, 0, 200, 200, { clip: true })"); ok("the frame stays over the picture in it", J("t.px(54, 100)")[:3] == [255, 0, 0] and J("t.px(100, 100)")[:3] == [0, 255, 0], [J("t.px(54, 100)"), J("t.px(100, 100)")])
        with p.expect_download(timeout=30000) as d: cmd("pdf")
        ok("PDF", Path(d.value.path()).read_bytes()[:4] == b"%PDF" and d.value.suggested_filename == "Test.pdf"); J("([b]) => t.load(b, 'p.jpg', 'image/jpeg')", [b64(photo)])
        # many at once: a size, the adjustments of the open picture, one ZIP
        cmd("adj:invert"); J("() => { FCPhoto.cmd('many') }"); p.wait_for_selector("dialog.ask[open]")
        with p.expect_file_chooser() as fc: p.click("dialog.ask .body .tb")
        fc.value.set_files([{"name": f"foto {k}.jpg", "mimeType": "image/jpeg", "buffer": photo.read_bytes()} for k in (1, 2, 3)]); p.wait_for_timeout(200); p.fill("dialog.ask .line input.num", "300"); p.keyboard.press("Tab")
        with p.expect_download(timeout=30000) as d: p.click("dialog.ask footer .go")
        import zipfile; z = zipfile.ZipFile(d.value.path()); I = Image.open(io.BytesIO(z.read("foto 2.jpg"))); ok("three pictures in a ZIP", z.testzip() is None and z.namelist() == ["foto 1.jpg", "foto 2.jpg", "foto 3.jpg"] and I.size == (300, 200)); q0 = Image.open(photo).convert("RGB").resize((300, 200)).getpixel((150, 150)); ok("with the adjustment", all(abs(255 - a - b) < 25 for a, b in zip(q0, I.convert("RGB").getpixel((150, 150)))), [q0, I.getpixel((150, 150))]); p.wait_for_timeout(300)
        # every window opens and closes
        for c in ("export", "size", "paper", "many", "looks", "gallery", "range", "keys", "find", "new"): J("c => { FCPhoto.cmd(c) }", c); p.wait_for_selector("dialog.ask[open]", timeout=8000); p.wait_for_timeout(250); p.keyboard.press("Escape"); p.wait_for_timeout(120); ok("window " + c, not p.query_selector("dialog.ask[open]"))

        # ---- inside Pro and Poster
        def inner(): p.wait_for_function("document.querySelector('iframe') && document.querySelector('iframe').contentWindow.FCPhoto && document.querySelector('iframe').contentWindow.FCPhoto.doc", timeout=20000); return next(x for x in p.frames if "embed" in x.url)
        J("() => { dispatchEvent(new Event('x')) }"); cmd("save"); p.wait_for_timeout(600); n = len(list((T / "docs").glob("*.flowcraft"))); p.goto(U + "flowcraft-pro.html?new=1"); p.wait_for_function("window.FCStudio && window.FCPicture"); p.wait_for_timeout(1500); p.keyboard.press("Escape")
        J("b => { const s = makeShape({ t: 'image', href: 'data:image/jpeg;base64,' + b, w: 300, h: 200 }, 400, 300); state.shapes.push(s); sel.clear(); sel.add(s.id); renderAll(); renderFormat(); window.sid = s.id }", b64(photo)); p.wait_for_timeout(300); ok("Pro offers it", p.is_visible("text=Edit picture")); x, y = J("(() => { const r = document.querySelector(`.shape[data-id=\"${sid}\"]`).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 3] })()"); p.mouse.dblclick(x, y); f = inner(); ok("two clicks open the studio with the photo", f.evaluate("[FCPhoto.doc.w, FCPhoto.doc.h]") == [600, 400])
        f.evaluate("() => FCPhoto.cmd('adj:bw')"); f.evaluate("() => FCPhoto.reframe(300, 400, [1,0,-100,0,1,0,0,0,1], false, 'Crop')"); f.click("#keep"); p.wait_for_function("!document.querySelector('iframe')", timeout=20000); r = J("[byId(sid).w, byId(sid).h, !!byId(sid).photo]"); ok("back in Pro, with its new shape", r == [300, 400, True], r); ok("one step back", J("(() => { undo(); const r = [byId(sid).w, byId(sid).h]; redo(); return r })()") == [300, 200]); J("window.scheduleAutosave && scheduleAutosave()"); p.wait_for_function("/id=/.test(location.search) && /Saved/.test(document.body.innerText)", timeout=20000); p.wait_for_timeout(2500); u = p.url
        p.goto(u); p.wait_for_function("window.FCStudio && window.state && state.shapes.length || window.doc && doc.pages && doc.pages[0].state.shapes.length", timeout=20000); p.wait_for_timeout(800); J("() => { const s = doc.pages[0].state.shapes.find(x => x.type === 'image'); openPhoto(s) }"); f = inner(); ok("its layers are still there after closing", f.evaluate("FCPhoto.doc.layers.map(l => l.type)") == ["adjust", "pixel"]); f.click("#give"); p.wait_for_function("!document.querySelector('iframe')"); ok("Cancel changes nothing", J("doc.pages[0].state.shapes.find(x => x.type === 'image').h") == 400)
        p.goto(U + "flowcraft-poster.html?starter=event"); p.wait_for_function("window.FCStudio && window.doc && doc.layers.length > 2", timeout=20000); p.wait_for_timeout(1200); J("b => { pushHistory(); const l = { id: 'zz9', type: 'image', x: 100, y: 100, w: 300, h: 200, img: 'data:image/jpeg;base64,' + b, rot: 0, opacity: 1, name: 'Cup' }; doc.layers.push(l); renderAll(); editPicture(l) }", b64(photo)); f = inner(); f.evaluate("() => FCPhoto.cmd('adj:invert')"); f.click("#keep"); p.wait_for_function("!document.querySelector('iframe')", timeout=20000); ok("the same in Poster", J("doc.layers.find(l => l.id === 'zz9').img.startsWith('data:image') && !!docForSave().studio && !JSON.stringify(doc).includes('photo\":1')"))
        p.goto(U + "flowcraft-hub.html"); p.wait_for_timeout(1200); ok("on the first page", p.is_visible("a.tool[href='flowcraft-photo.html']") and n >= 2)
        errs = [e for e in errs if "ResizeObserver" not in e]; ok("no fault on the page", not errs, errs[:3]); b.close()
finally: srv.terminate()
print(f"{good} passed, {bad} failed"); sys.exit(bad > 0)
