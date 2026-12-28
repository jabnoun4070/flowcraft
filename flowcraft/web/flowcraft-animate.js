/* ============================================================
 * flowcraft-animate.js — a drawing in steps (Tools, Animate)
 *
 * Two kinds of steps, which can be mixed:
 *   · on one page, things come one after the other;
 *   · a page that is a copy of the one before is the next step: what was
 *     moved, resized, recoloured or rewritten there glides to its new state.
 *
 * What is kept, in the page itself:
 *   state.anim = { line, how: "auto" | "own" | "all", steps: [{ k: [keys], say, ms }], say: [..], ms: [..] }
 * A key is "s12" for a shape and "c7" for an arrow. `line` is the same for a
 * page and its copies: only there, the same number means the same thing.
 * ============================================================ */
/* global state, doc, shapeMarkup, connMarkup, fxDefsMarkup, bbox, syncPage, loadPage, renderAll, scheduleAutosave, toast, routePoints, makeShape, inlineImageMap, exportImgMap, renderingExport, buildPageBar, commitEditor, editorActive, shapeCorners */
import { mount, scene, PLAY_CSS } from "./flowcraft-play.js";
import { gif } from "./flowcraft-gif.js";

const copy = x => JSON.parse(JSON.stringify(x)), esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const newLine = () => crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
const MS = 1600, MOVE = 700, PAD = 32;

/* ---------- the order ---------- */
const mid = s => [s.x + s.w / 2, s.y + s.h / 2];
/** Things that belong together: a group is one, a frame comes with the first thing in it. */
export function units(st) {
  const vis = st.shapes.filter(s => !s.hidden), of = new Map(), list = [];
  for (const s of vis.filter(s => s.type !== "frame")) {
    const g = s.grp != null ? "g" + s.grp : "s" + s.id; let u = of.get(g); if (!u) { u = { keys: [], shapes: [], frames: [] }; of.set(g, u); list.push(u); } u.keys.push("s" + s.id); u.shapes.push(s);
  }
  // a small text that lies on a shape belongs to it, unless it is tied to something itself
  const tied = new Set(st.conns.flatMap(c => [c.from?.shapeId, c.to?.shapeId]).filter(x => x != null));
  for (const u of [...list]) {
    if (u.shapes.length > 1 || u.shapes[0].type !== "text" || tied.has(u.shapes[0].id)) continue; const [x, y] = mid(u.shapes[0]);
    const home = list.find(v => v !== u && v.shapes.some(s => s.type !== "text" && s.type !== "path" && s.w * s.h > u.shapes[0].w * u.shapes[0].h * .8 && x > s.x && x < s.x + s.w && y > s.y && y < s.y + s.h));
    if (home) { home.keys.push(...u.keys); home.shapes.push(...u.shapes); list.splice(list.indexOf(u), 1); }
  }
  for (const u of list) { u.x = Math.min(...u.shapes.map(s => s.x)); u.y = Math.min(...u.shapes.map(s => s.y)); u.h = Math.max(...u.shapes.map(s => s.y + s.h)) - u.y; u.w = Math.max(...u.shapes.map(s => s.x + s.w)) - u.x; }
  for (const f of vis.filter(s => s.type === "frame")) { const inside = u => { const [x, y] = [u.x + u.w / 2, u.y + u.h / 2]; return x > f.x && x < f.x + f.w && y > f.y && y < f.y + f.h; }; const mine = list.filter(inside); if (mine.length) for (const u of mine) u.frames.push("s" + f.id); else list.push({ keys: ["s" + f.id], shapes: [f], frames: [], x: f.x, y: f.y, w: f.w, h: f.h }); }
  for (const c of st.conns) if (c.from?.shapeId == null && c.to?.shapeId == null) { const x = [c.from.x, c.to.x], y = [c.from.y, c.to.y]; list.push({ keys: ["c" + c.id], shapes: [], frames: [], x: Math.min(...x), y: Math.min(...y) - 12, w: Math.abs(x[0] - x[1]), h: Math.abs(y[0] - y[1]) + 24 }); }      // an arrow tied to nothing comes in its turn
  return list;
}
const reading = (a, b) => Math.abs(a.y - b.y) > .6 * Math.min(a.h, b.h) ? a.y - b.y : a.x - b.x;

