"""Every template of every tool, and the new parts of 1.3 in Pro: gallery, colours, Check tab, charts with their own numbers, CSV. Needs Chrome and playwright."""
from up import SLOW, up  # noqa: F401
import json, os, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; T = tempfile.mkdtemp(); os.environ["LOCALAPPDATA"] = T
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", "8958", "--folder", T + "/d"], cwd=ROOT, stdout=subprocess.DEVNULL); up(srv)
good = bad = 0; U = "http://127.0.0.1:8958/"
def ok(c, name, more=""):
    global good, bad
    if c: good += 1
    else: bad += 1; print("FAIL", name, more)
try:
    with sync_playwright() as pw:
        chrome = next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None)
        b = pw.chromium.launch(executable_path=chrome, args=["--no-sandbox"]); ctx = b.new_context(viewport={"width": 1366, "height": 768}, accept_downloads=True); errs = []
        def page(u, wait=2600):
            p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(u + ": " + str(e)[:200])); p.on("console", lambda m: errs.append(u + ": " + m.text[:200]) if "starter failed" in m.text else None); p.on("dialog", lambda d: d.accept()); p.goto(U + u); p.wait_for_timeout(wait); return p
        listed = json.loads((ROOT / "flowcraft/web/templates/list.js").read_text("utf-8").split("export default", 1)[1].strip().rstrip(";")); total = 0
        for tool in ("pro", "poster", "proto", "schema"):
            p = page(f"flowcraft-{tool}.html?new=1"); T1 = p.evaluate("FCStarters._sets[FCStarters._tool].map(t=>({id:t.id,cat:t.cat,name:t.name,note:t.note}))"); total += len(T1)
            ok([(t["id"], t["name"], t["cat"], t["note"]) for t in listed if t["tool"] == tool] == [(t["id"], t["name"], t["cat"], t["note"]) for t in T1], f"{tool}: the first page knows the same templates. Run tools/templates.py")
            ok(all((ROOT / f"flowcraft/web/templates/{tool}-{t['id']}.webp").is_file() for t in T1), f"{tool}: each has its picture"); ok(p.locator("#fcStart .fcStartCard").count() == len(T1) + 1, f"{tool}: the gallery shows them all")
            ok(p.evaluate("[...document.querySelectorAll('#fcStart img')].slice(0,6).every(i=>i.complete&&i.naturalWidth>50)"), f"{tool}: with pictures"); ok(p.evaluate("(()=>{const r=document.querySelector('#fcStart .gal').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"), f"{tool}: inside the window")
            for t in T1:
                r = p.evaluate("""async ([tool,id])=>{FCStarters.close();if(tool==='pro'){doc.pages=[{name:'P',state:{shapes:[],conns:[],nextId:1},view:{x:0,y:0,z:1}}];doc.cur=0;loadPage(0)}
                    FCStarters._sets[tool].find(t=>t.id===id).build();await new Promise(r=>setTimeout(r,40));const o=FC_EXPORT_SOURCE.svgString({});const x=new DOMParser().parseFromString(o.str,'image/svg+xml');
                    return {n:tool==='pro'?state.shapes.length:tool==='poster'?doc.layers.length:tool==='proto'?doc.screens.length:doc.tables.length,xml:!x.querySelector('parsererror'),nan:/NaN|undefined/.test(o.str),doctor:tool==='pro'?doctorRun().map(f=>f.title+' '+f.note):[],pages:tool==='pro'?doc.pages.length:1}}""", [tool, t["id"]])
                ok(r["n"] > (0 if tool == "pro" else 1) and r["xml"] and not r["nan"], f"{tool} {t['id']} is drawn whole", str(r)[:200]); ok(not r["doctor"], f"{tool} {t['id']} passes its own doctor", "; ".join(r["doctor"])[:260])
            p.close()
        ok(total >= 60, f"there are {total} templates")
        p = page("flowcraft-poster.html?starter=academic"); ok(p.evaluate("doc.layers.length") > 10, "a link of an earlier version still opens something fitting"); p.close()
        p = page("flowcraft-hub.html", 1200); n = p.locator("#exGrid .ex").count(); p.click('#exCats [data-c="*"]'); ok(n == 9 and p.locator("#exGrid .ex").count() == total + 1, "the first page: nine, then all"); p.click('#exCats [data-c="Teaching"]'); k = p.locator("#exGrid .ex").count(); ok(10 < k < total, "one kind"); p.click('#exGrid .ex >> nth=0'); p.wait_for_timeout(2500); ok("flowcraft-" in p.url and p.locator("#fcStart").count() == 0, "a click opens it"); p.close()

        # gallery: search, pages
        p = page("flowcraft-pro.html?new=1"); p.fill("#fcStartFind", "matrix"); ok(p.locator("#fcStartGrid .fcStartCard").count() == 1, "search by what is in it"); p.fill("#fcStartFind", "zzz"); ok("Nothing is called" in p.inner_text("#fcStartGrid"), "nothing found is said"); p.fill("#fcStartFind", ""); p.click('[data-blank="0"]'); ok(p.evaluate("state.page.kind") == "a4", "a blank A4")
        p.evaluate("FCStarters.open()"); p.click('[data-id="fusion"]'); p.wait_for_timeout(200); ok(p.evaluate("doc.pages.length") == 1, "the empty page is used"); p.evaluate("FCStarters.open()"); p.click('[data-id="cnn"]'); p.wait_for_timeout(200); ok(p.evaluate("doc.pages.length") == 2 and p.evaluate("doc.pages[0].state.shapes.length") > 10, "a drawing is never replaced: the template gets a new page"); p.evaluate("loadPage(0)")
        ev = p.evaluate

        # colours
        ev("sel.clear();selConn=null;renderAll()"); p.click("[data-umore]"); before = ev("usedColours().map(c=>[c.color,c.ids.size])"); c0 = ev("state.shapes.find(s=>s.fill==='#DCE9F8').fill.toLowerCase()"); n0 = dict(map(tuple, before))[c0]
        p.locator(f'[data-ucol="{c0}"]').evaluate("e=>{e.value='#ffdd88';e.dispatchEvent(new Event('input',{bubbles:true}));e.value='#ffcc66';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}")
        after = dict(map(tuple, ev("usedColours().map(c=>[c.color,c.ids.size])"))); ok(after.get("#ffcc66") == n0 and c0 not in after, "one colour changed, all its users changed", str(after)); p.keyboard.press("Control+z"); ok(ev("usedColours().map(c=>[c.color,c.ids.size])") == before, "one undo")
        p.locator(f'[data-uname="{c0}"]').evaluate("e=>{e.value='Text family';e.dispatchEvent(new Event('change'))}"); ok(ev(f"doc.colourNames['{c0}']") == "Text family", "a colour has a name"); p.click(f'[data-uuse="{c0}"]'); ok(ev("sel.size") > 0 and ev(f"[...sel].every(i=>JSON.stringify(byId(i)).toLowerCase().includes('{c0}'))"), "select its users"); ev("sel.clear();renderAll()")
        p.select_option("[data-upal]", "muted"); ok(ev("doctorRun().filter(f=>f.kind==='contrast').length") == 0 and ev("usedColours().map(c=>c.color)") != [c[0] for c in before], "another palette, still readable"); p.keyboard.press("Control+z"); ok(ev("usedColours().map(c=>[c.color,c.ids.size])") == before, "and back")

        # Check tab
        p.click('[data-rtab="check"]'); p.wait_for_timeout(100); ok("Nothing to repair" in p.inner_text("#checkPanel"), "a good drawing is called good")
        ev("(()=>{const q=state.shapes.filter(s=>s.type==='rounded');q[0].fontSize=4;q[1].x+=3;q[2].tColor=q[2].fill;renderAll()})()"); p.wait_for_timeout(600); t = p.inner_text("#checkPanel"); ok("too small" in t and "hard to see" in t and "almost in line" in t, "faults appear by themselves", t[:300])
        p.click("#exportBtn"); ok(p.locator("#exportHint").is_visible(), "Export warns"); p.keyboard.press("Escape"); p.mouse.click(700, 740); d = ev("undoStack.length"); p.click('[data-dsee="0"]'); ok(ev("sel.size") > 0, "Show selects it"); p.click("[data-dall]"); p.wait_for_timeout(400); ok("Nothing to repair" in p.inner_text("#checkPanel"), "Repair all", p.inner_text("#checkPanel")[:300]); ok(ev("undoStack.length") == d + 1, "as one step")
        p.select_option("[data-see]", "deutan"); ok(ev("shapeLayer.getAttribute('filter')") == "url(#seeAsF)" and "seeAsF" not in ev("exportSVGString(false).str"), "seen without green, exported with"); p.click("#seeBar button"); ok(ev("!shapeLayer.getAttribute('filter')"), "back to normal"); p.click('[data-rtab="design"]')

        # charts
        ev("(()=>{addPage();const s=makeShape({t:'chart',kind:'bar',w:330,h:230},300,200);state.shapes.push(s);sel=new Set([s.id]);renderAll();fitBtn.click()})()"); q = "state.shapes.find(s=>s.type==='chart')"
        for kind in ev("FCChart.KINDS.map(k=>k[0])"):
            p.select_option('[data-c2="kind"]', kind); ok(ev(f"{q}.kind") == kind and ev("!/NaN|undefined|No data/.test(shapeLayer.innerHTML)") and p.locator('[data-c2="kind"]').input_value() == kind, f"chart {kind} from the panel")
        p.select_option('[data-c2="kind"]', "bar"); p.click("[data-c2-edit]"); p.wait_for_timeout(150); p.fill('#sheetGrid input[data-r="1"][data-c="1"]', "0,75"); p.fill('#sheetGrid input[data-r="0"][data-c="2"]', "Before sd"); p.click("#sheetApply"); D = ev(f"chartData({q})"); ok(D["vals"][0][0] == .75 and ev(f"FCChart.series(chartData({q}),{q}).list.length") == 1, "own numbers, decimal comma, a column of errors", str(D)); ok(ev("state.shapes.every(s=>s.type!=='table')"), "without a table on the drawing")
        csv = T + "/marks.csv"; Path(csv).write_text("Group;Mark;Mark sd\nA;12,5;1,5\nB;14;2\nC;9,75;1\n", "utf-8"); ev("window.showOpenFilePicker=undefined")
        with p.expect_file_chooser() as fc: p.click("[data-csv]")
        fc.value.set_files(csv); p.wait_for_timeout(300); ok(ev(f"chartData({q}).vals[0].join()") == "12.5,14,9.75" and ev(f"{q}.csv") == "marks.csv", "numbers from a CSV with semicolons", str(ev(f"chartData({q})")))
        ok(ev("""(async()=>{const s=state.shapes.find(s=>s.type==='chart');let txt='G,M\\nA,1\\nB,2\\n',m=5;const h={queryPermission:async()=>'granted',requestPermission:async()=>'granted',getFile:async()=>({lastModified:m,text:async()=>txt})};const g=DB.get;DB.get=async(a,k)=>String(k).startsWith('csv:')?h:g(a,k);
            const a=await csvAgain(s,false),b=chartData(s).vals[0].join(),c=await csvAgain(s,false);m=6;txt='G,M\\nA,1\\nB,7\\n';const d=await csvAgain(s,false);DB.get=g;return JSON.stringify([a,b,c,d,chartData(s).vals[0].join()])})()""") == '[true,"1,2",false,true,"1,7"]', "a changed file is read again, an unchanged one is not")
        ok(ev("t=>readRows(t)", 'a,b\n"x, y","say ""hi"""\n\n1,2') == [["a", "b"], ["x, y", 'say "hi"'], ["1", "2"]], "quotes and empty lines of a CSV")
        ev("(()=>{addPage();FCStarters._sets.pro.find(t=>t.id==='results').build()})()"); ev("sel.clear();selConn=null;coloursOpen=true;renderAll()"); ok(ev("(()=>{const c=usedColours().find(c=>c.color==='#0072b2');return c&&c.ids.size})()") == 3, "the colours of charts are colours of the drawing"); p.locator('[data-ucol="#0072b2"]').evaluate("e=>{e.value='#334455';e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}))}"); ok("#334455" in ev("shapeLayer.innerHTML") and "#0072B2" not in ev("shapeLayer.innerHTML"), "and change with them"); p.keyboard.press("Control+z")
        # old drawings keep their colours and numbers
        ok(ev("""(()=>{const s={id:999,type:'chart',kind:'bar',x:0,y:0,w:300,h:200,rot:0,opacity:1,fill:'#FFFFFF',stroke:'#E3E6EE',strokeW:1,legend:true,tableId:null,snapshot:{labels:['a','b'],names:['x','y'],vals:[[1,2],[3,4]]}};const m=chartMarkup(s);return m.includes('#3D6BFF')&&m.includes('#2EA26B')})()"""), "a chart of an earlier version keeps its colours")
        ok(ev("""(()=>{const s=makeShape({t:'rect',w:300,h:90,text:'if (a)\\n    b = 1;'},0,0);return textMarkup(s).includes('\\u00a0\\u00a0\\u00a0\\u00a0b = 1;')})()"""), "the steps of a program stay")
        p.close()
        # the prototype exports what is on its screens
        p = page("flowcraft-proto.html?starter=shop"); ok("Put into the cart" in p.evaluate("FC_EXPORT_SOURCE.svgString({}).str"), "a prototype is exported with its content"); ok(p.evaluate("FCExport.toPNG(FC_EXPORT_SOURCE.svgString({}).str,FC_EXPORT_SOURCE.svgString({}).w,FC_EXPORT_SOURCE.svgString({}).h,800,'#fff').then(b=>b.size)") > 20000, "also as PNG"); p.close()
        ok(not errs, "no error anywhere", str(errs[:4])); b.close()
finally: srv.terminate()
print(f"{good} passed, {bad} failed"); sys.exit(1 if bad else 0)
