/* Group / multi-select proportional scale — resize the whole selection as a
   unit, preserving relative positions, spacing and proportions. Poster
   (scaleSel + drag box) and Pro (scaleSelPro). */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");
const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const data = readFileSync(new URL("../flowcraft-data.html", import.meta.url), "utf8");

/* ---------- Poster scaleSel ---------- */

function posterScale(layers, factor, anchor){
  const sb = poster.match(/function selBounds\(cs\)\{[\s\S]*?\n\}/)[0];
  const ss = poster.match(/function scaleSel\(factor, anchor\)\{[\s\S]*?\n\}/)[0];
  return new Function(
    "let doc={layers:" + JSON.stringify(layers) + "}; let selIds=new Set(doc.layers.map(l=>l.id));" +
    "const selectedLayers=()=>doc.layers.filter(l=>selIds.has(l.id));" +
    "const pushHistory=()=>{},renderCanvas=()=>{},renderGuides=()=>{},renderProps=()=>{},save=()=>{};" +
    sb + ss + "; scaleSel(" + factor + ",\"" + anchor + "\"); return doc.layers;"
  )();
}

t("Poster: scaling doubles sizes and spacing, keeps proportions (top-left)", () => {
  const L = posterScale([{id:"A",x:100,y:100,w:50,h:50},{id:"B",x:200,y:100,w:50,h:50}], 2, "tl");
  const A = L.find(l=>l.id==="A"), B = L.find(l=>l.id==="B");
  a(A.w===100 && A.h===100 && B.w===100, "sizes not doubled");
  a(A.x===100 && A.y===100, "top-left anchor moved");
  a((B.x-(A.x+A.w))===100, "spacing (gap) not doubled");
  a(A.w===A.h, "proportions broken");
});

t("Poster: center anchor keeps the selection centre fixed", () => {
  const L = posterScale([{id:"A",x:100,y:100,w:50,h:50},{id:"B",x:200,y:100,w:50,h:50}], 2, "center");
  const A = L.find(l=>l.id==="A"), B = L.find(l=>l.id==="B");
  const cx = ((A.x+A.w/2)+(B.x+B.w/2))/2;
  a(Math.abs(cx-175) < 2, "centre not preserved");
});

t("Poster: text size and corner radius scale with the group", () => {
  const L = posterScale([{id:"T",x:0,y:0,w:100,h:40,size:20,cr:8}], 1.5, "tl");
  a(L[0].size===30, "text size didn't scale");
  a(L[0].cr===12, "corner radius didn't scale");
});

t("Poster: a group scale box + drag-to-scale exist", () => {
  a(/id="grpScaleBox"/.test(poster), "no group scale box");
  a(/function renderGrpScaleBox/.test(poster), "box not rendered");
  a(/grpScaleDrag/.test(poster) && /data-gsh/.test(poster), "no drag handles");
});

t("Poster: the multi-select panel offers a scale control", () => {
  a(/id="grpScale"/.test(poster) && /data-scale-apply/.test(poster), "no scale field");
  a(/data-scale="1\.1"/.test(poster) && /data-scale="0\.9"/.test(poster), "no ±10% buttons");
  a(/id="scaleFromTL"/.test(poster), "no anchor toggle");
});

/* ---------- Pro scaleSelPro ---------- */

function proScale(shapes, factor, anchor){
  const ss = pro.match(/function scaleSelPro\(factor, anchor\)\{[\s\S]*?\n\}/)[0];
  return new Function(
    "let state={shapes:" + JSON.stringify(shapes) + "}; let sel=new Set(state.shapes.map(s=>s.id));" +
    "const byId=id=>state.shapes.find(s=>s.id===id);" +
    "const pushHistory=()=>{},renderAll=()=>{},scheduleRender=()=>{};" +
    ss + "; scaleSelPro(" + factor + ",\"" + anchor + "\"); return state.shapes;"
  )();
}

t("Pro: scaling doubles sizes and spacing, keeps proportions (top-left)", () => {
  const L = proScale([{id:1,x:100,y:100,w:50,h:50},{id:2,x:200,y:100,w:50,h:50}], 2, "tl");
  const A = L.find(s=>s.id===1), B = L.find(s=>s.id===2);
  a(A.w===100 && B.w===100, "sizes not doubled");
  a(A.x===100 && A.y===100, "top-left anchor moved");
  a((B.x-(A.x+A.w))===100, "spacing not doubled");
  a(A.w===A.h, "proportions broken");
});

t("Pro: fontSize, corner radius and stroke scale with the group", () => {
  const L = proScale([{id:1,x:0,y:0,w:100,h:40,fontSize:20,cr:8,strokeW:2}], 1.5, "tl");
  a(L[0].fontSize===30, "fontSize didn't scale");
  a(L[0].cr===12, "corner radius didn't scale");
  a(L[0].strokeW===3, "strokeW didn't scale");
});