/** The order along the arrows; without arrows, the order of reading. [[keys], …], the first is there from the beginning. */
export function order(st) {
  const L = units(st).sort(reading); if (!L.length) return [];
  const at = new Map(); for (const u of L) for (const k of u.keys) at.set(k, u);
  const E = st.conns.map(c => ({ a: at.get("s" + c.from?.shapeId), b: at.get("s" + c.to?.shapeId), k: "c" + c.id })).filter(e => e.a && e.b && e.a !== e.b);
  const out = [], seen = new Set(), tied = new Set(E.flatMap(e => [e.a, e.b]));
  const take = u => { if (seen.has(u)) return; seen.add(u); out.push([...u.frames, ...u.keys]); };
  if (E.length) {
    const top = Math.min(...[...tied].map(u => u.y)), heads = L.filter(u => !tied.has(u) && u.shapes.length && u.shapes.every(s => s.type === "text") && u.y + u.h <= top + 2);      // a title is there first
    const first = L.filter(u => tied.has(u) && !E.some(e => e.b === u)), q = first.length ? [...first] : [L.find(u => tied.has(u))]; const start = q.shift();
    if (heads.length) { heads.forEach(u => seen.add(u)); out.push(heads.flatMap(u => u.keys)); } take(start);
    if (heads.length) out.splice(0, 2, [...out[0], ...out[1]]);
    const walk = from => { let way = [from]; while (way.length) { const nx = []; for (const u of way) for (const v of E.filter(e => e.a === u).map(e => e.b).sort(reading)) if (!seen.has(v)) { take(v); nx.push(v); } way = nx; } };
    walk(start); for (const u of [...q, ...L.filter(u => tied.has(u))]) if (!seen.has(u)) { take(u); walk(u); }
  }
  for (const u of L) take(u);
  const done = new Set(); return out.map(k => k.filter(x => !done.has(x) && done.add(x)));
}

/** The steps of one page: [{ k: [keys that come], say, ms }]. The arrows come when both of their ends are there. */
export function stepsOf(st) {
  const A = st.anim || {}, how = A.how || (A.copy ? "all" : "auto"), here = new Set([...st.shapes.filter(s => !s.hidden).map(s => "s" + s.id), ...st.conns.map(c => "c" + c.id)]);
  let L = how === "all" ? [{ k: [...here] }] : how === "own" ? (A.steps || []).map(s => ({ ...s, k: s.k.filter(k => here.has(k)) })).filter((s, i) => i === 0 || s.k.length) : order(st).map(k => ({ k }));
  if (!L.length) L = [{ k: [] }];
  const known = new Set(L.flatMap(s => s.k)), late = [...here].filter(k => k[0] === "s" && !known.has(k)); if (late.length) L[L.length - 1].k.push(...late);     // drawn after the order was made
  const seen = new Set(), arrows = st.conns.filter(c => !known.has("c" + c.id));
  L.forEach((s, i) => { s.k.forEach(k => seen.add(k)); for (const c of arrows) { const k = "c" + c.id; if (seen.has(k)) continue; if ((c.from?.shapeId != null || c.to?.shapeId != null) && [c.from, c.to].every(e => e?.shapeId == null || seen.has("s" + e.shapeId)) || i === L.length - 1) { seen.add(k); s.k.push(k); } } });
  return L.map((s, i) => ({ k: s.k, say: s.say ?? A.say?.[i] ?? "", ms: s.ms || A.ms?.[i] || MS }));
}

/* ---------- from pages to a film ---------- */
/** The pages that belong together: this one and its copies beside it, or all of them. */
export function run(all) {
  syncPage(); const P = doc.pages, i = doc.cur, line = P[i].state.anim?.line; if (all) return P.map((_, n) => n);
  if (!line) return [i]; let a = i, b = i; while (P[a - 1]?.state.anim?.line === line) a--; while (P[b + 1]?.state.anim?.line === line) b++; return Array.from({ length: b - a + 1 }, (_, n) => a + n);
}

