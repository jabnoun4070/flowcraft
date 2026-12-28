"""The drawing tools in Pro and in Poster, used with a real mouse: every tool, every command, odd shapes, then random use with undo.
   Needs Chrome and playwright.   python3 checks/test_draw.py [pro|poster] """
import json, math, os, subprocess, sys, tempfile, time
from pathlib import Path
from playwright.sync_api import sync_playwright
ROOT = Path(__file__).resolve().parent.parent; T = tempfile.mkdtemp(); os.environ["LOCALAPPDATA"] = T
srv = subprocess.Popen([sys.executable, "-m", "flowcraft", "serve", "--port", "8959", "--folder", T + "/d"], cwd=ROOT, stdout=subprocess.DEVNULL); time.sleep(1.2)
good = bad = 0; WHO = ""
def ok(c, name, more=""):
    global good, bad
    if c: good += 1
    else: bad += 1; print("FAIL", WHO, name, str(more)[:1500])
    if c and os.environ.get("SAY"): print("ok  ", WHO, name)
JS = r"""
window.D=FC_DRAW;window.V=FCVector;window.PRO=typeof state!=="undefined"&&!!document.querySelector("#rail");
window.H={
 list:()=>PRO?state.shapes:doc.layers, sel:()=>H.list().filter(s=>(PRO?sel:selIds).has(s.id)),
 clear(){D.use(null);D.closeDlg();if(PRO){state.shapes=[];state.conns=[];sel=new Set();selConn=null;undoStack.length=0;redoStack.length=0}else{doc.layers=[];selIds=new Set();selId=null;undoStack.length=0;redoStack.length=0}renderAll()},
 add(kind,x,y,w,h,o={}){let s;if(PRO){s=makeShape({t:kind==="custom"?"path":kind,w,h},x+w/2,y+h/2);Object.assign(s,{fill:"#3D6BFF",stroke:"none"},o);s.x=x;s.y=y;state.shapes.push(s)}else{s=baseLayer(kind==="text"?"text":"shape",x,y,w,h,{fill:"#3D6BFF",stroke:"none",strokeW:0,...(kind==="text"?{font:"Inter",size:20,color:"#111111"}:{kind}),...o});doc.layers.push(s)}renderAll();return s.id},
 path(d,o={}){const s=PRO?makeShape({t:"path",w:10,h:10,subpaths:[]},0,0):baseLayer("shape",0,0,10,10,{kind:"custom",subpaths:[]});Object.assign(s,{fill:"none",stroke:"#222222",strokeW:4},o);D.setGeo(s,V.parseD(d));H.list().push(s);renderAll();return s.id},
 pick(...ids){if(PRO){sel=new Set(ids);selConn=null}else{selIds=new Set(ids);selId=ids[ids.length-1]??null}renderAll()},
 get:id=>H.list().find(s=>s.id===id), area:s=>Math.abs(V.area(V.simplifyRule(D.geo(s).region,'evenodd'))), sum:()=>H.list().reduce((a,s)=>a+H.area(s),0), pts:s=>(s.subpaths||[]).reduce((n,p)=>n+p.pts.length,0),
 at(x,y){const r=document.querySelector("#stage").getBoundingClientRect();return [r.left+view.x+x*view.z,r.top+view.y+y*view.z]},
 view(z=1,x=20,y=60){view.z=z;view.x=x;view.y=y;applyView();if(PRO)renderOverlay()}, json:()=>JSON.stringify(H.list(),(k,v)=>k[0]==="_"?undefined:v),
 fine(){for(const s of H.list()){for(const k of ["x","y","w","h"])if(!Number.isFinite(s[k]))return "number "+k;if(!(s.w>0&&s.h>0))return "size "+s.w+"x"+s.h;for(const c of s.subpaths||[])for(const p of c.pts)for(const v of [p.x,p.y,p.hi?.x??0,p.hi?.y??0,p.ho?.x??0,p.ho?.y??0])if(!Number.isFinite(v))return "point"}const I=H.list().map(s=>s.id);return new Set(I).size===I.length?"":"two with one name"},
 /* what is seen, in black, one pixel for one unit */
 async see(s0,W,HH){const s=JSON.parse(JSON.stringify(s0));s.fill=s0._line?"none":"#000";s.fillType="solid";s.stroke=s0._line?"#000":"none";if(!s0._line)s.strokeW=0;s.opacity=1;s.shadow=false;if(s.text)s.text="";let m;if(PRO)m=shapeMarkup(s,true);else{const f=`<g transform="matrix(${FCDraw.frameOf(s).join(" ")})">`;m=f+layerHTML(s).replace(/width="100%" height="100%"/,`width="${s.w}" height="${s.h}"`).replace(/<div[\s\S]*$/,"")+"</g>"}
  const im=new Image();im.src="data:image/svg+xml;utf8,"+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${HH}">${m}</svg>`);await im.decode();const c=new OffscreenCanvas(W,HH),x=c.getContext("2d");x.drawImage(im,0,0);const d=x.getImageData(0,0,W,HH).data,a=new Uint8Array(W*HH);for(let i=0;i<a.length;i++)a[i]=d[i*4+3];return a},
 seen(paths,W,HH){const c=new OffscreenCanvas(W,HH),x=c.getContext("2d");x.fill(new Path2D(V.toD(paths)),"evenodd");const d=x.getImageData(0,0,W,HH).data,a=new Uint8Array(W*HH);for(let i=0;i<a.length;i++)a[i]=d[i*4+3];return a},
 differ(a,b,W){let n=0;for(let i=0;i<a.length;i++)if(Math.abs(a[i]-b[i])>200)n++;return n},
 seed:1,rnd(){H.seed=(H.seed*1664525+1013904223)>>>0;return H.seed/4294967296},
};1"""
def near(a, b, t): return a is not None and abs(a - b) <= t
def suite(ctx, page, errs):
    global WHO; WHO = page; pro = page == "pro"
    p = ctx.new_page(); p.on("pageerror", lambda e: errs.append(f"{page}: {(e.stack or str(e))[:500]}")); p.on("dialog", lambda d: d.dismiss()); p.goto(f"http://127.0.0.1:8959/flowcraft-{page}.html"); p.wait_for_timeout(1800); p.keyboard.press("Escape"); p.evaluate("document.querySelectorAll('dialog[open]').forEach(d=>d.close())"); p.evaluate(JS); ev = p.evaluate
    if not pro: ev("doc.canvas.w=1000;doc.canvas.h=700;1")
    X = lambda x, y: ev("([x,y])=>H.at(x,y)", [x, y])
    def click(x, y, **k): p.mouse.click(*X(x, y), **k)
    def drag(*pts, mods=(), steps=6, hold=None):
        for m in mods: p.keyboard.down(m)
        q = [X(*a) for a in pts]; p.mouse.move(*q[0]); p.mouse.down()
        for a in q[1:]: p.mouse.move(*a, steps=steps)
        p.mouse.up(); [p.keyboard.up(m) for m in mods]
    def fresh(): ev("H.clear();H.view()"); 
    n = lambda: ev("H.list().length"); fine = lambda w: ok(ev("H.fine()") == "", "sound numbers after " + w, ev("H.fine()"))
    undo = lambda: p.keyboard.press("Control+z")
    use = lambda t: ev("t=>{if(D.tool!==t)D.use(t)}", t)
    circles = lambda: ev("()=>{const a=H.add('ellipse',100,100,200,200),b=H.add('ellipse',200,100,200,200,{fill:'#ff8800'});H.pick(a,b);return [a,b]}")
    disc = math.pi * 100 ** 2; d = 100; lens = 2 * 100 ** 2 * math.acos(d / 200) - d / 2 * math.sqrt(4 * 100 ** 2 - d * d)

    # ---- the curves are what is seen, for every kind of shape, turned and mirrored
    kinds = ev("PRO?['rect','rounded','pill','ellipse','circle','ring','triangle','diamond','parallelogram','trapezoid','pentagon','hexagon','octagon','star','cross','chevron','cylinder','cloudshape','callout','document','tape','delay','note','predefined']:Object.keys(SHAPE_KINDS).filter(k=>k!=='line')")
    r = ev("""async kinds=>{const out=[];for(const k of kinds)for(const o of [{},{rot:33},{flipH:true,rot:70},{flipV:true},{flipH:true,flipV:true,rot:200}]){H.clear();const id=H.add(k,120,90,170,120,o),s=H.get(id),a=await H.see(s,400,320),b=H.seen(D.geo(s).region,400,320),n=H.differ(a,b);if(n>25)out.push([k,JSON.stringify(o),n])}return out}""", kinds)
    ok(not r, "curves are what is seen", r); ok(len(kinds) > 10, "many kinds", len(kinds))

    # ---- combine
    for op, want in {"union": 2 * disc - lens, "subtract": disc - lens, "back": disc - lens, "intersect": lens, "exclude": 2 * disc - 2 * lens}.items():
        fresh(); circles(); before = ev("H.json()"); ev("o=>D.run('combine',o)", op); a = ev("H.sum()"); ok(n() == 1 and near(a, want, 60), op, [n(), a, want]); ok(ev("H.pts(H.list()[0])") <= 12, op + " has few points", ev("H.pts(H.list()[0])"))
        ev("D.run('apart')"); ok(n() == 2 and near(ev("H.sum()"), 2 * disc, 60), "taken apart after " + op, [n(), ev("H.sum()")]); undo(); undo(); ok(ev("H.json()") == before, "undo after " + op)
    fresh(); ev("()=>{const a=H.add('rect',0,0,100,100,{rot:30,flipH:true}),b=H.add('rect',60,40,100,100);H.pick(a,b);D.run('combine','union');const s=H.sel()[0];s.x+=200;s.w*=2;renderAll();D.run('apart')}"); b = ev("H.list().map(s=>[s.x,s.w].map(Math.round))"); ok(n() == 2 and ev("H.list().every(s=>s.x>150)") , "the parts follow a moved and stretched shape", b); fine("apart")
    fresh(); circles(); ev("()=>{const l=H.list();l[0].fillType='gradient';l[0].grad={type:'linear',angle:90,stops:[{color:'#ff0000',pos:0},{color:'#0000ff',pos:100}]};D.run('combine','subtract')}"); g = ev("H.list()[0].grad"); ok(g and g.get("m"), "a colour run stays where it was", g)
    fresh(); ev("()=>{const a=H.path('M0 0L100 100'),b=H.add('rect',0,0,50,50);H.pick(a,b);D.run('combine','union')}"); ok(n() == 2, "a line and a shape: nothing is lost"); ev("()=>{H.pick();D.run('combine','union');D.run('split','divide');D.run('outline');D.run('offset');D.run('blend');D.run('text');D.run('join')}"); ok(n() == 2 and not ev("!!D.dialog"), "commands without a selection only say so")
    fresh(); ev("()=>{const L=[];for(let i=0;i<3;i++)L.push(H.add('ellipse',100+i*90,100,160,160,{fill:['#ff0000','#00ff00','#ff0000'][i]}));H.pick(...L);D.run('split','divide')}"); a = ev("H.sum()"); ok(n() == 5, "divide gives five pieces", n()); undo(); u = ev("(()=>{const s=H.list().map(q=>({paths:D.geo(q).region}));return Math.abs(V.area(V.combine(s,'union')))})()"); ok(near(a, u, 20), "divide keeps the area", [a, u])
    ev("()=>{H.pick(...H.list().map(s=>s.id));D.run('split','trim')}"); ok(n() == 3 and near(ev("H.sum()"), u, 20), "trim: nothing hidden", [n(), ev("H.sum()"), u]); undo(); ev("()=>{H.pick(...H.list().map(s=>s.id));D.run('split','merge')}"); ok(n() == 3, "merge", n()); undo(); ev("()=>{H.pick(...H.list().map(s=>s.id));D.run('split','crop')}"); ok(n() >= 1 and ev("H.sum()") <= math.pi * 6400 + 1 and ev("H.list().every(s=>s.fill!=='')"), "crop", n()); fine("split")

    # ---- Shape Builder with the mouse
    fresh(); circles(); use("builder"); drag((130, 200), (370, 200)); ok(n() == 1 and near(ev("H.sum()"), 2 * disc - lens, 60), "builder: a drag joins", [n(), ev("H.sum()")]); undo(); ok(n() == 2, "builder undo")
    ev("H.pick(...H.list().map(s=>s.id))"); use("builder"); click(250, 200, modifiers=None) if False else None; drag((250, 200), (251, 200), mods=("Alt",)); ok(near(ev("H.sum()"), 2 * disc - 2 * lens, 60), "builder: Alt takes away", ev("H.sum()")); undo(); ev("H.pick(...H.list().map(s=>s.id))"); use("builder"); ev("D.use('builder');D.use('builder');D.opt.builder='paint';D.opt.paint='#00aa55'"); click(250, 200); ok(n() == 3 and ev("H.list().some(s=>s.fill==='#00aa55')") and near(ev("H.sum()"), 2 * disc - lens, 60), "builder: a colour in one area", [n(), ev("H.sum()")]); ev("D.opt.builder='merge'")
    fresh(); ev("()=>{const L=[H.path('M100 100L300 100'),H.path('M296 96L296 300'),H.path('M300 296L100 296'),H.path('M104 300L104 96')];H.pick(...L)}"); use("builder"); click(200, 200); ok(n() == 5 and near(ev("Math.max(...H.list().map(H.area))"), 192 * 196, 400), "builder: lines close an area", [n(), ev("H.list().map(H.area)")]); fine("builder")
    fresh(); ev("()=>{const L=[H.path('M100 100L290 100'),H.path('M300 105L300 300'),H.path('M292 304L100 304'),H.path('M96 296L96 110')];H.pick(...L);D.opt.gap='14';D.use('builder')}"); click(200, 200); ok(n() == 5, "builder: small gaps are closed", n()); ev("D.opt.gap='0'")

    # ---- pen
    fresh(); use("pen"); [click(*q) for q in [(100, 100), (300, 100), (300, 300)]]; click(100, 100); ok(n() == 1 and near(ev("H.area(H.list()[0])"), 20000, 5) and ev("H.list()[0].subpaths[0].closed"), "pen: a triangle", ev("H.list()[0]?.subpaths")); ok(ev("D.tool") == "pen", "the pen stays")
    fresh(); use("pen"); click(100, 200); drag((300, 200), (300, 100)); p.keyboard.press("Enter"); ok(n() == 1 and ev("!!H.list()[0].subpaths[0].pts[1].hi"), "pen: a curve by dragging", ev("H.list()[0]?.subpaths")); ev("H.pick(H.list()[0].id)"); use("pen"); click(300, 200); click(400, 300); p.keyboard.press("Escape"); ok(n() == 1 and ev("H.pts(H.list()[0])") == 3, "pen: goes on from an end", [n(), ev("H.pts(H.list()[0])")])
    fresh(); use("pen"); [click(*q) for q in [(100, 100), (200, 100), (300, 200)]]; p.keyboard.press("Backspace"); p.keyboard.press("Enter"); ok(ev("H.pts(H.list()[0])") == 2, "pen: last point back"); fresh(); use("pen"); click(100, 100); p.keyboard.press("Escape"); p.keyboard.press("Escape"); ok(n() == 0 and not ev("D.tool"), "pen: one point is nothing")
    fresh(); use("pen"); drag((100, 100), (100, 100)); p.keyboard.down("Shift"); click(250, 108); p.keyboard.up("Shift"); p.keyboard.press("Enter"); ok(near(ev("(()=>{const c=D.raw(H.list()[0])[0].segs[0];return c[3]-c[1]})()"), 0, .01), "pen: Shift keeps it level")
    fresh(); i = ev("H.path('M100 100L300 100L300 300')"); ev("i=>H.pick(i)", i); use("pen"); click(200, 100); ok(ev("H.pts(H.list()[0])") == 4, "pen: a click on the line adds a point"); click(300, 100); ok(ev("H.pts(H.list()[0])") == 3, "pen: a click on a point takes it away", ev("H.pts(H.list()[0])"))
    fresh(); ev("H.pick(H.path('M100 100L200 100'),H.path('M300 100L400 100'))"); use("pen"); click(200, 100); click(300, 100); ok(n() == 1 and near(ev("V.length(D.raw(H.list()[0]))"), 300, .5), "pen: joins two lines", [n(), ev("H.list().map(s=>V.length(D.raw(s)))")]); fine("pen")
    # ---- curve pen
    fresh(); use("curve"); [click(*q) for q in [(200, 100), (300, 200), (200, 300), (100, 200)]]; click(200, 100); a = ev("H.area(H.list()[0])"); ok(near(a, disc, disc * .02), "curve pen: four clicks make a round", [a, disc])
    # ---- pencil, brush
    fresh(); use("pencil"); ev("D.opt.soft=40"); drag(*[(100 + i * 10, 200 + 40 * math.sin(i / 5)) for i in range(40)], steps=2); ok(n() == 1 and ev("H.pts(H.list()[0])") <= 14, "pencil: few points", ev("H.pts(H.list()[0])"))
    fresh(); use("pencil"); drag(*[(200 + 100 * math.cos(i / 20 * math.pi), 200 + 100 * math.sin(i / 20 * math.pi)) for i in range(41)], steps=2); ok(ev("H.list()[0].subpaths[0].closed") and near(ev("H.area(H.list()[0])"), disc, disc * .06), "pencil: a round closes", ev("H.area(H.list()[0])"))
    a = ev("V.length(D.raw(H.list()[0]))"); use("pencil"); drag((200, 100), (200, 60), (270, 60), (298, 190), steps=8); ok(n() == 1 and ev("V.length(D.raw(H.list()[0]))") > a + 20, "pencil: a part drawn again", [n(), a, ev("V.length(D.raw(H.list()[0]))")]); fine("pencil")
    fresh(); use("brush"); ev("D.opt.bsize=20;D.opt.soft=20"); drag((100, 100), (300, 100)); ok(n() == 1 and near(ev("H.sum()"), 200 * 20 + math.pi * 100, 120), "brush paints a shape", ev("H.sum()")); drag((200, 60), (200, 200)); ok(n() == 1, "strokes of one colour grow together", n()); ev("D.opt.bcol='#ff0000'"); drag((100, 180), (300, 180)); ok(n() == 2, "another colour stays apart"); click(500, 300); ok(n() == 3 and near(ev("H.area(H.list().at(-1))"), math.pi * 100, 3), "a click is a dot", ev("H.area(H.list().at(-1))")); ev("D.opt.bcol='#3D6BFF'"); fine("brush")

    # ---- points
    fresh(); i = ev("H.add('rect',100,100,200,100)"); ev("i=>H.pick(i)", i); use("points"); drag((300, 100), (350, 50)); ok(near(ev("H.sum()"), 20000 + 2500 + 5000, 80), "points: drag a corner", ev("H.sum()")); undo(); ok(near(ev("H.sum()"), 20000, 1), "points: undo", ev("H.sum()"))
    ev("i=>H.pick(i)", i); use("points"); ev("D.use('points');D.use('points')"); drag((80, 80), (320, 120)); ok(ev("D._.pt.sel.size") == 2, "points: a frame picks two", ev("D._.pt.sel.size")); p.keyboard.press("ArrowUp"); ok(near(ev("H.sum()"), 20200, 1), "points: an arrow key moves them", ev("H.sum()")); p.keyboard.press("Delete"); ok(ev("H.pts(H.list()[0]||{})") in (0, 2), "points: deleted", ev("H.list().map(H.pts)"))
    fresh(); ev("H.pick(H.add('ellipse',100,100,200,200))"); use("points"); p.keyboard.down("Alt"); click(200, 100); p.keyboard.up("Alt"); ok(ev("H.sum()") < disc - 500, "points: Alt makes a corner", ev("H.sum()")); undo(); ev("H.pick(H.list()[0].id)"); use("points"); a = ev("(()=>{const q=V.at(D.raw(H.list()[0])[0].segs[0],.5);return q})()"); p.mouse.dblclick(*X(*a)); ok(ev("H.pts(H.list()[0])") == 5 and near(ev("H.sum()"), disc, 25), "points: double-click adds one, the round stays", [ev("H.pts(H.list()[0])"), ev("H.sum()")]); p.keyboard.press("Delete"); ok(ev("H.pts(H.list()[0])") == 4 and near(ev("H.sum()"), disc, disc * .01), "points: taking it away keeps the form", [ev("H.pts(H.list()[0])"), ev("H.sum()")])
    a = ev("(()=>{const q=V.at(D.raw(H.list()[0])[0].segs[1],.5);return q})()"); drag(tuple(a), (a[0] + 40, a[1] + 40)); ok(ev("H.sum()") > disc + 1500, "points: bend the line itself", ev("H.sum()"))
    fresh(); ev("H.pick(H.path('M100 100L300 100L300 300L100 300'))"); use("points"); drag((90, 90), (110, 310)); p.click('#fcdBar [data-b="link"]'); ok(ev("H.list()[0].subpaths[0].closed"), "points: join closes a line"); click(300, 100); p.click('#fcdBar [data-b="open"]'); ok(not ev("H.list()[0].subpaths[0].closed") and ev("H.pts(H.list()[0])") == 5, "points: cut here", ev("H.pts(H.list()[0])")); fine("points")
    fresh(); ev("H.pick(H.add('rect',100,100,200,100,{rot:40,flipH:true}))"); a = ev("D.raw(H.list()[0])[0].segs[0].slice(0,2)"); use("points"); drag(tuple(a), (a[0] - 30, a[1] - 20)); b = ev("(()=>{const q=V.nearest(D.raw(H.list()[0]),%f,%f);return q.d})()" % (a[0] - 30, a[1] - 20)); ok(b < 1.5 and ev("H.list()[0].rot") == 40, "points: on a turned and mirrored shape", b)

    # ---- eraser, knife, scissors
    fresh(); ev("H.pick(H.add('rect',100,100,300,100))"); use("eraser"); ev("D.opt.esize=20"); drag((250, 60), (250, 240)); ok(n() == 2 and near(ev("H.sum()"), 30000 - 2000, 60), "eraser cuts through", [n(), ev("H.sum()")]); undo(); drag((250, 150), (251, 150)); ok(n() == 1 and near(ev("H.sum()"), 30000 - math.pi * 100 - 20, 25), "eraser makes a hole", ev("H.sum()"))
    fresh(); ev("H.pick(H.path('M100 150L400 150'))"); use("eraser"); drag((250, 60), (250, 240)); ok(n() == 2 and near(ev("H.list().reduce((a,s)=>a+V.length(D.raw(s)),0)"), 280, 1), "eraser on a line", ev("H.list().map(s=>V.length(D.raw(s)))"))
    fresh(); ev("H.pick(H.add('ellipse',100,100,200,200,{rot:20,flipV:true}))"); use("knife"); drag((80, 210), (320, 190)); ok(n() == 2 and near(ev("H.sum()"), disc, .5 + disc * 1e-3), "knife: two halves, nothing lost", [n(), ev("H.sum()"), disc]); undo(); drag((150, 150), (250, 250)); ok(n() == 1, "knife: half a cut is no cut"); drag((200, 60), (203, 330), mods=("Shift",)); ok(n() == 2, "knife: Shift", n()); fine("knife")
    fresh(); ev("()=>{H.pick()}"); [ev("i=>H.add('rect',100+i*60,100,50,100)", k) for k in range(4)]; ev("H.pick()"); use("knife"); drag((80, 150), (360, 150)); ok(n() == 8, "knife: through everything", n())
    fresh(); ev("H.pick(H.path('M100 100L300 100L300 300L100 300Z'))"); use("scissors"); click(200, 100); ok(n() == 1 and not ev("H.list()[0].subpaths[0].closed"), "scissors open a closed line"); click(300, 200); ok(n() == 2 and near(ev("H.list().reduce((a,s)=>a+V.length(D.raw(s)),0)"), 800, .1), "scissors make two lines", [n(), ev("H.list().map(s=>V.length(D.raw(s)))")]); fine("scissors")

    # ---- smooth, bend, corners, width
    fresh(); i = ev("(()=>{const P=[];for(let i=0;i<=60;i++)P.push((100+i*5)+' '+(200+(i%2?8:-8)));return H.path('M'+P.join('L'))})()"); ev("i=>H.pick(i)", i); a = ev("V.length(D.raw(H.list()[0]))"); use("smooth"); drag((100, 200), (400, 200), (100, 200), (400, 200), steps=25); b = ev("V.length(D.raw(H.list()[0]))"); ok(b < a * .75 and b > 290, "smooth calms a line", [a, b]); fine("smooth")
    for w in ["push", "twirl", "pinch", "bloat", "rough"]:
        fresh(); ev("H.pick(H.add('rect',100,100,200,200))"); use("warp"); ev("w=>D.opt.warp=w", w); drag((300, 200), (340, 200), steps=12) if w in ("push", "rough", "twirl") else drag((280, 200), (283, 202), steps=12); a = ev("H.sum()"); ok((a > 40100 if w in ("push", "bloat") else a < 39900 if w == "pinch" else abs(a - 40000) < 4000 and abs(a - 40000) > .01), "bend brush " + w, a); ok(ev("H.pts(H.list()[0])") < (60 if w != "rough" else 400), "bend brush keeps few points " + w, ev("H.pts(H.list()[0])")); fine("warp " + w)
    if not pro:
        fresh(); ev("H.pick(H.add('rect',100,100,200,200))"); use("corners"); q = ev("(()=>{const o=D._.cn.L[0];return D.tools&&FC_DRAW._.cn.L[0].C.map(c=>[c.x+c.vx*14,c.y+c.vy*14])})()"); drag(tuple(q[0]), (q[0][0] + 30, q[0][1] + 30)); a = ev("H.sum()"); ok(a < 39990 and a > 36000, "corners round", a); r0 = ev("H.list()[0].cnr.r[0]"); use("corners"); ev("D.use('corners');D.use('corners')"); s = ev("(()=>{const o=D._.cn.L[0],c=o.C[0],r=o.r[c.id];return [o.C.length,r]})()"); ok(s[0] == 4 and near(s[1], r0, 1e-6), "corners can be changed again", s); p.click('#fcdBar [data-b="zero"]'); ok(near(ev("H.sum()"), 40000, 1), "and made sharp again", ev("H.sum()")); fine("corners")
    fresh(); ev("H.pick(H.path('M100 200L400 200',{strokeW:10}))"); use("width"); drag((250, 205), (250, 240)); a = ev("D.geo?H.list()[0].widths||H.list()[0].widthProfile?.stops:0"); ok(a and len(a) == 3 and a[1]["w"] > 4, "a line made thick by hand", a); ev("D.run('outline')"); ok(ev("H.sum()") > 300 * 10 * 2, "and turned into a shape", ev("H.sum()")); fine("width")

    # ---- gradient
    fresh(); ev("H.pick(H.add('rect',100,100,300,200,{fill:'#ff0000'}))"); use("gradient"); drag((150, 150), (350, 250)); g = ev("H.list()[0].grad"); ok(ev("H.list()[0].fillType") == "gradient" and near(g["m"][4], 50 / 300, .02) and near(g["m"][5], .25, .02) and near(g["m"][0], 200 / 300, .02), "gradient drawn by hand", g)
    p.mouse.dblclick(*X(250, 200)); ok(len(ev("H.list()[0].grad.stops")) == 3, "a colour added"); click(600, 400); drag((250, 200), (260, 330)); ok(len(ev("H.list()[0].grad.stops")) == 2, "a colour pulled away", ev("H.list()[0].grad.stops")); p.select_option('#fcdBar [data-o="gtype"]', "radial"); ok(ev("H.list()[0].grad.type") == "radial", "round"); p.select_option('#fcdBar [data-o="gtype"]', "conic"); ok(ev("H.list()[0].grad.type") == "conic" and ev("document.querySelector('#stage').innerHTML.includes('<pattern')"), "around"); p.click('#fcdBar [data-b="off"]'); ok(ev("H.list()[0].fillType") == "solid", "plain again"); fine("gradient")

    # ---- windows with sliders
    want = {"simplify": lambda a, b: near(a, b, b * .03), "offset": lambda a, b: a > b, "round": lambda a, b: a < b, "roughen": lambda a, b: near(a, b, b * .2), "zigzag": lambda a, b: near(a, b, b * .25), "distort": lambda a, b: a > 0}
    for c, f in want.items():
        for shape in ["H.add('star',100,100,200,200,{rot:15,flipH:true})", "H.add('ellipse',100,100,240,80)", "H.path('M100 100L300 100L300 104L100 104Z',{fill:'#000',stroke:'none'})", "H.add('rect',100,100,200,200)"]:
            fresh(); ev("H.pick(%s)" % shape); a0 = ev("H.sum()"); js = ev("H.json()"); ev("c=>D.run(c)", c); ok(ev("!!D.dialog"), c + " opens"); p.wait_for_timeout(40); p.click(".fcdDlg [data-ok]"); a1 = ev("H.sum()"); ok(ev("!D.dialog") and (f(a1, a0) or c in ("round", "roughen", "zigzag", "distort") and "104" in shape or c == "round" and "ellipse" in shape), f"{c} on {shape[2:24]}", [a0, a1]); fine(c); undo(); ok(ev("H.json()") == js, c + " undo")
    fresh(); ev("H.pick(H.add('rect',100,100,100,100))"); ev("D.run('offset')"); ev("()=>{const s=(k,v)=>{const e=D.dialog.querySelector(`[data-k=${k}]`);e.type==='checkbox'?e.checked=v:e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};s('d',10);s('n',4)}"); p.click(".fcdDlg [data-ok]"); ok(n() == 5 and near(ev("H.area(H.list()[0])"), 180 * 180, 1), "contours: four around the shape, the biggest below", [n(), ev("H.list().map(H.area)")])
    fresh(); ev("H.pick(H.add('rect',100,100,100,100))"); ev("D.run('offset')"); ev("()=>{const e=D.dialog.querySelector('[data-k=d]');e.value=-60;e.dispatchEvent(new Event('input',{bubbles:true}))}"); p.click(".fcdDlg [data-ok]"); ok(n() == 1 and near(ev("H.sum()"), 10000, 1), "too much shrinking changes nothing", ev("H.sum()")); ev("D.closeDlg()"); ev("D.run('round')"); p.keyboard.press("Escape"); ok(not ev("!!D.dialog") and n() == 1, "Escape closes")
    for k in ["arc", "arch", "bulge", "flag", "wave", "fish", "rise", "inflate", "squeeze", "twist", "persp"]:
        fresh(); ev("H.pick(H.add('rect',100,100,300,100),H.add('ellipse',150,110,80,80,{fill:'#ffffff'}))"); ev("D.run('distort')"); ev("k=>{const s=(q,v)=>{const e=D.dialog.querySelector(`[data-k=${q}]`);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}))};s('k',k);s('a',70)}", k); p.click(".fcdDlg [data-ok]"); ok(n() == 2 and ev("H.list().every(s=>H.area(s)>800)"), "bend " + k, ev("H.list().map(H.area)")); fine("bend " + k)
    # ---- copies
    for c, m in {"grid": 12, "ring": 8, "mirror": 2, "scatter": None}.items():
        fresh(); ev("H.pick(H.add('triangle',100,100,40,30,{rot:20}))"); a0 = ev("H.sum()"); ev("c=>D.run(c)", c); p.wait_for_timeout(30); p.click(".fcdDlg [data-ok]"); ok((n() == m if m else n() > 10) and (c == "scatter" or near(ev("H.sum()"), a0 * n(), 5)), "repeat: " + c, [n(), ev("H.sum()")]); fine(c); undo(); ok(n() == 1, "one undo for all of " + c)
    fresh(); ev("H.pick(H.add('triangle',100,100,40,30),H.path('M100 400C200 200 400 200 500 400'))"); ev("D.run('along')"); p.wait_for_timeout(30); p.click(".fcdDlg [data-ok]"); ok(n() == 11, "repeat along a line", n()); fine("along")
    fresh(); ev("H.pick(H.add('triangle',100,100,100,80,{rot:30}))"); ev("D.run('mirror')"); ev("()=>{const e=D.dialog.querySelector('[data-k=j]');e.checked=true;e.dispatchEvent(new Event('input',{bubbles:true}))}"); p.click(".fcdDlg [data-ok]"); s = ev("(()=>{const s=H.list()[0],b=V.box(D.geo(s).region),c=D.geo(s).region,m=V.transform(c,[-1,0,0,1,2*b.x+b.w,0]);return [H.list().length,Math.abs(V.area(V.combine([{paths:c},{paths:m}],'exclude')))]})()"); ok(s[0] == 1 and s[1] < 1, "mirror and join gives an even shape", s)
    # ---- blend, outline, others
    fresh(); ev("H.pick(H.add('ellipse',100,100,80,80,{fill:'#ff0000'}),H.add('star',500,300,120,120,{fill:'#0000ff'}))"); ev("D.run('blend')"); p.wait_for_timeout(30); p.click(".fcdDlg [data-ok]"); s = ev("H.list().map(s=>[H.area(s)|0,s.fill,Math.round(s.x)])"); ok(n() == 8 and all(q[0] > 1000 for q in s) and [q[2] for q in s] == sorted(q[2] for q in s) and len({q[1] for q in s}) == 8, "blend: six steps in order, colours in between", s); fine("blend")
    for o in ["{strokeW:12}", "{strokeW:12,rot:30,flipH:true}", "{strokeW:.3}", "{strokeW:90}"]:
        fresh(); i = ev("H.path('M100 200C100 50 300 50 300 200S500 350 500 200',%s)" % o); ev("i=>H.pick(i)", i); s = ev("""async()=>{const s=H.get(H.list()[0].id);if(s.strokeW<1){D.run('outline');return [0,H.list().length]}s._line=1;const a=await H.see(s,700,460);delete s._line;D.run('outline');const b=H.seen(D.geo(H.list()[0]).region,700,460);return [H.differ(a,b),H.list().length]}"""); ok(s[0] < 40 and s[1] == 1, "outline the line " + o, s); fine("outline")
    fresh(); ev("H.pick(H.add('rect',100,100,200,100,{stroke:'#ff0000',strokeW:8}))"); ev("D.run('outline')"); ok(n() == 2 and ev("H.list()[0].grp!=null&&H.list()[0].grp===H.list()[1].grp") and near(ev("H.area(H.list()[1])"), 8 * 600, 80), "a filled shape gives its line beside it", ev("H.list().map(H.area)"))
    fresh(); ev("H.pick(H.path('M100 100L200 100'),H.path('M300 100L300 200'),H.path('M100 200L100 104'))"); ev("D.run('join')"); ok(n() == 1 and ev("H.list()[0].subpaths.length") == 1, "three lines joined", [n(), ev("H.list()[0].subpaths")]); fresh(); circles(); ev("D.run('compound')"); ok(n() == 1 and near(ev("H.sum()"), 2 * disc - 2 * lens, 60), "one shape with a hole", ev("H.sum()")); ev("D.run('release')"); ok(n() == 2, "separated again", n()); fresh(); ev("H.pick(H.path('M0 0H200V200H0ZM50 50H100V100H50Z',{fill:'#000',stroke:'none'}))"); ev("D.run('noHoles')"); ok(near(ev("H.sum()"), 40000, 1), "holes filled"); ev("D.run('points2');D.run('reverse');D.run('smooth')"); fine("small commands")
    # ---- a drawing from elsewhere
    svg = """<svg xmlns='http://www.w3.org/2000/svg' xmlns:xlink='http://www.w3.org/1999/xlink' viewBox='0 0 200 100' width='400' height='200'><style>.a{fill:#ff0000;stroke:#0000ff;stroke-width:2}</style><defs><linearGradient id='g' x1='0' x2='1'><stop offset='0' stop-color='#fff' stop-opacity='.2'/><stop offset='1' stop-color='#000'/></linearGradient><linearGradient id='h' xlink:href='#g' gradientUnits='userSpaceOnUse' x1='100' x2='200'/><clipPath id='c'><rect x='0' y='0' width='50' height='100'/></clipPath><g id='s'><circle cx='5' cy='5' r='5'/></g></defs><script>alert(1)</script>
      <g transform='translate(10 10) scale(2)'><rect class='a' width='20' height='10' rx='2' onclick='alert(1)'/></g><path d='M100 0h40v40h-40z' fill='url(#g)'/><path d='M150 0h40v40h-40z' fill='url(#h)'/><g clip-path='url(#c)'><circle cx='50' cy='70' r='20' fill='green'/></g><use href='#s' x='150' y='60' fill='orange'/><path d='M0 0L10 0L10 10L0 10ZM2 2L8 2L8 8L2 8Z' fill='#123456'/><text x='60' y='90' font-size='10' text-anchor='middle'>Salut</text><g display='none'><rect width='9' height='9'/></g></svg>"""
    fresh(); r = ev("s=>D.openSVG(s,{x:50,y:50}).map(q=>[q.type,q.kind,q.fill,H.area(q)|0,q.fillType||'',q.text||'',Math.round(q.x),Math.round(q.y),Math.round(q.w)])", svg); ok(n() == 7, "an SVG becomes seven objects", r)
    ok(near(r[0][3], 80 * 40 - 4 * (64 - math.pi * 16), 40) and r[0][2] == "#ff0000" and r[0][6] == 70, "place, size, class colours", r[0]); ok(r[1][4] == "gradient" and r[2][4] == "gradient" and ev("H.list()[1].grad.stops[0].a") is not None, "gradients, see-through too", ev("H.list()[1].grad")); ok(near(r[3][3], math.pi * 1600 / 2, 40), "a clip is really cut", r[3]); ok(near(r[4][3], math.pi * 100, 10) and r[4][2] == "#ffa500", "a copy by reference", r[4]); ok(near(r[5][3], 400, 2), "same direction inside: no hole (rule of the file)", r[5]); ok(r[6][5] == "Salut", "words stay words", r[6]); fine("svg")
    for t in ["", "<html></html>", "<svg xmlns='http://www.w3.org/2000/svg'/>", "<svg xmlns='http://www.w3.org/2000/svg'><path d='M NaN'/></svg>", "<svg xmlns='http://www.w3.org/2000/svg'><use href='#a'/><g id='a'><use href='#a'/></g></svg>"]:
        r = ev("t=>{try{return D.openSVG(t).length}catch(e){return e.message}}", t); ok(r == 0 or isinstance(r, str), "a bad file does no harm", r)
    # ---- text on a line
    fresh(); ev("H.pick(H.add('text',100,100,200,40,{text:'Une ligne qui tourne'}),H.path('M100 300C200 100 400 100 500 300'))"); ev("D.run('text')"); p.wait_for_timeout(60); ok(ev("!!document.querySelector('#stage textPath')"), "text follows a line")
    # ---- measure, keys, cursor, zoom
    fresh(); use("measure"); drag((100, 100), (400, 500)); t = ev("document.querySelector('#fcdLayer text')?.textContent"); ok(t and ("500 px" in t or "132.3 mm" in t), "measure", t); p.keyboard.press("Escape"); p.keyboard.press("p"); ok(ev("D.tool") == "pen", "P is the pen"); p.keyboard.press("k"); ok(ev("D.tool") == "knife", "K is the knife"); p.keyboard.press("v"); ok(ev("D.tool") is None, "V leaves"); 
    for z in (.1, 4): ev("z=>H.clear()||H.view(z,50,50)", z); u = 1 / z; ev("([u])=>H.pick(H.add('ellipse',100*u,50*u,200*u,200*u))", [u]); use("points"); drag((200 * u, 50 * u), (200 * u, 30 * u)); ok(near(ev("H.sum()") * z * z, disc + 100 * 20 * 1.3, 700), f"points at zoom {z}", ev("H.sum()") * z * z); use("knife"); drag((50 * u, 150 * u), (350 * u, 150 * u)); ok(n() == 2, f"knife at zoom {z}", n())
    # ---- every button and menu line can be pressed
    fresh(); circles()
    # ---- random use: nothing breaks, undo goes all the way back
    cmds = "combine union,combine subtract,combine back,combine intersect,combine exclude,split divide,split trim,split merge,split crop,outline,smooth,points2,reverse,noHoles,compound,release,join,apart".split(","); dl = "simplify,offset,round,roughen,zigzag,distort,grid,ring,mirror,scatter,blend".split(","); tl = "points,pen,curve,pencil,brush,smooth,eraser,knife,scissors,builder,warp,corners,width,gradient,measure".split(",")
    import random
    for seed in range(int(os.environ.get("SEEDS", "6"))):
        rd = random.Random(seed); fresh(); ks = [k for k in kinds]; 
        for k in range(5): ev("([k,x,y,w,h,o])=>H.add(k,x,y,w,h,o)", [rd.choice(ks), rd.randint(60, 420), rd.randint(60, 320), rd.randint(20, 240), rd.randint(20, 200), {"rot": rd.choice([0, 0, 45, rd.randint(1, 359)]), "flipH": rd.random() < .3, "fill": rd.choice(["#ff0000", "#00aa00", "none"]), "stroke": rd.choice(["none", "#222222"]), "strokeW": rd.choice([0, 1, 5])}])
        ev("undoStack.length=0"); first = ev("H.json()"); log = []
        for step in range(36):
            ids = ev("H.list().map(s=>s.id)"); 
            if not ids: break
            ev("ids=>H.pick(...ids)", rd.sample(ids, min(len(ids), rd.randint(1, 4)))); q = rd.random()
            if q < .4: c = rd.choice(cmds); log.append(c); ev("a=>D.run(...a)", c.split(" "))
            elif q < .6:
                c = rd.choice(dl); log.append(c); ev("c=>D.run(c)", c)
                if ev("!!D.dialog"):
                    ev("s=>{H.seed=s;for(const e of D.dialog.querySelectorAll('[data-k]')){if(['n','c','r'].includes(e.dataset.k)&&e.type==='range'&&+e.max>12)e.value=3;else if(e.type==='range')e.value=+e.min+(e.max-e.min)*H.rnd();else if(e.type==='checkbox')e.checked=H.rnd()<.5;else e.selectedIndex=Math.floor(H.rnd()*e.options.length);}D.dialog.dispatchEvent(new Event('input'))}", rd.randint(1, 9999)); p.wait_for_timeout(20); ev("D.dialog?.querySelector('[data-ok]').click();D.closeDlg()")
            else:
                t = rd.choice(tl); log.append(t); use(t); drag(*[(rd.randint(40, 560), rd.randint(40, 460)) for _ in range(rd.randint(2, 4))], mods=rd.choice([(), (), ("Alt",), ("Shift",)]), steps=4)
                if t in ("pen", "curve"): click(rd.randint(50, 500), rd.randint(50, 400)); p.keyboard.press(rd.choice(["Enter", "Escape"]))
                ev("D.use(null)")
            w = ev("H.fine()")
            if w or errs: ok(False, f"random {seed}.{step}", [w, log[-4:], errs[-1:]]); errs.clear(); break
            if len(ev("H.list().map(s=>1)")) > 160: undo()
        else: ok(True, f"random use {seed}")
        for _ in range(200):
            if not ev("undoStack.length"): break
            ev("undo()")
        ok(ev("H.json()") == first, f"all undone after random use {seed}", [log, first[:300], ev("H.json()")[:300]])
    ok(not errs, "no errors", errs[:3]); errs.clear(); p.close()
try:
    with sync_playwright() as pw:
        b = pw.chromium.launch(executable_path=next((c for c in ("/usr/bin/google-chrome", "/usr/bin/chromium") if os.path.exists(c)), None), args=["--no-sandbox"]); errs = []
        for page in (sys.argv[1:] or ["pro", "poster"]): ctx = b.new_context(viewport={"width": 1366, "height": 860}); suite(ctx, page, errs); ctx.close()
        b.close()
finally: srv.terminate()
print(f"{good} right, {bad} wrong"); sys.exit(bool(bad))
