"""Picture tools in a real browser: python checks/test_pictures.py [isnet-general-use.onnx]. With the model file, the subject finder is tested too."""
import base64, os, shutil, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]; T = Path(tempfile.mkdtemp()); os.environ.update(LOCALAPPDATA=str(T / "app")); P = 8933; U = f"http://127.0.0.1:{P}/"
if len(sys.argv) > 1:
    (T / "app/FlowCraftApp/models").mkdir(parents=True)
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", str(P), "--folder", str(T / "docs")], cwd=ROOT, env=os.environ, stdout=subprocess.DEVNULL); time.sleep(1.2)
good, bad = [], []
def ok(n, x, more=""): (good if x else bad).append(n); print("ok  " if x else "FAIL", n, "" if x else more, flush=True)
LOGO = """(photo)=>{const c=document.createElement('canvas');c.width=600;c.height=400;const x=c.getContext('2d');if(photo){for(let i=0;i<400;i++){x.fillStyle=`hsl(${i/3+90} 40% ${30+i/9}%)`;x.fillRect(0,i,600,1)}for(let i=0;i<900;i++){x.fillStyle=`hsl(${i%160} 50% 40%)`;x.fillRect((i*97)%600,(i*61)%400,14,9)}const g=x.createRadialGradient(270,170,10,300,200,120);g.addColorStop(0,'#fff0d0');g.addColorStop(1,'#c0401a');x.fillStyle=g;x.beginPath();x.arc(300,200,110,0,7);x.fill()}
else{x.fillStyle='#fff';x.fillRect(0,0,600,400);x.fillStyle='#146e78';x.beginPath();x.arc(150,200,110,0,7);x.fill();x.fillStyle='#fabe3c';x.beginPath();x.arc(150,200,60,0,7);x.fill();x.fillStyle='#c82832';x.fillRect(320,150,200,100)}return c.toDataURL('image/png')}"""
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=shutil.which("google-chrome"), args=["--no-sandbox"]); c = b.new_context(viewport={"width": 1360, "height": 800}); c.route(lambda u: not u.startswith(U), lambda r: r.abort()); log = []
        def page(at):
            p = c.new_page(); p.on("pageerror", lambda e: log.append(f"{at}: {e}")); p.goto(U + at); p.wait_for_timeout(2600); return p
        ready = ".fcp [data-apply]:enabled"
        p = page("flowcraft-pro.html?new=1"); p.evaluate("document.querySelector('#fcStart')?.remove()"); u = p.evaluate(LOGO, False)
        put = """async u=>{const s=makeShape({t:'image',href:u,w:300,h:200},400,300);s.href=u;state.shapes=[s];doc.pages[0].state.shapes=state.shapes;sel=new Set([s.id]);renderAll()}"""
        ok("several processor cores may be used", p.evaluate("crossOriginIsolated"))
        p.evaluate(put, u); p.evaluate("openVectorize()"); p.wait_for_selector(ready, timeout=20000); ok("pro: a logo is recognised and traced", "4 colours, 4 pieces" in p.inner_text(".fcp .say"), p.inner_text(".fcp .say"))
        p.keyboard.press("Control+d"); p.keyboard.press("Delete"); ok("pro: keys pressed in the window do not reach the drawing", p.evaluate("state.shapes.length") == 1)
        p.evaluate("(i=>{i.value='#00aa55';i.oninput()})([...document.querySelectorAll('.fcp [data-colours] input')].find(i=>i.value[1]=='c'))"); p.select_option(".fcp [data-as]", "pieces"); p.click(".fcp [data-apply]"); p.wait_for_timeout(500)
        ok("pro: every piece is a shape, with the colour that was chosen", p.evaluate("state.shapes.length") == 5 and p.evaluate("state.shapes.some(s=>s.fill=='#00aa55')"), p.evaluate("JSON.stringify(state.shapes.map(s=>s.fill))"))
        p.evaluate("openBgRemove(state.shapes[0])"); p.wait_for_selector(ready, timeout=20000); p.click(ready); p.wait_for_timeout(600)
        alpha = "async h=>{const i=new Image();i.src=h;await i.decode();const c=document.createElement('canvas');c.width=i.naturalWidth;c.height=i.naturalHeight;const x=c.getContext('2d');x.drawImage(i,0,0);return [[5,5],[150,200],[420,200],[300,30]].map(([a,b])=>x.getImageData(a,b,1,1).data[3])}"
        ok("pro: plain background goes without any download", p.evaluate(alpha, p.evaluate("state.shapes[0].href")) == [0, 255, 255, 0]); p.keyboard.press("Control+z"); p.wait_for_timeout(300); ok("pro: undo brings the picture back", p.evaluate("state.shapes[0].href") == u)
        ph = p.evaluate(LOGO, True); p.evaluate(put, ph); p.evaluate("openBgRemove()"); p.wait_for_selector(".fcp .ask"); ok("without the model it asks before downloading", "170 MB" in p.inner_text(".fcp .ask")); p.click(".fcp .ask button:not(.go)"); p.wait_for_timeout(500); ok("the older way is still there", p.evaluate("document.querySelector('#bgrOverlay').classList.contains('open')")); p.keyboard.press("Escape")
        if len(sys.argv) > 1:
            shutil.copy(sys.argv[1], T / "app/FlowCraftApp/models/isnet-general-use.onnx"); p.evaluate("openBgRemove()"); p.wait_for_selector(ready, timeout=120000)
            q = p.locator(".fcp canvas").bounding_box(); k = q["width"] / 600; p.click(".fcp [data-tool=drop]"); p.mouse.move(q["x"] + 300 * k, q["y"] + 200 * k); p.mouse.down(); p.mouse.up(); p.click(ready); p.wait_for_timeout(500)
            a = p.evaluate(alpha.replace("[150,200],[420,200]", "[300,130],[300,200]"), p.evaluate("state.shapes[0].href")); ok("the subject stays, the rest goes, the brush erases", a[0] < 20 and a[1] > 230 and a[2] < 20, str(a))
        p.close()
        p = page("flowcraft-poster.html?new=1"); p.keyboard.press("Escape"); p.evaluate("u=>{const l=baseLayer('image',50,50,300,200,{img:u});doc.layers=[l];selIds=new Set([l.id]);selId=l.id;renderAll()}", u)
        p.evaluate("document.querySelector('#photoPanel [data-pp=removebg]').click()"); p.wait_for_selector(ready, timeout=20000); p.click(ready); p.wait_for_timeout(500); ok("poster: background removed", p.evaluate(alpha, p.evaluate("doc.layers[0].img")) == [0, 255, 255, 0])
        p.evaluate("document.querySelector('#photoPanel [data-pp=vectorize]').click()"); p.wait_for_selector(ready, timeout=20000); p.click(ready); p.wait_for_timeout(600); ok("poster: traced into layers", p.evaluate("doc.layers.length") == 4, str(p.evaluate("doc.layers.length"))); p.close()
        p = page("flowcraft-hub.html"); f = T / "logo.png"; f.write_bytes(base64.b64decode(u.split(",")[1])); p.set_input_files("#qaFiles", str(f)); p.wait_for_timeout(300)
        for act, end in (("vectorize", ".svg"), ("remove-bg", "-nobg.png")):
            p.click(f'[data-act="{act}"]'); p.wait_for_timeout(1200)
            if act == "remove-bg" and p.locator("#qa_ai").count(): p.select_option("#qa_ai", "true")
            p.click("#qaRun"); p.wait_for_selector("#qaOut a[download]", timeout=40000); ok(f"first page: {act}", p.get_attribute("#qaOut a[download]", "download") == "logo" + end); p.wait_for_timeout(300)
        p.screenshot(path="/tmp/hub_qa.png", full_page=True); ok("no trace of the online part", not any(w in p.inner_text("body") for w in ("Papershelf", "Sign in", "Invite"))); p.close()
        ok("no error in any page", not log, "\n".join(dict.fromkeys(log))); b.close()
finally:
    srv.terminate(); shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(good)} passed, {len(bad)} failed"); sys.exit(bool(bad))
