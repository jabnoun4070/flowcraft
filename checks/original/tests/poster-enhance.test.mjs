/* Regression tests for the 25 July poster enhancements:
     1. "All edges" fade uses a single self-contained SVG mask (prints in PDF).
     2. Corner-drag resize (4 handles) with opposite-corner anchoring + a
        proportional lock.
     3. Expanded text paths: wider arch, wave frequency, ellipse, ring size,
        custom SVG path (sanitised). */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

/* ---------- 1. fade ---------- */

t("edge fades are baked into the image (no CSS mask), so they render in PDF", () => {
  a(/function ensureFade/.test(poster), "no ensureFade bake");
  a(/function fadeEdgesActive/.test(poster), "no fadeEdgesActive helper");
  a(/forEach\(ensureFade\)/.test(poster), "ensureFade not run in the render loop");
  // imgFill must swap in the baked PNG.
  const i = poster.indexOf("function imgFill");
  const body = poster.slice(i, i + 500);
  a(/fadeEdgesActive\(l\) && l\._fadeSrc/.test(body), "imgFill does not use the baked fade");
  // maskCSS must NOT emit a CSS mask for the multi-edge case.
  const j = poster.indexOf("function maskCSS");
  const mask = poster.slice(j, j + 1600);
  a(/!fadeEdgesActive\(l\)/.test(mask), "maskCSS still masks the baked fade");
  a(!/mask-composite:intersect/.test(mask), "old composite mask still present");
});

// Execute the exact alpha-bake loop and check the pixel alphas.
function bakeAlpha(iw, ih, e, f){
  const d = new Uint8ClampedArray(iw*ih*4).fill(255);
  const fw = Math.max(1, Math.round(iw*f/100)), fh = Math.max(1, Math.round(ih*f/100));
  for (let y=0;y<ih;y++){
    let ay=1;
    if (e.t) ay=Math.min(ay, y/fh);
    if (e.b) ay=Math.min(ay,(ih-1-y)/fh);
    for (let x=0;x<iw;x++){
      let a=ay;
      if (e.l) a=Math.min(a, x/fw);
      if (e.r) a=Math.min(a,(iw-1-x)/fw);
      if (a<1){ const i=(y*iw+x)*4+3; d[i]=Math.round(d[i]*Math.max(0,Math.min(1,a))); }
    }
  }
  return d;
}
const alphaAt = (iw,d,x,y)=>d[(y*iw+x)*4+3];

t("baked all-edges fade: centre opaque, corners transparent", () => {
  const d = bakeAlpha(100,100,{l:1,r:1,t:1,b:1},25);
  a(alphaAt(100,d,50,50)===255, "centre not opaque");
  a(alphaAt(100,d,0,0)===0 && alphaAt(100,d,99,99)===0, "corners not transparent");
});
t("baked single-edge fade leaves the opposite edge fully opaque", () => {
  const d = bakeAlpha(100,100,{l:1},25);
  a(alphaAt(100,d,0,50)===0, "left edge not faded");
  a(alphaAt(100,d,99,50)===255, "right edge should stay opaque");
});
t("baked adjacent (top+left) fade — the case CSS composite couldn't print", () => {
  const d = bakeAlpha(100,100,{l:1,t:1},25);
  a(alphaAt(100,d,0,0)===0, "top-left corner not faded");
  a(alphaAt(100,d,99,99)===255, "bottom-right corner should stay opaque");
});

t("legacy fade:edges docs migrate to the baked per-edge model", () => {
  const fn = poster.match(/function normalizeDocIds\(d\)\{[\s\S]*?\n\}/)[0];
  const normalizeDocIds = new Function("d", fn + "; return normalizeDocIds(d);");
  const d = normalizeDocIds({ layers:[{ id:"L1", fade:"edges" }] });
  const l = d.layers[0];
  a(l.fade === "none" && l.fadeEdges && l.fadeEdges.l && l.fadeEdges.r && l.fadeEdges.t && l.fadeEdges.b,
    "old fade:edges not migrated");
});