async function film(pages) {
  if (typeof editorActive !== "undefined" && editorActive) commitEditor(); syncPage();
  const now = state, was = renderingExport, maps = exportImgMap, out = { pages: [], steps: [], move: MOVE, title: doc.title || "", bg: "#FFFFFF" }; let B = null, sheet = null;
  const M = {}; for (const i of pages) { state = doc.pages[i].state; try { Object.assign(M, (await inlineImageMap()).map); } finally { state = now; } }
  try {
    renderingExport = true; exportImgMap = M;
    pages.forEach((i, n) => {
      state = doc.pages[i].state; const b = state.page || bbox(); if (!b) return;
      if (state.page) { sheet = sheet || { ...state.page }; out.bg = state.page.bg || out.bg; }
      B = B ? { x: Math.min(B.x, b.x), y: Math.min(B.y, b.y), X: Math.max(B.X, b.x + b.w), Y: Math.max(B.Y, b.y + b.h) } : { x: b.x, y: b.y, X: b.x + b.w, Y: b.y + b.h };
      const vis = state.shapes.filter(s => !s.hidden), conns = state.conns.map(c => { const m = connMarkup(c, true), w = []; const line = m.replace(/<g class="conn conn-label".*?<\/g>/gs, x => { w.push(x); return ""; }); return ["c" + c.id, `<g>${line}${w.join("")}</g>`]; });
      const parts = [...vis.filter(s => s.type === "frame").map(s => ["s" + s.id, shapeMarkup(s, true)]), ...conns, ...vis.filter(s => s.type !== "frame").map(s => ["s" + s.id, shapeMarkup(s, true)])];
      const p = out.pages.push({ line: state.anim?.line || "p" + i, defs: `<filter id="shadowF" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="0" dy="3" stdDeviation="4" flood-color="#171A21" flood-opacity="0.28"/></filter>${fxDefsMarkup(state.shapes)}`, parts }) - 1;
      const seen = new Set(); stepsOf(state).forEach((s, j) => { s.k.forEach(k => seen.add(k)); out.steps.push({ p, v: [...seen], say: s.say, ms: s.ms, page: i, i: j }); }); void n;
    });
  } finally { state = now; renderingExport = was; exportImgMap = maps; }
  if (!B || !out.steps.length) return null;
  const pad = sheet ? 0 : PAD; return Object.assign(out, { x: B.x - pad, y: B.y - pad, w: Math.ceil(B.X - B.x + 2 * pad), h: Math.ceil(B.Y - B.y + 2 * pad) });
}
const bare = f => ({ ...f, pages: f.pages.map(({ line, defs, parts }) => ({ line, defs, parts })), steps: f.steps.map(({ p, v, say, ms }) => ({ p, v, say, ms })) });

/* ---------- the exports ---------- */
const name = t => (t.replace(/[^\p{L}\p{M}\p{N} ._-]+/gu, "").trim().slice(0, 80) || "animation"), title = () => (document.querySelector("#fcDocTitle")?.value || doc.title || "").trim() || "Animation";
const save = (b, n) => { const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = n; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000); };

/** One file that opens in every browser, without FlowCraft and without internet. */
export async function webPage(f, t) {
  const src = (await (await fetch(new URL("./flowcraft-play.js", import.meta.url))).text()).replace(/^export /gm, "").replace(/<\/script/gi, "<\\/script"), data = JSON.stringify(bare({ ...f, title: t })).replace(/</g, "\\u003c");
  return new Blob([`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(t)}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:">
<style>html,body{margin:0;height:100%}body{background:#F4F5F8;color:#171A21;font:16px/1.5 Inter,system-ui,"Segoe UI",sans-serif}#film{display:flex;flex-direction:column;height:100vh;height:100dvh;box-sizing:border-box;padding:10px;background:#F4F5F8}#film .fcp-pic{background:${esc(f.bg)};border-radius:10px;overflow:hidden}${PLAY_CSS}@media(max-width:560px){.fcp-dots{display:none}}@media print{.fcp-bar{display:none}}</style></head>
<body><div id="film"></div><noscript>This drawing needs JavaScript to move.</noscript>
<script>(() => { "use strict";
${src}
mount(document.getElementById("film"), ${data});
})();</script></body></html>`], { type: "text/html" });
}

