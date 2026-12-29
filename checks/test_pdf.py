"""PDF pages opened as shapes in Pro and in Poster, compared with the page itself; the dialog, passwords, broken files; the PDF that Poster writes.
   python3 checks/test_pdf.py   (Chrome, playwright, Pillow, numpy)"""
from up import SLOW, up  # noqa: F401
import base64, io, os, subprocess, sys, tempfile, time
from pathlib import Path
import numpy as np
from PIL import Image, ImageChops
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; PDF = ROOT / "checks/pdf"; T = tempfile.mkdtemp(); PORT = "8965"; good = bad = 0
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", PORT, "--folder", T + "/d"], cwd=ROOT, env={**os.environ, "LOCALAPPDATA": T}, stdout=subprocess.DEVNULL); up(srv)
def ok(c, name, more=""):
    global good, bad
    if c: good += 1
    else: bad += 1; print("FAIL", name, str(more)[:700])
JS = """pro=>{window.OPEN=async(b,i,letters)=>{const m=await import('/flowcraft-pdf.js'),o=await import('/flowcraft-pdf-open.js');const d=await m.openPDF(Uint8Array.from(atob(b),c=>c.charCodeAt(0)));const S=d.read(i,{letters});await o.fit(S);const [w,h]=d.size(i),ref=d.draw(i,Math.round(w)).toDataURL().split(',')[1];
  if(pro){state.shapes=[];state.conns=[];state.page={kind:'custom',x:0,y:0,w:S.w,h:S.h,bg:'#FFFFFF'}}else{doc.layers=[];doc.canvas.w=S.w;doc.canvas.h=S.h;doc.canvas.bgType='solid';doc.canvas.bg1='#FFFFFF'}FC_DRAW.openScene(S,{loose:true,x:0,y:0});let svg;
  if(pro){const x=exportSVGString(false);svg=typeof x==='string'?x:x.str}else{const c=doc.canvas;_exportImgMap=await inlineImageMap();const dd=exportDefs();svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${c.w}" height="${c.h}">${dd?`<defs>${dd}</defs>`:""}<foreignObject width="100%" height="100%">${exportHTML()}</foreignObject></svg>`;_exportImgMap=null}
  const im=new Image();im.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);await im.decode();const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(im,0,0,c.width,c.height);const texts=S.items.filter(q=>q.para).map(q=>q.text);d.close();return {ref,mine:c.toDataURL().split(',')[1],texts,kinds:S.items.map(q=>q.para?'text':q.kind)}}}"""
