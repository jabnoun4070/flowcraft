"""Makes the pictures of the template gallery from the templates themselves: flowcraft/web/templates/<tool>-<id>.webp

    python tools/templates.py [tool] [id …]      needs Chrome and: pip install playwright pillow
"""
import io, json, os, subprocess, sys, tempfile, time
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; OUT = ROOT / "flowcraft/web/templates"; T = tempfile.mkdtemp(); os.environ["LOCALAPPDATA"] = T
W, H = 440, 290                                                             # twice the size it is shown in
tools = [sys.argv[1]] if len(sys.argv) > 1 else ["pro", "poster", "proto", "schema"]; only = sys.argv[2:]
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", "8959", "--folder", T + "/d"], cwd=ROOT, stdout=subprocess.DEVNULL); time.sleep(1.2)
bad = []; made = 0; OUT.mkdir(exist_ok=True)
try:
    with sync_playwright() as pw:
        chrome = next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None)
        b = pw.chromium.launch(executable_path=chrome, args=["--no-sandbox"]); names = {}; info = {}
        for tool in tools:
            p = b.new_page(viewport={"width": 1500, "height": 950}); p.on("pageerror", lambda e: bad.append(f"{tool}: {str(e)[:300]}")); p.on("console", lambda m: bad.append(f"{tool}: {m.text[:300]}") if m.type == "error" and "Failed to load" not in m.text else None)
            p.goto(f"http://127.0.0.1:8959/flowcraft-{tool}.html?new=1"); p.wait_for_timeout(3000); p.evaluate("FCStarters.close()")
            info[tool] = p.evaluate("FCStarters._sets[FCStarters._tool].map(t=>({tool:FCStarters._tool,id:t.id,cat:t.cat,name:t.name,note:t.note}))"); names[tool] = [t["id"] for t in info[tool]]
            for i in [n for n in names[tool] if not only or n in only]:
                r = p.evaluate("""async ([tool,i])=>{FCStarters.close();if(tool==='pro'){state.shapes=[];state.conns=[]}FCStarters._sets[tool].find(t=>t.id===i).build();FCStarters.close();
                    await document.fonts.ready;await new Promise(r=>setTimeout(r,120));const o=FC_EXPORT_SOURCE.svgString({});return {svg:o.str,w:o.w,h:o.h}}""", [tool, i])
                k = 2 * min(W / r["w"], H / r["h"]); c = b.new_context(viewport={"width": max(2, round(r["w"])), "height": max(2, round(r["h"]))}, device_scale_factor=k); q = c.new_page(); q.set_content("<style>body{margin:0;background:#fff}body>svg{display:block}</style>" + r["svg"]); q.wait_for_timeout(150); im = Image.open(io.BytesIO(q.screenshot())).convert("RGB"); c.close()
                f = min(W / im.width, H / im.height); im = im.resize((max(1, round(im.width * f)), max(1, round(im.height * f))), Image.LANCZOS); im.save(OUT / f"{tool}-{i}.webp", quality=86, method=6); made += 1
            p.close()
        b.close()
    if not only and len(tools) == 4:
        keep = {f"{t}-{i}.webp" for t, l in names.items() for i in l}
        for f in OUT.glob("*.webp"):
            if f.name not in keep: f.unlink()
        (OUT / "list.js").write_text("/* made by tools/templates.py */\nexport default " + json.dumps([t for l in info.values() for t in l], ensure_ascii=False, indent=0).replace("\n", "") .replace("}, {", "},\n {") + ";\n", "utf-8")
finally: srv.terminate()
print(made, "pictures,", sum(f.stat().st_size for f in OUT.glob("*.webp")) // 1024, "KB"); print("\n".join(bad)); sys.exit(1 if bad else 0)