const picture = async (svg, c, x, y, w, h) => { const i = new Image(); await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error("A picture of the film could not be drawn.")); i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); }); c.drawImage(i, x, y, w, h); };
/** width: of the picture. tell(done, of). stop(): true ends it. */
export async function makeGif(f, width, tell = () => {}, stop = () => false) {
  const k = width / f.w, W = Math.max(2, Math.round(width)), H0 = Math.max(2, Math.round(f.h * k)), words = f.steps.some(s => s.say), fs = Math.max(13, Math.round(W / 46)), strip = words ? Math.round(fs * 3.4) : 0, H = H0 + strip;
  const host = document.createElement("div"); host.style.cssText = "position:fixed;left:-99999px;top:0;width:10px;height:10px;overflow:hidden"; document.body.append(host);
  const S = scene(host, f), c = document.createElement("canvas"); c.width = W; c.height = H; const x = c.getContext("2d", { willReadFrequently: true });
  const lines = t => { const L = []; let l = ""; for (const w of t.split(/\s+/)) { const n = l ? l + " " + w : w; if (l && x.measureText(n).width > W - 2 * fs) { L.push(l); l = w; } else l = n; } if (l) L.push(l); return L.slice(0, 2); };
  const shot = async (n, t) => { S.show(n, t); x.fillStyle = f.bg; x.fillRect(0, 0, W, H); const s = S.svg.cloneNode(true); s.setAttribute("width", W); s.setAttribute("height", H0); await picture(new XMLSerializer().serializeToString(s), x, 0, 0, W, H0); if (strip) { x.fillStyle = "#F4F5F8"; x.fillRect(0, H0, W, strip); x.fillStyle = "#171A21"; x.font = `500 ${fs}px Inter, "Segoe UI", system-ui, sans-serif`; x.textAlign = "center"; x.textBaseline = "middle"; const L = lines(f.steps[n].say || ""); L.forEach((l, i) => x.fillText(l, W / 2, H0 + strip / 2 + (i - (L.length - 1) / 2) * fs * 1.3)); } return x.getImageData(0, 0, W, H).data; };
  try {
    const samples = []; for (let n = 0; n < f.steps.length; n++) { if (stop()) return null; samples.push(await shot(n, 1)); if (samples.length > 14) samples.splice(1 + n % 12, 1); }
    const G = gif(W, H, samples), F = 13, each = f.move / F, all = f.steps.length; const N = Math.round(F * f.move / 1000 * 1.1);
    for (let n = 0; n < all; n++) { if (n) for (let i = 1; i < N; i++) { if (stop()) return null; G.add(await shot(n, i / N), f.move / N); } G.add(await shot(n, 1), f.steps[n].ms + (n === all - 1 ? 1200 : 0)); tell(n + 1, all); await new Promise(r => setTimeout(r)); } void each;
    return G.end();
  } finally { host.remove(); }
}

/** One slide for each step. PowerPoint moves from one to the next with its own "Morph"; an older one fades. */
export async function makeSlides(f, pages, t, tell) {
  const { makePptx } = await import("./flowcraft-pptx-make.js"), now = state, states = [], words = f.steps.some(s => s.say), fs = Math.max(14, Math.round(f.w / 46)), strip = words ? Math.round(fs * 3.4) : 0;
  try {
    for (const s of f.steps) {
      state = doc.pages[s.page].state; const v = new Set(s.v), way = new Map(state.conns.map(c => [c.id, routePoints(c).map(p => [...p])])), q = copy(state); delete q.anim;
      for (const x of q.shapes) { if (!v.has("s" + x.id)) x.hidden = true; x.name = "!!" + (f.pages[s.p].line).slice(0, 8) + "-" + x.id; }
      q.conns = q.conns.filter(c => v.has("c" + c.id)); state = q;
      const other = q.conns.filter(c => { const P = way.get(c.id), N = routePoints(c); return P.length !== N.length || P.some((p, i) => Math.hypot(p[0] - N[i][0], p[1] - N[i][1]) > .6); });      // an arrow keeps its way, also while the boxes it goes around are not there yet
      for (const c of other) { const P = way.get(c.id), Z = P[P.length - 1]; c.from = { x: P[0][0], y: P[0][1] }; c.to = { x: Z[0], y: Z[1] }; c.wps = P.length > 2 ? P.slice(1, -1) : undefined; if (c.style === "elbow") { c.ortho = true; c.route = "plain"; } }
      q.page = { x: f.x, y: f.y, w: f.w, h: f.h + strip, bg: f.bg };
      if (s.say) { state = q; const T = makeShape({ t: "text", w: f.w - 2 * fs, h: strip, text: s.say }, f.x + f.w / 2, f.y + f.h + strip / 2); Object.assign(T, { x: f.x + fs, y: f.y + f.h, w: f.w - 2 * fs, h: strip, fill: "none", stroke: "none", fontSize: fs, tColor: "#171A21", tAlign: "center", name: "!!words" }); q.shapes.push(T); }
      states.push({ state: q, name: s.say || `Step ${states.length + 1}` });
    }
  } finally { state = now; }
  void pages; return makePptx({ app: "pro", fonts: "office", title: t, states, morph: true, tell });
}