img = lambda b: Image.open(io.BytesIO(base64.b64decode(b))).convert("RGB")
far = lambda a, b: (np.asarray(ImageChops.difference(a, b.resize(a.size))).max(2) > 90).mean() * 100
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None), args=["--no-sandbox"]); errs = []
        for app in ("pro", "poster"):
            c = b.new_context(viewport={"width": 1366, "height": 860}); p = c.new_page(); p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.goto(f"http://127.0.0.1:{PORT}/flowcraft-{app}.html"); p.wait_for_timeout(1500); p.keyboard.press("Escape"); p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); p.evaluate(JS, app == "pro")
            for name, most in (("paper", 2.4), ("old", 2.4), ("doc", 1), ("rl", 1), ("plot", 2.2 if os.name == "nt" else 1.5), ("poster", 2)):
                for letters in ("auto", "shapes"):
                    r = p.evaluate("([b,l])=>OPEN(b,0,l)", [base64.b64encode((PDF / f"{name}.pdf").read_bytes()).decode(), letters]); d = far(img(r["ref"]), img(r["mine"])); ok(d < (most if letters == "auto" or name == "poster" else 1.6), f"{app} {name} {letters} looks like the page", f"{d:.2f}% {r['kinds'][:20]}"); t = "\n".join(r["texts"])
                    if letters == "shapes": ok(not r["texts"], f"{app} {name}: no words", t[:200]); continue
                    if name == "paper": ok("stay as they are, and that long lines are broken into\nlines which belong to one paragraph." in t and "“office” and “affluent”" in t and "é, à, ç, ô" in t and r["kinds"].count("text") < 26, "paragraphs, accents, joined letters", t[:600])
                    if name == "doc": ok("هذه فقرة باللغة العربية مع كلمات عريضة" in t, "Arabic in the right order", t[:600])
                    if name == "poster": ok("rotated words" in t and "soft shadow" in t and "مرحبا" in t, "words of our own PDF", t)
            # the dialog
            def choose(f):
                if app == "pro": p.click("[data-word=file]"); q = '#wordMenu .mi:has-text("Open a PDF or SVG")'
                else: p.click('[title^="Join, cut, offset"]'); q = '#fcdMenu button:has-text("Open a PDF or SVG")'
                with p.expect_file_chooser() as w: p.click(q)
                w.value.set_files(str(PDF / f))
            p.evaluate("pro=>{if(pro){state.shapes=[];state.conns=[];delete state.page}else doc.layers=[];renderAll()}", app == "pro"); choose("three.pdf"); p.wait_for_selector("#fcPdf .pages button:nth-child(3)"); p.wait_for_timeout(500); ok(p.locator("#fcPdf canvas").count() == 3, "small pictures of the pages")
            if app == "pro":
                p.click("#fcPdf [data-i='2']"); p.click("#fcPdf [data-ok]"); p.wait_for_selector("#fcPdf", state="detached", timeout=20000); r = p.evaluate("(()=>{syncPage();return doc.pages.map(q=>q.state.shapes.length)})()"); ok(len(r) == 2 and min(r) > 20 and p.evaluate("doc.cur") == 0, "two pages become two pages", r)
            else:
                p.click("#fcPdf [data-i='1']"); p.click("#fcPdf [data-ok]"); p.wait_for_selector("#fcPdf", state="detached", timeout=20000); r = p.evaluate("[doc.layers.length,doc.canvas.w,doc.canvas.h]"); ok(r[0] > 15 and abs(r[1] - 816) < 25, "the empty poster takes the size of the page", r); n = r[0]; choose("plot.pdf"); p.click("#fcPdf [data-ok]"); p.wait_for_selector("#fcPdf", state="detached"); ok(p.evaluate("n=>new Set(doc.layers.slice(n).map(l=>l.grp)).size===1", n) and p.evaluate("doc.canvas.w") == r[1], "later pages come as one group"); p.evaluate("undo()"); ok(p.evaluate("doc.layers.length") == n, "one undo")
            asked = []; p.on("dialog", lambda d: (asked.append(d.message), d.accept("wrong" if len(asked) == 1 else "secret"))); choose("locked.pdf"); p.wait_for_selector("#fcPdf .pages button", timeout=9000); ok(len(asked) == 2, "asks for the password again", asked); p.keyboard.press("Escape"); p.wait_for_selector("#fcPdf", state="detached")
            (Path(T) / "bad.pdf").write_bytes(b"%PDF-1.7 nothing"); r = p.evaluate("async()=>{const m=await import('/flowcraft-pdf.js');const o=[];for(const b of [new Uint8Array(0),new TextEncoder().encode('hello'),new TextEncoder().encode('%PDF-1.4\\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj')])try{const d=await m.openPDF(b);o.push(d.pages)}catch(e){o.push(e.message)}return o}"); ok(all(isinstance(q, str) or q == 0 for q in r), "broken files are refused kindly", r); c.close()
            # what Poster writes
        c = b.new_context(viewport={"width": 1366, "height": 860}); p = c.new_page(); p.goto(f"http://127.0.0.1:{PORT}/flowcraft-poster.html"); p.wait_for_timeout(1500); p.keyboard.press("Escape"); p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
        p.evaluate("()=>{doc.layers=[];const a=(t,x,y,w,h,o)=>doc.layers.push(baseLayer(t,x,y,w,h,o));a('text',60,60,600,60,{text:'Titre été مرحبا',size:40,weight:800,shadow:true});a('text',60,140,600,60,{text:'Gradient words',size:40,weight:800,fillType:'gradient',grad:{type:'linear',angle:40,stops:[{color:'#FF006E',pos:0},{color:'#3A86FF',pos:100}]}});a('shape',60,240,300,160,{kind:'ellipse',fill:'#222222'});a('shape',100,220,300,160,{kind:'rect',fill:'#FB5607',clip:true});a('shape',60,480,200,100,{kind:'rect',fill:'#2FA36B',d3:{on:true,depth:28}});a('text',60,640,500,90,{text:'un mot gras',size:30,rich:{t:'un mot gras',r:[[7,11,{b:true,c:'#ff0000'}]]}});renderAll()}")
        r = p.evaluate("async()=>{const m=await import('/flowcraft-poster-pdf.js'),b=await m.posterPDF({title:'Été'});const u=new Uint8Array(await b.arrayBuffer());let s='';for(let i=0;i<u.length;i+=32768)s+=String.fromCharCode(...u.subarray(i,i+32768));const q=await(await import('/flowcraft-pdf.js')).openPDF(u);const S=q.read(0,{});return [btoa(s),q.pages,q.size(0),S.items.filter(i=>i.para).map(i=>i.text),pdfBoxes(doc.canvas).media.w]}"); raw = base64.b64decode(r[0]); ok(r[1] == 1 and abs(r[2][0] - r[4]) < .5, "one sheet of the exact size", r[1:]); ok(b"/TrimBox" in raw and b"/BleedBox" in raw and b"/Separation /All" in raw, "boxes and marks"); ok("Titre été" in " ".join(r[3]) and "un mot gras" in r[3], "words stay words", r[3]); ok(len(raw) < 900_000, "small", len(raw)); ok(not errs, "no errors", errs[:3]); b.close()
finally: srv.terminate()
print(f"{good} right, {bad} wrong"); sys.exit(bool(bad))