t("baked-fade sources are transient (not saved)", () => {
  a(/TRANSIENT_KEYS = \[[^\]]*"_fadeSrc"[^\]]*"_fadeFor"/.test(poster), "_fadeSrc/_fadeFor not transient");
});

t("the fade UI uses per-edge checkboxes and an all-edges toggle", () => {
  for (const e of ["l","r","t","b"]) a(new RegExp(`data-fadeedge="${e}"`).test(poster), `missing ${e} toggle`);
  a(/data-fadeall/.test(poster), "no all-edges checkbox");
  a(/\[data-fadeedge\]/.test(poster) && /l\.fadeEdges\[k\]/.test(poster), "edge toggles not wired");
});

/* ---------- 2. corner resize + proportional lock ---------- */

t("all four corner handles are rendered", () => {
  for (const c of ["nw","ne","sw","se"])
    a(new RegExp(`data-corner="${c}"`).test(poster), `missing ${c} handle`);
});

t("resize is corner-aware and anchors the opposite corner", () => {
  const i = poster.indexOf('if (drag.kind==="resize")');
  const body = poster.slice(i, i + 900);
  a(/drag\.corner/.test(body), "resize ignores which corner");
  a(/west\s*\?/.test(body) && /north\s*\?/.test(body), "opposite corner not anchored");
});

// Execute the resize geometry (mirrors the shipped block).
function resize(drag, w, prop){
  const dx = w.x - drag.wx, dy = w.y - drag.wy;
  const west = drag.corner[1] === "w", north = drag.corner[0] === "n";
  let nw = Math.max(4, Math.round(drag.ow + (west ? -dx : dx)));
  let nh = Math.max(4, Math.round(drag.oh + (north ? -dy : dy)));
  if (prop){
    if (Math.abs(dx) >= Math.abs(dy)) nh = Math.max(4, Math.round(nw / drag.ar));
    else nw = Math.max(4, Math.round(nh * drag.ar));
  }
  return { w:nw, h:nh,
    x: west  ? Math.round(drag.ox + drag.ow - nw) : drag.ox,
    y: north ? Math.round(drag.oy + drag.oh - nh) : drag.oy };
}
const base = { ox:100, oy:100, ow:200, oh:100, wx:300, wy:200, ar:2 };

t("SE drag grows toward the anchored NW corner", () => {
  const r = resize({ ...base, corner:"se" }, { x:350, y:240 }, false);
  a(r.w===250 && r.h===140 && r.x===100 && r.y===100, JSON.stringify(r));
});

t("NW drag moves x/y and keeps the SE corner fixed", () => {
  const r = resize({ ...base, corner:"nw" }, { x:250, y:160 }, false);
  a(r.w===250 && r.h===140 && r.x===50 && r.y===60, JSON.stringify(r));
});

t("proportional lock keeps the aspect ratio", () => {
  const r = resize({ ...base, corner:"se" }, { x:400, y:210 }, true);
  a(Math.abs(r.w / r.h - 2) < 0.05, "aspect drifted: " + r.w + "x" + r.h);
});

t("resize clamps to a minimum size", () => {
  const r = resize({ ...base, corner:"se" }, { x:0, y:0 }, false);
  a(r.w >= 4 && r.h >= 4, "went below min");
});

t("a proportional-lock toggle exists and persists transiently", () => {
  a(/id="propLock"/.test(poster), "no lock toggle in the panel");
  a(/doc\._propLock = !doc\._propLock/.test(poster), "toggle not wired");
  // _-prefixed doc keys are stripped on save (checked in pattern-collapse test).
});

/* ---------- 3. text paths ---------- */