/* ---------- the window ---------- */
const CSS = `#fcAnim{border:0;padding:0;border-radius:16px;width:min(1180px,96vw);height:min(760px,94vh);max-width:none;max-height:none;background:var(--panel,#fff);color:var(--ink,#171A21);box-shadow:0 24px 80px rgba(23,26,33,.4);font:13.5px/1.45 Inter,system-ui,sans-serif;overflow:hidden}
#fcAnim::backdrop{background:rgba(23,26,33,.5)}#fcAnim [hidden]{display:none!important}#fcAnim .all{display:grid;grid-template-columns:minmax(0,1fr) 372px;height:100%}
#fcAnim .left{display:flex;flex-direction:column;min-width:0;min-height:0;background:#F4F5F8;color:#171A21;padding:12px}#fcAnim .film{display:flex;flex-direction:column;flex:1;min-height:0;background:#F4F5F8}#fcAnim .film .fcp-pic{background:#fff;border-radius:10px;overflow:hidden}
#fcAnim .right{display:flex;flex-direction:column;min-height:0;border-left:1px solid var(--line,#E3E6EE)}#fcAnim header{display:flex;align-items:center;gap:8px;padding:14px 16px 8px}#fcAnim h3{margin:0;font-size:17px;flex:1}#fcAnim .how{padding:0 16px 10px;display:grid;gap:6px;border-bottom:1px solid var(--line,#E3E6EE)}
#fcAnim .how select{width:100%}#fcAnim select,#fcAnim input[type=text]{font:inherit;color:inherit;background:var(--panel,#fff);border:1px solid var(--line,#D3D8E3);border-radius:8px;min-height:34px;padding:0 9px;min-width:0}#fcAnim .hint{margin:0;color:var(--ink-3,#5F6675);font-size:12.5px}
#fcAnim ol{list-style:none;margin:0;padding:6px 10px;overflow:auto;flex:1;min-height:0}#fcAnim li{border:1px solid transparent;border-radius:10px;padding:7px 8px}#fcAnim li[aria-current=true]{border-color:#2F5BD8;background:rgba(47,91,216,.07)}#fcAnim li.pg{padding:10px 8px 3px;font-weight:650;color:var(--ink-3,#5F6675);font-size:12px;border:0;background:none}
#fcAnim .r{display:flex;gap:6px;align-items:center}#fcAnim .no{min-width:26px;height:26px;border-radius:50%;border:1px solid var(--line,#D3D8E3);background:transparent;color:inherit;font:600 12px Inter,system-ui,sans-serif;cursor:pointer;padding:0}#fcAnim li input[type=text]{flex:1}#fcAnim li select{width:66px;flex:none}#fcAnim .what{margin:3px 0 0 32px;color:var(--ink-3,#5F6675);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;gap:2px;align-items:center}#fcAnim .what span{flex:1;overflow:hidden;text-overflow:ellipsis}
#fcAnim button.i{border:0;background:transparent;color:inherit;width:28px;height:26px;border-radius:7px;cursor:pointer;font-size:14px;padding:0}#fcAnim button.i:hover{background:rgba(127,135,150,.18)}#fcAnim button.i:disabled{opacity:.3;cursor:default}
#fcAnim .b{font:600 13px Inter,system-ui,sans-serif;min-height:36px;padding:0 13px;border-radius:9px;border:1px solid var(--line,#D3D8E3);background:transparent;color:inherit;cursor:pointer}#fcAnim .b.go{background:#2F5BD8;border-color:#2F5BD8;color:#fff}#fcAnim .b:disabled{opacity:.55;cursor:default}
#fcAnim footer{border-top:1px solid var(--line,#E3E6EE);padding:10px 16px 14px;display:grid;gap:8px}#fcAnim .ex{display:flex;gap:8px;flex-wrap:wrap}#fcAnim .ex .b{flex:1}#fcAnim .say{min-height:1.4em;margin:0;font-size:12.5px}#fcAnim .bad{color:#B42318}
#fcAnim .pick svg{cursor:pointer}#fcAnim .pick .u{opacity:.28;transition:opacity .15s}#fcAnim .pick .u.in{opacity:1}#fcAnim .pick .u:hover{opacity:.75}#fcAnim .fcp-bar .i{color:inherit}
#fcAnim :focus-visible{outline:3px solid #2F5BD8;outline-offset:1px}
@media(max-width:820px){#fcAnim .all{grid-template-columns:1fr;grid-template-rows:minmax(220px,42%) minmax(0,1fr)}#fcAnim .right{border-left:0;border-top:1px solid var(--line,#E3E6EE)}}${PLAY_CSS}`;
const words = (st, k) => { const t = k.filter(x => x[0] === "s").map(x => st.shapes.find(s => "s" + s.id === x)).filter(Boolean).map(s => String(s.text || s.name || "").replace(/\s+/g, " ").trim()).filter(Boolean), n = k.filter(x => x[0] === "c").length; return t.join(", ") || (k.length ? n === k.length ? n === 1 ? "an arrow" : `${n} arrows` : `${k.length} thing${k.length > 1 ? "s" : ""}` : "nothing new"); };

