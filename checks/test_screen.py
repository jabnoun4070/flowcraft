"""The screen of Pro, used the way a person does: menus, tools, the bar beside a shape, the page, arrows. Needs Chrome and playwright."""
from up import SLOW, up  # noqa: F401
import os, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; T = tempfile.mkdtemp(); os.environ["LOCALAPPDATA"] = T
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", "8957", "--folder", T + "/d"], cwd=ROOT, stdout=subprocess.DEVNULL); up(srv)
good = bad = 0
def ok(c, name, more=""):
    global good, bad
    if c: good += 1
    else: bad += 1
    print("ok  " if c else "FAIL", name, "" if c else more)
try:
    with sync_playwright() as pw:
        chrome = next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None)
        b = pw.chromium.launch(executable_path=chrome, args=["--no-sandbox"]); ctx = b.new_context(viewport={"width": 1366, "height": 768}, accept_downloads=True)
        errs = []
        def fresh(size=None):
            p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.on("dialog", lambda d: d.dismiss())
            if size: p.set_viewport_size(size)
            p.goto("http://127.0.0.1:8957/flowcraft-pro.html?starter=flowchart"); p.wait_for_timeout(2600); p.evaluate("fitBtn.click()"); return p
        p = fresh(); ev = p.evaluate
        at = lambda i: ev(f"(()=>{{const q=state.shapes[{i}],r=svg.getBoundingClientRect();return [r.left+view.x+(q.x+q.w/2)*view.z,r.top+view.y+(q.y+q.h/2)*view.z]}})()")
        empty = lambda: p.mouse.click(1000, 90)
        ok(ev("topbar.scrollWidth<=topbar.clientWidth+1 && topbar.getBoundingClientRect().height<=60"), "the top bar is one line")
        ok(ev("rail.scrollHeight<=rail.clientHeight+1"), "all tools fit on a laptop screen")

        # the bar beside a shape
        p.mouse.click(*at(0)); p.wait_for_timeout(80)
        ok(p.locator("#selBar.show").count() == 1, "a bar appears beside the shape")
        ok(ev("(()=>{const a=selBar.getBoundingClientRect(),q=state.shapes[0],r=svg.getBoundingClientRect(),y=r.top+view.y+q.y*view.z,h=q.h*view.z;return a.bottom<=y||a.top>=y+h})()"), "and does not cover it")
        p.locator('#selBar [data-sc="fill"]').evaluate("e=>{e.value='#ff8800';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}")
        ok(ev("state.shapes[0].fill") == "#ff8800", "its colour changes from the bar"); p.keyboard.press("Control+z"); ok(ev("state.shapes[0].fill") != "#ff8800", "one undo takes it back")
        p.mouse.click(*at(0)); x, y = at(0); p.mouse.move(x + 20, y + 5); p.mouse.down(); p.mouse.move(x + 60, y + 20, steps=4)
        ok(p.locator("#selBar.show").count() == 0, "the bar is away while the shape moves"); p.mouse.up(); p.wait_for_timeout(60); ok(p.locator("#selBar.show").count() == 1, "and back after"); p.keyboard.press("Control+z")
        p.mouse.click(*at(0)); n = ev("state.shapes.length"); p.click('#selBar [data-sb="dup"]'); ok(ev("state.shapes.length") == n + 1, "duplicate"); p.click('#selBar [data-sb="more"]'); ok(p.locator("#ctxMenu.open .mi").count() > 8, "more opens the full list"); p.keyboard.press("Escape"); p.mouse.click(700, 740)
        ev("sel=new Set([state.shapes[state.shapes.length-1].id]);renderAll()"); p.click('#selBar [data-sb="del"]'); ok(ev("state.shapes.length") == n, "delete")
        ev("sel=new Set(state.shapes.slice(0,2).map(q=>q.id));renderAll()"); p.click('#selBar [data-sb="align"]'); r = p.locator("#alignMenu.open").bounding_box(); ok(r and r["y"] >= 0 and r["y"] + r["height"] <= 768 and r["x"] > 0, "align opens on the screen", str(r)); empty()
        ev("sel=new Set(state.shapes.slice(0,2).map(q=>q.id));renderAll()"); p.click('#selBar [data-sb="group"]'); ok(ev("state.shapes[0].grp!=null&&state.shapes[0].grp===state.shapes[1].grp"), "group"); p.click('#selBar [data-sb="ungroup"]'); ok(ev("state.shapes[0].grp==null"), "ungroup")
        ev("sel.clear();selConn=state.conns[0].id;renderAll()"); ok(p.locator('#selBar.show [data-sb="rev"]').count() == 1, "an arrow has its own bar"); f = ev("state.conns[0].from.shapeId"); p.click('#selBar [data-sb="rev"]'); ok(ev("state.conns[0].to.shapeId") == f, "turn the arrow round"); p.keyboard.press("Control+z")

        # the arrow tool
        empty(); p.click("#arrowBtn"); ok(ev("arrowBtn.classList.contains('active')&&!selectBtn.classList.contains('active')"), "the arrow tool is on")
        n = ev("state.conns.length"); a, c = at(0), at(4); p.mouse.move(*a); p.mouse.down(); p.mouse.move((a[0]+c[0])/2, (a[1]+c[1])/2, steps=4); p.mouse.move(*c, steps=4); p.mouse.up()
        ok(ev("state.conns.length") == n + 1 and ev("(()=>{const c=state.conns.at(-1);return c.from.shapeId===state.shapes[0].id&&c.to.shapeId===state.shapes[4].id&&c.to.t==null&&c.autoSide!==false})()"), "drag from shape to shape makes an arrow")
        ok(ev("arrowMode"), "and the tool stays for the next one"); p.click("#penBtn"); ok(ev("!arrowMode&&FC_DRAW.tool==='pen'"), "another tool takes over"); p.keyboard.press("v"); ok(ev("selectBtn.classList.contains('active')&&!FC_DRAW.tool"), "V goes back to Select")
        p.keyboard.press("a"); ok(ev("arrowMode"), "A is the arrow tool"); p.keyboard.press("Escape"); ok(not ev("arrowMode"), "Escape leaves it"); p.keyboard.press("Control+z") if ev("state.conns.length") > n else None

        # the page
        ev("sel.clear();selConn=null;renderAll()"); p.select_option("[data-page-kind]", "a4"); p.wait_for_timeout(80)
        size = lambda: ev("(()=>{const o=exportSVGString(false),v=o.str.match(/viewBox=\"([^\"]+)/)[1].split(' ');return [+v[2]*25.4/96,+v[3]*25.4/96].map(v=>Math.round(v*10)/10).sort((a,b)=>a-b)})()")
        ok(size() == [210, 297], "an A4 page exports as A4", str(size())); ok(ev("(()=>{const r=paperLayer.getBoundingClientRect(),q=stage.getBoundingClientRect();return r.left>=q.left&&r.right<=q.right&&r.top>=q.top&&r.bottom<=q.bottom})()"), "the whole page is on the screen")
        ev("pageCrop=false"); ok(size() != [210, 297], "without the crop all of the drawing is exported"); ev("pageCrop=true")
        w = ev("state.page.w"); p.click("[data-page-turn]"); ok(ev("state.page.h") == w, "turn the page"); p.click("[data-page-in]"); ok(ev("outsidePage()") == 0, "fit the drawing into the page")
        r = ev("""(()=>{const c=state.conns[0],q=state.shapes[0];c.wps=[[q.x+q.w+50,q.y]];q.locked=true;const f=()=>[(c.wps[0][0]-q.x)/q.w,q.w/c.strokeW,q.fontSize/(c.lSize||12)].map(v=>Math.round(v*10)/10),a=f();state.page.w/=2;state.page.h/=2;fitIntoPage();const b=f(),o=[a,b,outsidePage(),q.locked];delete c.wps;q.locked=false;state.page.w*=2;state.page.h*=2;return o})()""")
        ok(all(abs(x - y) <= max(.3, x * .06) for x, y in zip(*r[:2])) and r[2:] == [0, True], "arrows, their words and locked shapes shrink with the rest", str(r)); ev("fitIntoPage()")
        import re
        p.click("#exportBtn")
        with p.expect_download(timeout=70000) as d: p.click("#exportMenu [data-act=pdf]")
        d.value.save_as(T + "/x.pdf"); raw = open(T + "/x.pdf", "rb").read(); box = [float(v) for v in re.search(rb"/MediaBox \[([^\]]+)", raw).group(1).split()]
        ok(sorted(round(v * 25.4 / 72) for v in box[2:]) == [210, 297] and raw.count(b"/Type /Page\n") == 1 and b"/Font" in raw, "the PDF is one A4 sheet with real text", str(box))
        ev("state.shapes[0].x=state.page.x-40;renderAll()"); ok("1 object reaches" in p.inner_text("#format"), "a shape over the edge is told", p.inner_text("#format")[:200])
        ev("sel=new Set([state.shapes[0].id]);renderAll()"); p.click('[data-word="arrange"]'); p.click('#wordMenu .mi:has-text("Align and space")'); ok(p.locator("#alignMenu.open").count() == 1, "align from the menu"); p.click("#alKeyPage"); p.click('#alignMenu [data-al="hcenter"], #alignMenu [data-al="center"], #alignMenu [title="Align centers horizontally"]') if p.locator('#alignMenu [data-al="hcenter"], #alignMenu [data-al="center"], #alignMenu [title="Align centers horizontally"]').count() else ev("applyAlign(Object.keys(ALIGN_OPS).find(k=>ALIGN_OPS[k]==='x'&&!/left|right/.test(k)))")
        ok(abs(ev("state.shapes[0].x+state.shapes[0].w/2-state.page.x-state.page.w/2")) < 1, "one shape to the middle of the page")
        ev("sel.clear();renderAll();alignToKey=false"); empty(); ev("sel.clear();selConn=null;renderAll()"); p.select_option("[data-page-kind]", "col1"); ok(size() == [70, 85], "a paper figure of one column", str(size()))
        p.wait_for_timeout(900); ev("syncPage()"); ok(ev("doc.pages[doc.cur].state.page.kind") == "col1", "the page is saved with the drawing"); p.select_option("[data-page-kind]", ""); ok(ev("!state.page"), "and can be taken away"); p.keyboard.press("Control+z"); ok(ev("!!state.page"), "undo brings it back")

        # tabs, map, shapes
        p.click('[data-rtab="layers"]'); ok(p.locator("#layersList .lrow").first.is_visible() and not p.locator("#format").is_visible(), "the layers tab"); p.click('[data-rtab="design"]'); ok(p.locator("#format").is_visible(), "the design tab")
        ok(not p.locator("#minimap").is_visible(), "the map is away at first"); p.click("#mapBtn"); m, z = p.locator("#minimap").bounding_box(), p.locator("#zoomBar").bounding_box(); ok(m["y"] + m["height"] <= z["y"], "the map stands above the zoom"); p.click("#mapBtn")
        p.click("#shapesBtn"); ok(not p.locator("#sidebar").is_visible(), "hide the shapes"); p.click("#shapesBtn"); ok(p.locator("#sidebar").is_visible(), "show them")
        p.focus('[data-word="file"]'); p.keyboard.press("ArrowDown"); p.keyboard.press("ArrowRight"); ok(ev("wordOpen") == "edit", "the menus work with the keyboard"); p.keyboard.press("Escape"); ok(ev("wordOpen") is None, "Escape shuts them")
        p.click('[data-word="file"]'); p.click('[data-word="file"]'); ok(ev("wordOpen") is None, "a second click shuts a menu"); p.click('[data-word="file"]'); p.hover('[data-word="view"]'); ok(ev("wordOpen") == "view", "moving along opens the next"); p.keyboard.press("Escape")
        p.set_viewport_size({"width": 1024, "height": 640}); ok(ev("topbar.getBoundingClientRect().height<=60&&exportBtn.getBoundingClientRect().right<=innerWidth"), "a small window still shows Export"); p.close()

        # every command of every menu, each on a new drawing
        ok(not errs, "no error so far", str(errs[:3])); errs.clear(); p = fresh()
        names = p.evaluate("Object.fromEntries(Object.keys(WORDS).map(k=>[k,WORDS[k]().filter(q=>q).map(q=>q[0])]))"); done = 0; dead = []
        skip = {"Show the file in its folder", "Open my projects folder", "Save now"}
        for k, items in names.items():
            for t in items:
                if t in skip: continue
                p.close(); p = ctx.new_page(); p.on("pageerror", lambda e, t=t: errs.append(t + ": " + str(e)[:200])); p.on("dialog", lambda d: d.accept()); p.goto("http://127.0.0.1:8957/flowcraft-pro.html?starter=flowchart"); p.wait_for_timeout(1300)
                p.evaluate("state.shapes[0].type='arrowR';state.shapes[0].rot=20;sel=new Set(state.shapes.slice(0,2).map(q=>q.id));renderAll();window.__h=0;new MutationObserver(l=>{for(const m of l)if(!m.target.closest?.('#wordMenu,.word,#fcStatus,#topbar .tbtn'))__h++}).observe(document.body,{subtree:true,childList:true,attributes:true});window.open=()=>{__h+=1;return null}")
                p.click(f'[data-word="{k}"]'); it = p.locator("#wordMenu .mi", has_text=t).first
                if it.is_disabled(): done += 1; continue
                p.evaluate("setTimeout(()=>{__h=0},60)"); p.wait_for_timeout(90)
                chooser = []; p.on("filechooser", lambda c: chooser.append(1)); it.click(); p.wait_for_timeout(260); done += 1
                if k in ("arrange",) and t.startswith("Flip"):
                    r = p.evaluate("state.shapes[0].rot"); p.keyboard.press("Control+z"); ok(r == -20 and p.evaluate("state.shapes[0].rot") == 20, t + ", with one undo", str(r))
                if p.evaluate("__h") < 1 and not chooser: dead.append((t, p.evaluate("__h")))
                box = p.evaluate("(()=>{const m=[...document.querySelectorAll('.menu.open')].map(m=>m.getBoundingClientRect());return m.every(r=>r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1&&(r.left>70||r.top>40))})()")
                if not box: dead.append((t, "off the screen"))
        ok(done > 45 and not errs, f"all {done} menu commands run without an error", str(errs[:5])); ok(not dead, "and each one does something", str(dead)); b.close()
finally: srv.terminate()
print(f"\n{good} passed, {bad} failed"); sys.exit(1 if bad else 0)