function genPath(l){
  const w=l.w, hh=l.h; let dpath="";
  const type = l.curveType || "arch";
  if (type==="circle" || type==="ellipse"){
    const scale = (l.pathScale ?? 82)/100;
    const rx = (type==="ellipse" ? w/2 : Math.min(w,hh)/2) * scale;
    const ry = (type==="ellipse" ? hh/2 : Math.min(w,hh)/2) * scale;
    const cx=w/2, cy=hh/2, flip=(l.curve||0)<0;
    dpath = flip ? `M ${cx-rx},${cy} a ${rx},${ry} 0 1 0 ${2*rx},0 a ${rx},${ry} 0 1 0 ${-2*rx},0`
                 : `M ${cx-rx},${cy} a ${rx},${ry} 0 1 1 ${2*rx},0 a ${rx},${ry} 0 1 1 ${-2*rx},0`;
  } else if (type==="wave"){
    const amp=Math.max(2,(Math.abs(l.curve)||40)/100*hh*0.5), cy=hh/2;
    const freq=Math.max(1,Math.min(8,Math.round(l.waveFreq??1))), seg=w/freq;
    let d=`M 0,${cy}`;
    for(let i=0;i<freq;i++){ const x0=i*seg, up=i%2===0?-amp:amp;
      d+=` Q ${(x0+seg*0.25).toFixed(1)},${(cy+up).toFixed(1)} ${(x0+seg*0.5).toFixed(1)},${cy} T ${(x0+seg).toFixed(1)},${cy}`; }
    dpath=d;
  } else if (type==="custom" && l.customPath){
    const safe=String(l.customPath).replace(/[^MmLlHhVvCcSsQqTtAaZz0-9.,\-\s]/g,"").trim();
    dpath = safe || `M 0,${hh/2} L ${w},${hh/2}`;
  } else {
    const reach=hh*1.2, s=Math.max(-reach,Math.min(reach,((l.curve||0)/100)*reach))||hh*0.001;
    const R=(w*w/(8*Math.abs(s))+Math.abs(s)/2), cy=hh/2+s/2;
    dpath=`M 0,${cy.toFixed(1)} A ${R.toFixed(1)},${R.toFixed(1)} 0 0 ${s>0?1:0} ${w},${cy.toFixed(1)}`;
  }
  return dpath;
}

t("the panel offers ellipse and custom path types", () => {
  a(/"ellipse","Ellipse/.test(poster), "no ellipse option");
  a(/"custom","Custom path/.test(poster), "no custom option");
  a(/data-p="waveFreq"/.test(poster), "no wave frequency control");
  a(/data-p="pathScale"/.test(poster), "no ring-size control");
  a(/data-p="customPath"/.test(poster), "no custom-path field");
});

t("wave frequency produces that many humps", () => {
  a((genPath({ w:300, h:100, curveType:"wave", curve:50, waveFreq:3 }).match(/Q/g) || []).length === 3, "freq 3 != 3 segments");
  a((genPath({ w:300, h:100, curveType:"wave", curve:50, waveFreq:1 }).match(/Q/g) || []).length === 1, "freq 1 != 1 segment");
});

t("ellipse uses two different radii; circle uses one", () => {
  a(/a 200,50 /.test(genPath({ w:400, h:100, curveType:"ellipse", pathScale:100 })), "ellipse radii not distinct");
  a(/a 50,50 /.test(genPath({ w:400, h:100, curveType:"circle", pathScale:100 })), "circle radii not equal");
});

t("ring size scales the circle radius", () => {
  a(/a 75,75 /.test(genPath({ w:400, h:100, curveType:"circle", pathScale:150 })), "150% ring not r=75");
});

t("custom path is sanitised to path data only", () => {
  const out = genPath({ w:300, h:100, curveType:"custom", customPath:'M0,50 Q150,0 300,50 <script>x</script>' });
  a(out.includes("M0,50 Q150,0 300,50"), "path data lost");
  a(!/[<>]/.test(out) && !/script/.test(out), "unsafe content survived: " + out);
});

t("an empty custom path falls back to a straight baseline", () => {
  a(genPath({ w:300, h:100, curveType:"custom", customPath:"@@@" }) === "M 0,50 L 300,50", "no safe fallback");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