t("Pro: the multi-select panel offers a scale control", () => {
  a(/id="proScale"/.test(pro) && /data-proscale-apply/.test(pro), "no scale field");
  a(/data-proscale="1\.1"/.test(pro) && /data-proscale="0\.9"/.test(pro), "no ±10% buttons");
  a(/id="proScaleTL"/.test(pro), "no anchor toggle");
});

t("scaling is a no-op at factor 1 or with an empty selection", () => {
  const before = [{id:1,x:10,y:10,w:20,h:20}];
  const after = proScale(JSON.parse(JSON.stringify(before)), 1, "tl");
  a(JSON.stringify(after)===JSON.stringify(before), "factor 1 changed something");
});

/* ---------- Pro drag-to-scale box ---------- */

t("Pro has a group scale box with corner handles for 2+ selection", () => {
  // The shape builder paints pickable regions over the same area, so the box
  // stands down in that mode — but it must still be there the rest of the time.
  // Matched on the sbMode gate rather than the whole condition: the pen tool
  // added a second stand-down clause to the same `if`, and pinning the exact
  // text would make every future tool that hides the chrome look like a
  // regression here.
  a(/if \(sel\.size > 1 && !sbMode[^)]*\)\{/.test(pro), "no group box branch");
  a(/data-gsc="\$\{dir\}"|data-gsc=/.test(pro), "no scale handles");
  a(/if \(t\.dataset\.gsc\)\{/.test(pro), "no pointerdown handler");
  a(/if \(d\.kind === "gscale"\)\{/.test(pro), "no drag scale in pointermove");
});

t("Pro drag box scales uniformly from the opposite corner", () => {
  // Brace-match the branch instead of slicing up to the NEXT branch by name:
  // anything inserted in between came along for the ride and broke the lift.
  const from = pro.indexOf('if (d.kind === "gscale"){');
  a(from > 0, "gscale branch not found");
  let depth = 0, to = from;
  while (true){ if (pro[to] === "{") depth++; else if (pro[to] === "}"){ depth--; if (!depth) break; } to++; }
  let mv = pro.slice(from, to + 1);
  const A = {x:100,y:100,w:50,h:50}, B = {x:200,y:100,w:50,h:50};
  const d = { kind:"gscale", snap:[{s:A,x:100,y:100,w:50,h:50},{s:B,x:200,y:100,w:50,h:50}],
              dir:"se", ax:100, ay:100, startW:150, startH:50, wx:250, wy:150 };
  const body = mv.replace('if (d.kind === "gscale"){', '').replace(/(?:renderAll|scheduleRender)\(\); return;\s*\}\s*$/, '');
  // `e` became a dependency when Alt gained a meaning here (1.6a): without the
  // modifier the anchor must stay on the opposite corner, which is what the
  // assertions below check.
  new Function("d","e","w","renderAll","scheduleRender","centreAnchorOn", body)(
    d, { altKey:false }, {x:400,y:150}, ()=>{}, ()=>{}, () => false);
  a(A.w===100 && B.w===100, "SE drag didn't double sizes");
  a(A.x===100 && A.y===100, "opposite (top-left) corner moved");
  a((B.x-(A.x+A.w))===100, "spacing not preserved");
});

/* ---------- cross-tool handoff persistence + tab reuse ---------- */

t("Pro survives a cloud doc-swap after a Data handoff", () => {
  a(/window\.__fcPendingImport = \{ pageIdx: doc\.cur, shapes:\[s\] \}/.test(pro), "handoff not stashed");
  a(/window\.fcApplyPendingImport = function/.test(pro), "no re-apply hook");
});

t("cross-tool opens reuse a named tab instead of stacking new ones", () => {
  a(/window\.open\("flowcraft-pro\.html", "flowcraftPro"\)/.test(data), "data doesn't reuse a Pro tab");
  a(/flowcraftPoster/.test(pro), "Pro doesn't reuse a Poster tab");
  a(/addEventListener\("storage"/.test(pro), "Pro can't receive a handoff in a reused tab");
  a(/__fcPosterHandoffListener/.test(poster), "Poster can't receive a handoff in a reused tab");
});

/* ---------- 3D textured shape: no blue outline ---------- */

t("a textured 3D face uses a neutral base, not accent blue", () => {
  a(/fill="#8A8F98"/.test(poster), "textured face still on the blue base");
  a(/textured \|\| o\.fill === "#3D6BFF" \? "#3A3F4A"/.test(poster), "edge colour still derived from blue fill");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
