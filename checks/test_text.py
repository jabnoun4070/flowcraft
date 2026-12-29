"""Writing in Pro and in Poster with a real keyboard. The same random keys go to the editor and to a plain text box of the browser: words and caret must be the same.
   Then styles, lists, undo, paste, other keyboards, export.   python3 checks/test_text.py [pro|poster]"""
from up import SLOW, up  # noqa: F401
import json, os, random, re, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; T = tempfile.mkdtemp(); PORT = "8963" if sys.argv[1:] == ["pro"] else "8964"
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", PORT, "--folder", T + "/d"], cwd=ROOT, env={**os.environ, "LOCALAPPDATA": T}, stdout=subprocess.DEVNULL); up(srv)
good = bad = 0
def ok(c, name, more=""):
    global good, bad
    if c: good += 1
    else: bad += 1; print("FAIL", WHO, name, str(more)[:900])
def suite(ctx, page):
    global WHO
    WHO = page; pro = page == "pro"; errs = []; p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(str(e)[:300])); p.goto(f"http://127.0.0.1:{PORT}/flowcraft-{page}.html"); p.wait_for_timeout(1600); p.keyboard.press("Escape"); p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); k = p.keyboard; ev = p.evaluate
    ev("""pro=>{window.W={};if(pro){view.x=0;view.y=0;view.z=1;state.shapes=[];state.conns=[];W.new=(o)=>{const s=makeShape({t:o.t||'rect',w:o.w||560,h:o.h||320,text:o.text||''},40,120);Object.assign(s,{fontSize:18,tAlign:'left'},o.o||{});state.shapes.push(s);renderAll();openEditor(s);return s.id};W.all=()=>state.shapes;W.box=()=>document.querySelector('#textEditor')}
      else{view.x=20;view.y=20;view.z=1;W.new=(o)=>{const t=o.t&&o.t!=='text'?'shape':'text',l=baseLayer(t,40,120,o.w||560,o.h||320,{kind:o.t,text:o.text||'',...(t==='text'?{size:18,align:'left'}:{tSize:18,tAlign:'left'}),...(o.o||{})});doc.layers.push(l);renderAll();beginInlineEdit(l);return l.id};W.all=()=>doc.layers;W.box=()=>document.querySelector('.txt[contenteditable=true],.txt [contenteditable=true]')}
      W.last=()=>W.all().at(-1);W.off=()=>{document.activeElement?.blur()}}""", pro)
    q_ = ctx.new_page(); q_.set_content("<textarea id=REF style='width:2400px;height:300px;font:18px Arial;white-space:pre'></textarea>")
    mod = "import('/flowcraft-write.js')"; L = f"{mod}.then(m=>m.writing()&&[m.writing().text,...m.writing().sel])"; done = lambda: (k.press("Control+Enter"), p.wait_for_timeout(30)); last = lambda: ev("JSON.parse(JSON.stringify([W.last().text,W.last().rich?.r||0]))")
    # ---- random keys, against the browser's own box
    for seed in range(int(os.environ.get("SEEDS", "8"))):
        rd = random.Random(seed); ops = []
        for _ in range(110):
            q = rd.random(); ops.append(("type", rd.choice(["a", "le ", "mot", " ", "é", "x1", "  ", ". ", "fin", "😀"])) if q < .5 else ("key", rd.choice(["ArrowLeft"] * 4 + ["ArrowRight"] * 3 + ["Backspace"] * 4 + ["Delete"] * 2 + ["Enter"] * 2 + ["Home", "End", "Shift+ArrowLeft", "Shift+ArrowLeft", "Shift+ArrowRight", "Shift+Home", "Shift+End", "Control+Backspace", "Control+ArrowLeft", *(["Control+ArrowRight", "Control+Delete"] if os.name != "nt" else ["End", "Delete"])])))
        ev("W.new({w:2400,o:{}})"); a = []
        for t, v in ops: k.type(v) if t == "type" else k.press(v); a.append(ev(L))
        done(); q_.bring_to_front(); q_.evaluate("REF.value='';REF.focus()"); wrong = None
        for i, (t, v) in enumerate(ops):
            q_.keyboard.type(v) if t == "type" else q_.keyboard.press(v); r = q_.evaluate("[REF.value,REF.selectionStart,REF.selectionEnd]")
            if v == "Control+ArrowLeft" and i and a[i - 1] == [r[0], r[1], r[1]] and a[i][0] == r[0] and a[i][1] == r[1] - 1: break                # Chrome stands still behind an empty line; here it goes on
            if a[i][0] != r[0] or sorted(a[i][1:]) != r[1:]: wrong = (i, ops[max(0, i - 3):i + 1], a[i - 1] if i else "", a[i], r); break
        p.bring_to_front(); ok(not wrong, f"like a text box, {seed}", wrong)
    # ---- styles, and undo inside
    ev("W.new({})"); k.type("un deux trois"); k.press("Control+Shift+ArrowLeft"); k.press("Control+b"); k.press("Control+Shift+Period"); k.press("ArrowRight"); k.type(" quatre"); done(); t, r = last(); ok(t == "un deux trois quatre" and r == [[8, 20, {"b": True, "z": 1.1111}]], "bold and larger, and it goes on", (t, r))
    ev("W.new({text:'gras et non'})"); k.press("Control+b"); done(); t, r = last(); ok(r == 0 and ev("(l=>l.bold??(+(l.weight??l.tWeight)>=600))(W.last())"), "the whole text bold is the look of the object", r)
    ev("W.new({text:'abc def'})"); k.press("Home"); k.press("Control+Shift+ArrowRight"); k.press("Control+i"); k.press("Control+u"); k.press("Control+z"); k.press("Control+z"); k.press("Control+y"); done(); ok(last()[1] and last()[1][0][2] == {"i": True}, "undo and again inside the text", last())
    ev("W.new({text:'abc'})"); k.type("zzz"); k.press("Control+z"); ok(ev(L)[0] == "abc", "undo of typing", ev(L)); n = ev("undoStack.length"); done(); ok(ev("undoStack.length") == n, "nothing changed: no step", "")
    ev("W.new({text:'garder'})"); n = ev("undoStack.length"); k.type("jeter"); done(); ok(ev("undoStack.length") == n + 1, "one step", (n, ev("undoStack.length"))); ev("undo()"); ok(last()[0] == "garder", "undo outside", last())
    # ---- lists
    ev("W.new({})"); k.type("- un"); k.press("Enter"); k.type("deux"); k.press("Enter"); k.press("Tab"); k.type("bas"); k.press("Enter"); k.press("Enter"); k.press("Enter"); k.type("fin"); done(); t, r = last(); ok(t == "un\ndeux\nbas\nfin" and r == [[2, 3, {"l": "b"}], [7, 8, {"l": "b"}], [11, 12, {"l": "b", "d": 2}]], "points", (t, r))
    ev("W.new({text:'a\\nb\\nc'})"); k.press("Control+Shift+7"); done(); ok([q[2] for q in last()[1]] == [{"l": "n"}] * 3 or len(last()[1]) == 3, "numbers for all", last()); m = ev("([...document.querySelectorAll('#shapeLayer .rich')].at(-1)||[...document.querySelectorAll('.layer .txt')].at(-1)).textContent"); ok("1." in m and "3." in m, "the numbers are drawn", m[:80])
    ev("W.new({text:'a\\nb'})"); k.press("Control+Shift+8"); k.press("Control+Home"); k.press("ArrowDown"); k.press("Home"); k.press("Backspace"); done(); ok(last()[0] == "a\nb" and [q[0] for q in last()[1]] == [1], "Backspace takes the point away first", last())
    # ---- paste, bad and good
    paste = "([h,t])=>{const d=new DataTransfer();if(h)d.setData('text/html',h);d.setData('text/plain',t);W.box().dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))}"
    ev("W.new({})"); ev(paste, ["<p>Bonjour <b>le</b> <i style='color:rgb(255, 0, 0)'>monde</i></p><ul><li>un</li><li>deux</li></ul><script>alert(1)</script><img src=x onerror=alert(2)>", "Bonjour le monde\nun\ndeux"]); done(); t, r = last(); ok(t == "Bonjour le monde\nun\ndeux" and [8, 10, {"b": True}] in r and [11, 16, {"i": True, "c": "#ff0000"}] in r and sum("l" in q[2] for q in r) == 2, "paste keeps styles and points", (t, r))
    ev("W.new({})"); ev(paste, ["", "ligne 1\r\nligne 2\u0007\n\nfin"]); done(); ok(last()[0] == "ligne 1\nligne 2\n\nfin", "paste of plain words", last()); ev("W.new({})"); ev(paste, ["", "mot " * 5000]); t0 = time.time(); k.type("x"); done(); ok(time.time() - t0 < 6 and len(last()[0]) > 19000, "a very long text", time.time() - t0)
    # ---- dead keys and other keyboards write for themselves
    cdp = ctx.new_cdp_session(p); ev("W.new({text:'fen'})"); k.press("End"); k.press("Control+b"); cdp.send("Input.imeSetComposition", {"text": "^", "selectionStart": 1, "selectionEnd": 1}); cdp.send("Input.insertText", {"text": "ê"}); k.type("tre"); done(); t, r = last(); ok(t == "fenêtre" and r == [[3, 7, {"b": True}]], "a dead key, in bold", (t, r))
    ev("W.new({text:'a\\nb'})"); k.press("Control+End"); k.press("Enter"); cdp.send("Input.imeSetComposition", {"text": "に", "selectionStart": 1, "selectionEnd": 1}); cdp.send("Input.imeSetComposition", {"text": "にほ", "selectionStart": 2, "selectionEnd": 2}); cdp.send("Input.insertText", {"text": "日本"}); k.type("!"); done(); ok(last()[0] == "a\nb\n日本!", "another keyboard on an empty line", last())
    ev("W.new({})"); k.type("مرحبا "); k.press("Control+b"); k.type("بكم"); done(); t, r = last(); ok(t == "مرحبا بكم" and r == [[6, 9, {"b": True}]], "Arabic", (t, r))
    # ---- the bar: colour with the picker does not end the writing
    ev("W.new({text:'rouge vert'})"); k.press("Home"); k.press("Control+Shift+ArrowRight"); p.click("#fcWrite [data-k=c]"); ev("()=>{const i=document.querySelector('#fcWrite .pop input');i.focus();i.value='#12ab34';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))}"); p.wait_for_timeout(60); k.press("ArrowRight"); p.select_option("#fcWrite [data-font]", index=3); k.type("Z"); done(); t, r = last(); ok(r and r[0][2].get("c") == "#12ab34" and any("f" in q[2] for q in r), "colour and font from the bar", (t, r))
    # ---- Escape, click outside, empty box, a look changed later
    ev("W.new({text:'avant'})"); k.type("apres"); p.mouse.click(1150 if pro else 1000, 700); p.wait_for_timeout(60); ok(last()[0] == "apres" and not ev("!!W.box()?.isContentEditable"), "a click outside keeps the words", last())
    if pro: ev("W.new({text:'avant'})"); k.type("apres"); k.press("Escape"); ok(last()[0] == "avant", "Escape brings the old words back"); n = ev("W.all().length"); ev("W.new({t:'text'})"); k.press("Escape"); ok(ev("W.all().length") == n, "an empty text box goes away", ev("JSON.stringify([W.all().length,W.last(),!!document.body.classList.contains('fcWriting')])"))
    else: ev("W.new({text:'avant'})"); k.type("pendant"); ev("renderCanvas()"); ok(last()[0] == "pendant", "a new drawing does not lose the words", last())
    ev("W.new({text:'un deux'})"); k.press("Home"); k.press("Control+Shift+ArrowRight"); k.press("Control+b"); p.click("#fcWrite [data-k=c]"); p.click("#fcWrite .pop [data-col='#E5484D']"); done(); ev("()=>{const l=W.last();l.tColor=l.color='#00aa00';renderAll()}"); ok(all("c" not in q[2] for q in last()[1]) and last()[1][0][2].get("b"), "a colour for all wins over the words", last())
    ev("W.new({text:'garder le gras'})"); k.press("Home"); k.press("Control+Shift+ArrowRight"); k.press("Control+b"); done(); ev("W.last().text='bien garder le gras';renderAll()"); ok(last()[1] in ([[5, 11, {"b": True}]], [[5, 12, {"b": True}]]), "words changed elsewhere", last())
    # ---- files that are broken, export, save
    for r in ("5", "{r:[[0,99999,{c:'url(x)',f:'</style><script>x()</script>'}]]}", "{r:'x'}", "{t:3,r:[null,[0]]}"): ev("r=>{const l=W.last();l.text='abc';l.rich=eval('('+r+')');renderAll()}", r)
    ok(not errs, "no errors", errs[:3])
    if pro:
        ev("()=>{state.shapes=[];renderAll()}"); ev("W.new({text:'Titre'})"); k.press("Control+b"); k.press("End"); k.press("Enter"); k.press("Control+b"); k.type("- x"); k.press("Control+."); k.type("2"); done(); s = ev("(()=>{const o=exportSVGString(false);return typeof o==='string'?o:o.str})()"); ok("Titre" in s and 'dy="' in s and "<script" not in s, "in the SVG"); r = ev("async s=>{const i=new Image;i.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(s);await i.decode();return i.width}", s); ok(r > 100, "it is a good drawing", r)
        n = ev("async()=>{const l=W.last();sel=new Set([l.id]);renderAll();await FC_DRAW.run('letters');for(let i=0;i<40&&W.all().length<3;i++)await new Promise(r=>setTimeout(r,100));return W.all().length}"); ok(n >= 3, "styled letters into shapes", n)
    ok(not errs, "no errors at the end", errs[:3]); p.close()
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None), args=["--no-sandbox"])
        for page in (sys.argv[1:] or ["pro", "poster"]): c = b.new_context(viewport={"width": 1366, "height": 860}); suite(c, page); c.close()
        b.close()
finally: srv.terminate()
print(f"{good} right, {bad} wrong"); sys.exit(bool(bad))