export async function openAnimate() {
  if (document.getElementById("fcAnim")) return; syncPage();
  if (!doc.pages.some(p => p.state.shapes.length)) return toast("Draw something first, then its steps can be made");
  if (!document.getElementById("fcAnimCss")) { const s = document.createElement("style"); s.id = "fcAnimCss"; s.textContent = CSS; document.head.append(s); }
  const d = document.createElement("dialog"); d.id = "fcAnim"; d.setAttribute("aria-labelledby", "fcAnimT");
  d.innerHTML = `<div class="all"><div class="left"><div class="film"></div></div><div class="right"><header><h3 id="fcAnimT">Animate</h3><button class="b" data-x>Close</button></header>
<div class="how"><select aria-label="How things come"><option value="auto">One by one, along the arrows</option><option value="own">In my own order</option><option value="all">The whole page at once</option></select><p class="hint"></p><div class="ex"><button class="b" data-pick>Click the order</button><button class="b" data-copy title="What you move, resize, recolour or rewrite on the copy glides there">Next step on a copy of this page</button></div><label class="r" data-allbox hidden><input type="checkbox" data-all> All pages of this document</label></div>
<ol aria-label="Steps"></ol><footer><div class="ex"><button class="b go" data-web>Web page</button><button class="b" data-gif>GIF</button><button class="b" data-ppt>PowerPoint</button></div><div class="r"><label class="r" style="flex:1">GIF <select data-w aria-label="Width of the GIF"><option value="480">480 wide, small file</option><option value="720" selected>720 wide</option><option value="1080">1080 wide, sharp</option></select></label></div><p class="say" role="status"></p></footer></div></div>`;
  document.body.append(d); for (const t of ["keydown", "keyup", "keypress", "pointerdown", "wheel", "paste", "copy", "cut"]) d.addEventListener(t, e => e.stopPropagation());
  const $ = s => d.querySelector(s), film_ = $(".film"), list = $("ol"), how = $(".how select"), hint = $(".hint"), say = $(".say"), pick = $("[data-pick]"), tell = (t, bad) => { say.textContent = t; say.classList.toggle("bad", !!bad); };
  const many = doc.pages.length > 1; let all = false, play = null, F = null, pages = [], busy = false, stopped = false, dirty = false;
  $("[data-allbox]").hidden = !many;
  const cur = () => doc.pages[doc.cur].state, A = (st = cur()) => st.anim ||= {}, changed = () => { dirty = true; };
  /** Keep what is on the list as an order of one's own, so that it can be changed. */
  const own = st => { const a = A(st); if (a.how !== "own") { a.steps = stepsOf(st).map(s => ({ k: s.k, say: s.say, ms: s.ms })); a.how = "own"; delete a.say; delete a.ms; } return a.steps; };
  const HINT = { auto: "The order follows the arrows, or the reading order. Change any step below.", own: "Your order. New things on the page come with the last step.", all: "Good for a page that is a copy: only what differs moves." };

  async function draw(k = play ? play.step : 0) {
    play?.end(); play = null; pages = run(all); F = await film(pages); if (!d.open) return; film_.className = "film"; film_.replaceChildren();
    if (!F) { film_.textContent = "This page is empty."; return; }
    play = mount(film_, F, { keys: d, full: true, onStep: n => list.querySelectorAll("li[data-n]").forEach(l => l.setAttribute("aria-current", String(+l.dataset.n === n))) });
    how.value = cur().anim?.how || (cur().anim?.copy ? "all" : "auto"); hint.textContent = HINT[how.value]; pick.textContent = "Click the order"; rows(); play.go(Math.min(k, F.steps.length - 1), false);
  }
  function rows() {
    list.replaceChildren(); let was = -1;
    F.steps.forEach((s, n) => {
      const st = doc.pages[s.page].state, L = stepsOf(st);
      if (pages.length > 1 && s.page !== was) { const h = document.createElement("li"); h.className = "pg"; h.textContent = doc.pages[s.page].name + (st.anim?.copy ? ", a copy: what differs glides" : ""); list.append(h); was = s.page; }
      const li = document.createElement("li"); li.dataset.n = n; const what = st.anim?.copy && s.i === 0 && L.length === 1 ? "what is different" : words(st, L[s.i].k);
      li.innerHTML = `<div class="r"><button class="no" aria-label="Show step ${n + 1}">${n + 1}</button><input type="text" maxlength="200" dir="auto" placeholder="Words under this step" aria-label="Words under step ${n + 1}" value="${esc(s.say)}"><select aria-label="How long step ${n + 1} stays">${[800, 1600, 2500, 4000, 6000, 10000].map(m => `<option value="${m}" ${m === s.ms ? "selected" : ""}>${m / 1000} s</option>`).join("")}</select></div><div class="what"><span title="${esc(what)}">${esc(what)}</span><button class="i" data-u title="Earlier" aria-label="Step ${n + 1} earlier" ${s.i < 1 ? "disabled" : ""}>↑</button><button class="i" data-d title="Later" aria-label="Step ${n + 1} later" ${s.i >= L.length - 1 ? "disabled" : ""}>↓</button><button class="i" data-j title="Together with the step before" aria-label="Step ${n + 1} together with the step before" ${s.i < 1 ? "disabled" : ""}>⤒</button></div>`;
      const q = x => li.querySelector(x), note = (key, v) => { const a = A(st); if (a.how === "own") a.steps[s.i][key] = v; else (a[key] ||= [])[s.i] = v; F.steps[n][key] = v; changed(); };
      q(".no").onclick = () => play.go(n, n === play.step + 1); q("input").onfocus = () => play.step !== n && play.go(n, false); q("input").onchange = e => { note("say", e.target.value.trim()); draw(n); }; q("select").onchange = e => note("ms", +e.target.value);
      const swap = (a, b, to) => { const S = own(st), x = S[a].k; S[a].k = S[b].k; S[b].k = x; changed(); draw(to); };
      q("[data-u]").onclick = () => swap(s.i, s.i - 1, n - 1); q("[data-d]").onclick = () => swap(s.i, s.i + 1, n + 1); q("[data-j]").onclick = () => { const S = own(st); S[s.i - 1].k.push(...S[s.i].k); S[s.i - 1].say ||= S[s.i].say; S.splice(s.i, 1); changed(); draw(n - 1); };
      list.append(li);
    });
  }
  /** Things are clicked in the order in which they are to come. */
  function picking() {
    if (pick.dataset.on) { delete pick.dataset.on; return draw(0); }
    pick.dataset.on = 1; play?.end(); play = null; const st = cur(), U = units(st), got = [], f = F.pages[F.steps.find(s => s.page === doc.cur)?.p ?? 0]; film_.className = "film pick"; film_.replaceChildren(); list.replaceChildren();
    const box = document.createElement("div"); box.className = "fcp-pic"; film_.append(box); const of = new Map(); U.forEach((u, i) => u.keys.forEach(k => of.set(k, i))); U.forEach((u, i) => u.frames.forEach(k => of.has(k) || of.set(k, i)));
    box.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${F.x} ${F.y} ${F.w} ${F.h}"><defs>${f.defs}</defs><rect x="${F.x}" y="${F.y}" width="${F.w}" height="${F.h}" fill="${F.bg}"/>${f.parts.map(([k, m]) => `<g class="u" data-k="${k}">${m}</g>`).join("")}</svg>`;
    const p = document.createElement("p"); p.className = "fcp-say"; p.textContent = "Click things in the order in which they come. With Shift, together with the one before."; film_.append(p); pick.textContent = "Done"; hint.textContent = "What you do not click comes with the last step.";
    const show = () => { const seen = new Set(got.flat()); box.querySelectorAll(".u").forEach(g => { const k = g.dataset.k; g.classList.toggle("in", k[0] === "s" ? seen.has(k) : (() => { const c = st.conns.find(c => "c" + c.id === k); return [c.from, c.to].every(e => e?.shapeId == null || seen.has("s" + e.shapeId)); })()); }); list.innerHTML = got.map((k, i) => `<li><div class="r"><span class="no" style="display:grid;place-items:center">${i + 1}</span><span>${esc(words(st, k))}</span></div></li>`).join(""); };
    box.onclick = e => { const k = e.target.closest(".u")?.dataset.k, u = k && U[of.get(k)]; if (!u) return; const keys = [...u.frames, ...u.keys], i = got.findIndex(g => g.includes(u.keys[0])); if (i >= 0) { got[i] = got[i].filter(x => !keys.includes(x)); if (!got[i].length) got.splice(i, 1); } else if (e.shiftKey && got.length) got[got.length - 1].push(...keys); else got.push(keys); const a = A(st), old = stepsOf(st); if (got.length) { a.how = "own"; a.steps = got.map((g, n) => ({ k: [...g], say: old[n]?.say || "", ms: old[n]?.ms || MS })); delete a.say; delete a.ms; changed(); } show(); };
    show();
  }
  how.onchange = () => { const st = cur(), a = A(st); if (how.value === "own") own(st); else { const L = stepsOf(st); a.how = how.value; delete a.steps; if (how.value === "auto") { a.say = L.map(s => s.say); a.ms = L.map(s => s.ms); } else { a.say = [L.map(s => s.say).filter(Boolean)[0] || ""]; a.ms = [MS]; } } changed(); delete pick.dataset.on; draw(0); };
  pick.onclick = picking; $("[data-all]").onchange = e => { all = e.target.checked; draw(0); };
  $("[data-copy]").onclick = () => { d.close(); window.copyPage(); toast("This is the next step. Move, resize, recolour or rewrite things here, then open Animate again."); };
  $("[data-x]").onclick = () => busy ? (stopped = true) : d.close();
  const job = (b, go) => async () => {
    if (busy) return; if (pick.dataset.on) { delete pick.dataset.on; await draw(0); } if (!F) return; busy = true; stopped = false; const lock = [...d.querySelectorAll(".ex .b")]; lock.forEach(x => x.disabled = true); $("[data-x]").textContent = "Stop";
    try { const r = await go(); if (r) tell(r); else tell("Stopped."); } catch (e) { console.warn("animate", e); tell(e.message || String(e), true); } finally { busy = false; lock.forEach(x => x.disabled = false); $("[data-x]").textContent = "Close"; }
  };
  const size = b => b.size > 1e6 ? `${(b.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b.size / 1e3))} KB`;
  $("[data-web]").onclick = job("web", async () => { const b = await webPage(F, title()); save(b, name(title()) + ".html"); return `Saved, ${size(b)}. It opens in any browser, without internet. Arrow keys go from step to step.`; });
  $("[data-gif]").onclick = job("gif", async () => { const b = await makeGif(F, Math.min(+$("[data-w]").value, 2 * F.w), (i, n) => tell(`Drawing step ${i} of ${n}…`), () => stopped); if (!b) return ""; save(b, name(title()) + ".gif"); return `Saved, ${size(b)}.`; });
  $("[data-ppt]").onclick = job("ppt", async () => { tell("Making the slides…"); const r = await makeSlides(F, pages, title(), (a, b) => tell(`${a} of ${b}…`)); save(r.blob, name(title()) + ".pptx"); return `Saved with ${r.slides.length} slides. PowerPoint 2019 and later glides from one to the next, older ones fade.`; });
  d.addEventListener("cancel", e => { if (busy) { e.preventDefault(); stopped = true; } }); d.addEventListener("close", () => { stopped = true; play?.end(); d.remove(); if (dirty) scheduleAutosave(); });
  d.showModal(); await draw(0); how.focus(); return d;
}
/** For the checks, and for whoever wants the film without the window. */
export const Film = { film, run, bare };
