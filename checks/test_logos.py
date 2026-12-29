"""The folder of logos in the three tools: seen, found, put on the page, and nothing else of the disk can be read."""
import json, os, shutil, subprocess, sys, tempfile, urllib.error, urllib.parse, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright
from up import up
ROOT = Path(__file__).resolve().parents[1]; PORT = "8947"; U = f"http://127.0.0.1:{PORT}"; good = bad = 0
def ok(c, t, *more):
    global good, bad
    if c: good += 1
    else: bad += 1; print("WRONG:", t, *more)
tmp = Path(tempfile.mkdtemp()); box = tmp / "x/Logos and brands"; box.mkdir(parents=True); card = tmp / "pm"; card.mkdir()
def svg(c, w=300, h=120): return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}"><rect width="{w}" height="{h}" rx="20" fill="{c}"/><circle cx="60" cy="60" r="34" fill="#fff"/></svg>'
(box / "Norvila.svg").write_text(svg("#1b6fd1")); (box / "Tékora & fils.svg").write_text(svg("#d1382c")); (box / "notes.txt").write_text("private"); (box / ".hidden.svg").write_text(svg("#000")); (tmp / "x/secret.svg").write_text(svg("#000"))
(card / "together.json").write_text(json.dumps({"program": "papershelf", "version": "2.12.0", "together": 2, "library": str(tmp / "none"), "logos": str(box)}))
env = {**os.environ, "LOCALAPPDATA": str(tmp), "XDG_DATA_HOME": str(tmp), "HOME": str(tmp), "PAPERSHELF_MODELS": str(card)}
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", PORT, "--folder", str(tmp / "d")], cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); up(srv)
def code(p):
    try: return urllib.request.urlopen(urllib.request.Request(U + p, headers={"Referer": U + "/"})).status
    except urllib.error.HTTPError as e: return e.code
try:
    ok(code("/logo/Norvila.svg") == 200, "a logo is given"); 
    for p in ("notes.txt", "../secret.svg", "..%2Fsecret.svg", "%2E%2E%2Fsecret.svg", "..%5Csecret.svg", urllib.parse.quote(str(tmp / "x/secret.svg"), safe="")): ok(code("/logo/" + p) in (400, 403, 404), "not given: " + p)
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=shutil.which("google-chrome") or None); p = b.new_page(viewport={"width": 1400, "height": 900}); err = []; p.on("pageerror", lambda e: err.append(str(e)))
        for tool, state in (("pro", "state.shapes.filter(s=>s.type==='image').map(s=>[s.w,s.h,(s.href||'').slice(0,30)])"), ("poster", "doc.layers.filter(l=>l.type==='image'&&l.img).map(l=>[l.w,l.h,l.img.slice(0,30)])"), ("proto", "doc.screens.flatMap(s=>s.comps).filter(c=>c.type==='image'&&c.img).map(c=>[c.w,c.h,c.img.slice(0,30)])")):
            p.goto(f"{U}/flowcraft-{tool}.html?new=1"); p.wait_for_function("typeof pickLogo==='function'"); p.wait_for_timeout(1500); p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); n = p.evaluate(state)
            p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())")
            if tool == "pro": p.evaluate("document.querySelector('[data-tool=logos]').click()")
            elif tool == "poster": p.evaluate("document.querySelector('[data-logos]').click()")
            else: p.evaluate("if(!doc.screens.length){}; document.querySelector('#logoBtn').click()")
            p.wait_for_selector("#fcLogos .one"); names = p.eval_on_selector_all("#fcLogos .one b", "e=>e.map(x=>x.textContent)"); ok(names == ["Norvila", "Tékora & fils"], f"{tool}: the folder is shown", names)
            p.fill("#fcLogos input[type=search]", "tekora"); ok(p.locator("#fcLogos .one").count() == 1, f"{tool}: found without its accent"); p.click("#fcLogos .one"); p.wait_for_selector("#fcLogos", state="detached"); p.wait_for_function(f"n => {state}.length > n", arg=len(n), timeout=15000)
            now = p.evaluate(state); ok(len(now) == len(n) + 1 and abs(now[-1][0] / now[-1][1] - 2.5) < .1 and now[-1][2], f"{tool}: it is on the page, in its own shape", now)
            if os.environ.get("SHOTS"): p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); p.wait_for_timeout(400); p.screenshot(path=f"{os.environ['SHOTS']}/logo-{tool}.png")
        shutil.rmtree(box); p.evaluate("document.querySelector('#logoBtn').click()"); p.wait_for_timeout(600); ok("no folder" in p.inner_text("#fcLogos [data-say]"), "without a folder it says where logos come from"); ok(not err, "no errors", err[:3]); b.close()
finally: srv.terminate(); srv.wait(); shutil.rmtree(tmp, ignore_errors=True)
print(good, "right,", bad, "wrong"); sys.exit(bool(bad))
