"""The program as a person uses it, in a real browser. Needs playwright and Chrome: python checks/test_desktop.py"""
import base64, json, os, shutil, subprocess, sys, tempfile, time, urllib.error, urllib.request
from pathlib import Path
import sys as _s; _s.path.insert(0, str(__import__("pathlib").Path(__file__).resolve().parents[1]))
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
T = Path(tempfile.mkdtemp())
os.environ.update(LOCALAPPDATA=str(T / "app"), HOME=str(T / "home"))
(T / "home").mkdir()
P, F = 8931, T / "docs"
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", str(P), "--folder", str(F)], cwd=ROOT, env=os.environ)
U, good, bad = f"http://127.0.0.1:{P}/", [], []


def ok(name, x, more=""):
    (good if x else bad).append(name)
    print("ok  " if x else "FAIL", name, "" if x else more, flush=True)


def ask(path, body, **h):
    r = urllib.request.Request(U + path, json.dumps(body).encode(), {"X-FlowCraft": "1", **h})
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(r) as a:
            return a.status, json.load(a)
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def files():
    return {p.stem: json.loads(p.read_text()) for p in F.glob("*.flowcraft")}


for _ in range(50):
    try:
        ask("api/table", {"table": "projects"}); break
    except OSError:
        time.sleep(.1)
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=shutil.which("google-chrome"), args=["--no-sandbox"])
        c = b.new_context(viewport={"width": 1360, "height": 800})
        c.route(lambda u: not u.startswith(U), lambda r: r.abort())             # no internet at all
        log, outside = [], []
        c.on("request", lambda r: outside.append(r.url) if r.url.startswith("http") and not r.url.startswith(U) else None)

        def page(at):
            p = c.new_page()
            p.on("pageerror", lambda e: log.append(f"{at}: {e}"))
            p.on("dialog", lambda d: d.accept())
            p.goto(U + at); p.wait_for_timeout(2600)
            return p
        # each tool: new, gallery, build, saved, picture, reload
        for tool, star, probe in (("pro", "flowchart", "doc.pages[0].state.shapes.length"), ("schema", "blog", "doc.tables.length"), ("proto", "onboarding", "doc.screens.length")):
            p = page(f"flowcraft-{tool}.html?new=1")
            if tool == "pro":
                ok("pro: gallery on an empty project", p.locator("#fcStart").count() == 1)
                p.click(f'.fcStartCard[data-id="{star}"]')
            else:
                p.evaluate(f"FCStarters._sets['{tool}'].find(s=>s.id==='{star}').build(); fcAutoSave()")
            p.wait_for_timeout(5500)
            i = p.evaluate("new URLSearchParams(location.search).get('id')")
            mine = next((d for d in files().values() if d["meta"]["id"] == i), None)
            ok(f"{tool}: saved as a file", mine and mine["meta"]["tool"] == tool, str(files().keys()))
            ok(f"{tool}: has a picture", mine and base64.b64decode(mine["preview"])[:4] == b"\x89PNG")
            n = p.evaluate(probe)
            p.reload(); p.wait_for_timeout(2600)
            ok(f"{tool}: the same after a reload", p.evaluate(probe) == n and n >= 3, f"{n} {p.evaluate(probe)}")
            p.close()
        # an example from the hub must not touch the last project
        before = files()
        p = page("flowcraft-schema.html?starter=shop"); p.wait_for_timeout(2500)
        after = files()
        ok("example from the hub is a project of its own", len(after) == len(before) + 1 and all(after[k]["data"] == before[k]["data"] for k in before), f"{list(before)} {list(after)}")
        # send it to the vector editor
        p.evaluate("FCBridge.send('pro',{newDoc:true})"); p.wait_for_timeout(5000)
        s = p.evaluate("({n:doc.pages[0].state.shapes.length,c:doc.pages[0].state.conns.length,drawn:[...document.querySelectorAll('#canvas path, svg path')].length})")
        ok("schema sent to the vector editor: tables and links", s["n"] == 4 and s["c"] == 3, str(s))
        ends = p.evaluate("doc.pages[0].state.conns.map(c=>typeof c.from)")
        ok("the links are drawn between their tables", all(e == "object" for e in ends), str(ends))
        p.wait_for_timeout(1500); p.screenshot(path="/tmp/sent.png")
        for a, z, probe, n in (("pro", "schema", "doc.tables.length", 4), ("schema", "poster", "doc.layers.length", 1), ("proto", "pro", "state.shapes.length*10+state.conns.length", 22), ("proto", "poster", "doc.layers.length", 4), ("pro", "proto", "doc.screens.length", 5)):
            if a != "schema":
                p.goto(U + f"flowcraft-{a}.html?" + ("new=1" if a == "proto" else "starter=flowchart" if z == "proto" else "id=" + p.evaluate("new URLSearchParams(location.search).get('id')"))); p.wait_for_timeout(2600)
            p.evaluate(f"FCBridge.send('{z}',{{newDoc:true}})"); p.wait_for_timeout(5200)
            ok(f"send {a} to {z}", p.evaluate(probe) == n, str(p.evaluate(probe)))
            ok(f"send {a} to {z}: nothing covers it", p.locator("dialog[open]").count() == 0)
            p.screenshot(path=f"/tmp/send_{a}_{z}.png")
        p.close()
        p = page("flowcraft-poster.html?starter=academic"); p.wait_for_timeout(3000)
        ok("poster example from the hub", p.evaluate("doc.layers.length") > 5, str(p.evaluate("doc.layers.length")))
        p.screenshot(path="/tmp/poster.png"); p.close()
        # poster with a text layer and a big picture
        p = page("flowcraft-poster.html?new=1")
        p.keyboard.press("Escape")
        p.evaluate("""()=>{const c=document.createElement('canvas');c.width=c.height=1300;const x=c.getContext('2d'),d=x.createImageData(1300,1300);for(let i=0;i<d.data.length;i++)d.data[i]=i%4==3?255:Math.random()*255;x.putImageData(d,0,0);
          doc.layers.push(baseLayer('image',50,50,300,300,{src:c.toDataURL('image/png')})); renderAll(); fcAutoSave()}""")
        p.wait_for_timeout(6000)
        big = [d for d in files().values() if d["meta"]["tool"] == "poster"]
        ok("poster: a project of more than 2 MB is saved", big and max(len(json.dumps(d["data"])) for d in big) > 4_000_000, str([len(json.dumps(d["data"])) for d in big]))
        p.close()
        # pro with a big picture
        p = page("flowcraft-pro.html?new=1")
        p.keyboard.press("Escape")
        p.evaluate("()=>{const s=makeShape({t:'image',href:'data:image/png;base64,'+'A'.repeat(3e6),w:200,h:200},300,300);state.shapes.push(s);renderAll();fcAutoSave()}")
        p.wait_for_timeout(5000)
        ok("pro: a project of more than 2 MB is saved", any(d["meta"]["tool"] == "pro" and len(json.dumps(d["data"])) > 3e6 for d in files().values()))
        ok("pro: no error status", "fail" not in p.evaluate("document.body.innerText").lower())
        p.close()
        # name, versions, comments, trash
        p = page("flowcraft-schema.html")
        i = p.evaluate("new URLSearchParams(location.search).get('id')")
        p.fill("#fcDocTitle", "Ma base: étudiants / notes"); p.press("#fcDocTitle", "Enter"); p.wait_for_timeout(3000)
        ok("a new name renames the file", "Ma base étudiants notes" in files(), str(list(files())))
        shutil.move(F / "Ma base étudiants notes.flowcraft", F / "Nommé dans Explorer.flowcraft")
        p.goto(U + f"flowcraft-schema.html?id={i}"); p.wait_for_timeout(2600)
        ok("a file renamed in the explorer keeps its new name", p.input_value("#fcDocTitle") == "Nommé dans Explorer", p.input_value("#fcDocTitle"))
        p.evaluate("FCHistory.snapshot(new URLSearchParams(location.search).get('id'),doc,'v','first')"); p.wait_for_timeout(400)
        p.evaluate("doc.tables=doc.tables.slice(0,1);renderAll();fcAutoSave()"); p.wait_for_timeout(2500)
        p.evaluate("document.querySelector('#fcHistBtn').click()"); p.wait_for_timeout(500); p.click(".fcVRest >> nth=0"); p.wait_for_timeout(2500)
        ok("an older version comes back", p.evaluate("doc.tables.length") == 4 and len(files()["Nommé dans Explorer"]["data"]["tables"]) == 4)
        p.evaluate(f"FCComments.add('{i}','Check this')"); p.wait_for_timeout(300)
        ok("a comment is kept", p.evaluate(f"FCComments.count('{i}')") == 1)
        # the same project in two windows
        q = page(f"flowcraft-schema.html?id={i}")
        q.evaluate("doc.tables[0].name='from_window_two';fcAutoSave()"); q.wait_for_timeout(2500)
        p.evaluate("doc.tables[0].name='from_window_one';fcAutoSave()"); p.wait_for_timeout(2500)
        ok("two windows: the second one asks, nothing is lost silently", "changed elsewhere" in p.inner_text("#fcModal") and files()["Nommé dans Explorer"]["data"]["tables"][0]["name"] == "from_window_two")
        q.close(); p.close()
        n = len(files())
        shutil.copy(F / "Nommé dans Explorer.flowcraft", F / "Copie.flowcraft")
        p = page("flowcraft-hub.html")
        ok("hub lists every file, also a copy made by hand", p.locator("#recentList a.card").count() == n + 1, f"{p.locator('#recentList a.card').count()} {n + 1}")
        ids = [d["meta"]["id"] for d in files().values()]
        ok("the copy is a project of its own", len(set(ids)) == len(ids))
        ok("hub shows pictures", p.evaluate("[...document.querySelectorAll('#recentList img')].filter(i=>i.naturalWidth>0).length") >= 4)
        p.fill("#wsSearch", "copie"); p.wait_for_timeout(200)
        ok("hub search", p.locator("#recentList a.card").count() == 1); p.fill("#wsSearch", "")
        p.screenshot(path="/tmp/hub.png", full_page=True)
        p.click(f'.bin[data-id="{i}"]'); p.wait_for_timeout(600)
        ok("delete goes to the trash", "Nommé dans Explorer" not in files() and (F / ".flowcraft-more/trash").exists())
        p.reload(); p.wait_for_timeout(1500); p.click("#wsTrash"); p.wait_for_timeout(600); p.click(".fcTRes"); p.wait_for_timeout(600)
        ok("and comes back", "Nommé dans Explorer" in files()); p.close()
        # data
        (T / "notes.csv").write_text("nom,note,groupe\n" + "\n".join(f"e{k},{k % 20},{'AB'[k % 2]}" for k in range(300)))
        p = page("flowcraft-data.html")
        p.set_input_files("input[type=file] >> nth=0", str(T / "notes.csv")); p.wait_for_timeout(2500)
        ok("data: a CSV is read and analysed", p.evaluate("window.ds&&ds.rows.length") == 300 and "note" in p.inner_text("body"))
        p.screenshot(path="/tmp/data.png"); p.close()
        # export
        p = page("flowcraft-pro.html?starter=architecture")
        p.evaluate("FCExport.open()"); p.wait_for_timeout(300)
        for f, head in (("svg", b"<svg"), ("pdf", b"%PDF")):
            with p.expect_download() as d:
                p.evaluate("FCExport.run('%s')" % {"svg": "vector", "pdf": "pdf"}[f])
            ok(f"export {f}", Path(d.value.path()).read_bytes().lstrip()[:60].find(head) >= 0)
        p.screenshot(path="/tmp/pro.png"); p.close()
        # help and about
        p = page("flowcraft-hub.html"); ok("the first page shows the first steps, once", "New here?" in p.inner_text("#tell")); p.click("#tell button"); p.reload(); p.wait_for_timeout(1500); ok("and not again", not p.inner_text("#tell")); p.click("text=Getting started"); p.wait_for_timeout(700)
        from flowcraft import __version__ as V
        for k, w in (("start", "Your first drawing"), ("updates", V), ("ready", "Finding the subject"), ("news", "Version " + V), ("report", "Copy"), ("terms", "No warranty"), ("privacy", "Who is contacted"), ("notice", "VTracer"), ("licence", "MIT License"), ("security", "Report a vulnerability"), ("about", "Jihed Jabnoun")):
            p.click(f'nav a[href="#{k}"]'); p.wait_for_timeout(350); t = p.inner_text("main"); ok(f"help: {k}", w in t and "undefined" not in t and "**" not in t and "](" not in t, t[:200])
        p.close()
        ok("no error in any page", not log, "\n     ".join(dict.fromkeys(log)))
        ok("nothing asks the internet", not outside, str(set(outside))[:300])
        b.close()
    # who may ask
    ok("another website may not ask", ask("api/table", {"table": "projects"}, Origin="https://evil.example")[0] == 403)
    ok("another name for this computer may not ask", ask("api/table", {"table": "projects"}, Host="evil.example")[0] == 403)
    ok("no way out of the web folder", ask("api/table", {"table": "projects", "do": "delete", "where": [["id", "eq", "../../x"]]})[0] == 200 and len(files()) > 3)
    # a project from another folder, opened by double-click
    x = T / "usb"; x.mkdir(); k = next(iter(files())); d = files()[k]; d["meta"].update(id="11111111-2222-3333-4444-555555555555", title="From USB")
    (x / "From USB.flowcraft").write_text(json.dumps(d))
    ok("a file elsewhere opens where it is", "id=11111111" in ask("api/open", {"file": str(x / "From USB.flowcraft")})[1].get("page", "") and (x / "From USB.flowcraft").exists())
    ok("a wrong file says so", ask("api/open", {"file": str(T / "notes.csv")})[0] == 400)
    # Papershelf
    lib, src = T / "home/Papershelf", T / "home/Mes fichiers"; lib.mkdir(); src.mkdir()
    (lib / "source.json").write_text(json.dumps({"folder": str(src)}))
    n = len(files()); r = ask("api/shelf", {"move": True})[1]
    ok("connect to Papershelf moves the projects", r.get("inside") and r.get("current") and r["moved"] == n and len(list((src / "FlowCraft").glob("*.flowcraft"))) == n and not files(), str(r))
    ok("they are still all there for FlowCraft", len(ask("api/table", {"table": "projects"})[1]["rows"]) == n + 1)
finally:
    srv.terminate()
    if "--keep" in sys.argv: print("kept", T)
    else: shutil.rmtree(T, ignore_errors=True)
print(f"\n{len(good)} passed, {len(bad)} failed")
sys.exit(bool(bad))
