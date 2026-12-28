/* The drawing tools in Pro: what a shape is here, where the buttons are, which old commands they take over. */
import { createDraw } from "./flowcraft-draw.js";
const $ = q => document.querySelector(q), stage = $("#stage"), copy = o => JSON.parse(JSON.stringify(o));
const PLAIN = ["sp1", "sp2", "radius", "corner", "corners", "cr", "sliceOf", "blendOf"], has = v => v && v !== "none" && v !== "transparent";
let slow = 0;

const host = {
  app: "pro", stage, view: () => view, toast: m => toast(m),
  list: () => state.shapes, selected: () => state.shapes.filter(s => sel.has(s.id)), id: () => state.nextId++,
  select(list) { sel = new Set(list.map(s => s.id)); selConn = null; pathEditId = null; },
  vector: s => !nonPathType(s.type), isText: s => s.type === "text",
  subs: s => s.type === "path" ? s.subpaths || [] : null, setSubs(s, p) { if (s.corners && String((s.subpaths || []).map(c => c.pts.length)) !== String(p.map(c => c.pts.length))) delete s.corners; s.subpaths = p; },
  baked: s => s.type === "path" && s.corners ? pathD(s) : null, markup: s => shapePath(s.type, s.w, s.h, s.radius, s),
  toPath(s) { for (const k of PLAIN) delete s[k]; s.type = "path"; s.subpaths = []; s.radius = 0; }, corners0(s) { delete s.corners; },
  clone: copy, words(s, from) { s.text = from ? from.text || "" : ""; if (from && from.name) s.name = from.name; }, group: s => s.grp ?? null, setGroup(s, g) { if (g == null) delete s.grp; else s.grp = g; }, newGroup: () => "g" + state.nextId++,
  filled: s => fxHasGrad(s) || fxHasPattern(s) || !!has(s.fill), noLine(s) { s.stroke = "none"; if (s.strokeType) s.strokeType = "solid"; delete s.widthProfile; if (s.brush) delete s.brush; },
  line(s) {
    if (!has(s.stroke) || !(s.strokeW > 0)) return { width: 0 }; const d = dashArr(s.dash, s.strokeW, s.dashArr), o = { width: s.strokeW, cap: s.cap || "round", join: s.join || "round", miter: s.miter || 4, align: strokeAlignOf(s) };
    if (widthProfileOn(s)) { const S = widthProfileStops(s), w = s.strokeW / 2; o.at = u => { const r = w * widthAt(S, u); return [r, r]; }; } else if (d && d !== "none") o.dash = d.split(/[\s,]+/).map(Number); return o;
  },
  lineToFill(n, s) { n.fill = s.stroke; if (s.strokeType === "gradient" && n.strokeGrad) { n.fillType = "gradient"; n.grad = n.strokeGrad; } else { delete n.fillType; delete n.grad; } delete n.pattern; host.noLine(n); n.strokeW = 0; delete n.strokeGrad; delete n.strokeType; },
  setFill(s, c) { s.fill = c; if (s.fillType) s.fillType = "solid"; }, brushLook(s, keep) { s.fill = D.opt.bcol; if (s.fillType) s.fillType = "solid"; if (!keep) s.stroke = "none"; }, brushColour: () => D.opt.bcol,
  sameFill: (a, b) => !fxHasGrad(a) && !fxHasPattern(a) && String(a.fill).toLowerCase() === String(b.fill).toLowerCase() && (a.opacity ?? 1) === (b.opacity ?? 1),
  widths: s => widthProfileOn(s) ? widthProfileStops(s) : null, setWidths(s, S) { if (!S) { delete s.widthProfile; return; } s.widthProfile = { on: true, stops: S.map(p => ({ t: Math.max(0, Math.min(1, p.t)), w: Math.max(.02, p.w) })) }; },
  scaleLine(s, k) { if (s.strokeW) s.strokeW *= k; if (s.fontSize) s.fontSize *= k; if (s.radius) s.radius *= k; if (s.cr) s.cr *= k; const c = s.corners; for (const l of !c ? [] : Array.isArray(c) ? [c] : Object.values(c)) for (const q of l || []) if (q && q.r) q.r *= k; },
  between(n, a, b, t, mix) { const m = (x, y) => x + (y - x) * t, ga = fxHasGrad(a), gb = fxHasGrad(b); if (ga && gb && a.grad.stops.length === b.grad.stops.length) { n.fillType = "gradient"; n.grad = { ...copy(a.grad), stops: a.grad.stops.map((s, i) => ({ color: mix(s.color, b.grad.stops[i].color, t), pos: m(s.pos, b.grad.stops[i].pos) })) }; if (a.grad.angle != null && b.grad.angle != null) n.grad.angle = m(a.grad.angle, b.grad.angle); } else if (has(a.fill) && has(b.fill) && !ga && !gb) n.fill = mix(a.fill, b.fill, t); if (has(a.stroke) && has(b.stroke)) { n.stroke = mix(a.stroke, b.stroke, t); n.strokeW = m(a.strokeW, b.strokeW); } n.opacity = m(a.opacity ?? 1, b.opacity ?? 1); },
  fresh(cs, filled) { const s = makeShape({ t: "path", w: 10, h: 10, subpaths: [] }, 0, 0); s.fill = filled ? "#DCE6FF" : "none"; s.stroke = "#3B4252"; s.strokeW = 2; s.radius = 0; return s; },
  canGrad: s => !nonPathType(s.type), fillOf: s => has(s.fill) ? s.fill : null,
  push: () => pushHistory(), done() { renderAll(); if (typeof scheduleAutosave === "function") scheduleAutosave(); }, live() { if (!slow) slow = requestAnimationFrame(() => { slow = 0; plain(); }); },
  add(s) { state.shapes.push(s); }, after(s, ...n) { state.shapes.splice(state.shapes.indexOf(s) + 1, 0, ...n); },
  replace(old, news, at) { const ids = new Set(news.map(n => n.id)), gone = new Set(old.map(o => o.id)); let i = state.shapes.indexOf(at || old[0]); if (i < 0) i = state.shapes.length; let k = 0; for (let j = 0; j < i; j++) if (!gone.has(state.shapes[j].id)) k++; state.shapes = state.shapes.filter(s => !gone.has(s.id)); state.shapes.splice(k, 0, ...news); state.conns = state.conns.filter(c => ![c.from.shapeId, c.to.shapeId].some(q => gone.has(q) && !ids.has(q))); },
  textOn(t, p, cs) { const f = window.FCTextPath; if (f) f.attach(t, p, cs); },
  dimension(a, b) { pushHistory(); const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2], L = Math.hypot(b.x - a.x, b.y - a.y), nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, V = FCVector, tick = p => V.poly([[p.x - nx * 7, p.y - ny * 7], [p.x + nx * 7, p.y + ny * 7]], false), s = host.fresh([], false), g = host.newGroup(); D.setGeo(s, [V.poly([[a.x, a.y], [b.x, b.y]], false), tick(a), tick(b)]); s.stroke = "#4A5468"; s.strokeW = 1.4; s.name = "Dimension"; const w = Math.max(46, host.unit(L).length * 8 + 10), t = makeShape({ t: "text", w, h: 20, text: host.unit(L) }, mid[0], mid[1]); let r = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; if (r > 90) r -= 180; if (r <= -90) r += 180; const q = r * Math.PI / 180; t.x = mid[0] + Math.sin(q) * 14 - w / 2; t.y = mid[1] - Math.cos(q) * 14 - 10; t.rot = (r + 360) % 360; t.tAlign = "center"; t.fontSize = 13; t.grp = s.grp = g; state.shapes.push(s, t); host.select([s, t]); host.done(); },
  unit: d => state.page ? `${(d * 25.4 / 96).toFixed(1)} mm` : `${Math.round(d * 10) / 10} px`,
  pan(e) { const x = e.clientX - view.x, y = e.clientY - view.y, mv = q => { view.x = q.clientX - x; view.y = q.clientY - y; applyView(); }, up = () => { removeEventListener("pointermove", mv, true); removeEventListener("pointerup", up, true); renderOverlay(); }; addEventListener("pointermove", mv, true); addEventListener("pointerup", up, true); },
  wheel(e) { e.preventDefault(); svg.dispatchEvent(new WheelEvent("wheel", e)); },
  quiet: () => modalIsOpen() || editorActive || $("#fcModal")?.style.display === "grid" || !!document.querySelector("dialog[open]"),
  keyOK: (id, e) => id !== "corners" && id !== "gradient" || id === "gradient" && sel.size > 0,
  toolChanged(t) { rail(t); if (window.fcSelBar) fcSelBar(); renderOverlay(); },
};
const D = createDraw(host); D.opt.bcol = "#3D6BFF"; window.FC_DRAW = D;

/* ---------- drawing the page again ---------- */
const plain = renderAll; let busy = false;
renderAll = window.renderAll = function () { if (pathEditId != null) { const s = byId(pathEditId); pathEditId = null; if (s) { sel = new Set([s.id]); plain(); if (D.tool !== "points") D.use("points"); return; } } plain(); if (D.tool && !busy) { busy = true; try { D.refresh(); } finally { busy = false; } } };
for (const k of ["undo", "redo"]) { const f = window[k]; window[k] = function () { const keep = [...sel]; f(); if (D.tool || D.dialog) { sel = new Set(keep.filter(i => byId(i))); D.closeDlg(); renderAll(); } }; }

/* ---------- the old commands, by the new tools ---------- */
const pickThem = L => { const q = (L || []).filter(Boolean); if (q.length) { sel = new Set(q.map(s => s.id)); selConn = null; } };
const mode = (name, id) => { window[name] = on => { if (on) { if (D.tool !== id) D.use(id); } else if (D.tool === id) D.use(null); }; };
mode("setPenMode", "pen"); mode("setKnifeMode", "knife"); mode("setScissorsMode", "scissors"); mode("setEraserMode", "eraser"); mode("setShapeBuilderMode", "builder");
const hand = setHandMode; window.setHandMode = on => { if (on && D.tool) D.use(null); hand(on); }; const arrow = setArrowMode; window.setArrowMode = on => { if (on && D.tool) D.use(null); arrow(on); }; const corner = window.cornerToolToggle; window.cornerToolToggle = () => { if (D.tool) D.use(null); corner(); };
window.booleanCombine = (L, op) => { pickThem(L); D.run("combine", op); }; window.cropToTop = L => { pickThem(L); D.run("split", "crop"); }; window.outlineStroke = L => { pickThem(L); D.run("outline"); }; window.compoundPath = L => { pickThem(L); D.run("compound"); }; window.releaseCompound = L => { pickThem(L); D.run("release"); };
window.fcOpenPathFX = t => D.run(t === "roughen" ? "roughen" : "offset");
window.fillEnclosed = L => { const q = (L || []).filter(D.can); if (q.length > 1) { pickThem(q); D.run("combine", "exclude"); } const s = byId([...sel][0]); if (s && !host.filled(s)) { if (q.length < 2) pushHistory(); s.fill = has(s.stroke) ? s.stroke : "#3D6BFF"; renderAll(); } };
window.toggleAnchorEdit = one => { if (!one || !host.vector(one)) { toast(one ? "This object has no outline to edit" : "Select a shape to edit its points"); return false; } if (D.tool === "points") { D.use(null); return false; } sel = new Set([one.id]); D.use("points"); return true; };

/* ---------- the tools at the left ---------- */
const GROUPS = { pen: ["penBtn", ["pen", "curve", "pencil", "brush", "smooth"]], points: ["pointsBtn", ["points"]], builder: ["sbuildBtn", ["builder"]], cut: ["knifeBtn", ["knife", "scissors", "eraser"]], colour: ["gradBtn", ["gradient"]], bend: ["bendBtn", ["warp", "width", "measure"]] }, now = {};
const railEl = $("#rail"), btn = (id, tool, word) => { const b = document.createElement("button"); b.className = "tbtn rt"; b.id = id; b.innerHTML = D.tools[tool].icon + `<span class="rl">${word}</span>`; return b; };
$("#penBtn").after(btn("pointsBtn", "points", "Points")); $("#cornerToolBtn").after(btn("gradBtn", "gradient", "Gradient"), btn("bendBtn", "warp", "Bend")); $("#scissorsBtn").hidden = $("#eraserBtn").hidden = true;
const css = document.createElement("style"); css.textContent = `#rail .rt{position:relative}#rail .rt[hidden]{display:none}#rail .more::after{content:"";position:absolute;right:4px;bottom:4px;border:3px solid transparent;border-right-color:currentColor;border-bottom-color:currentColor;opacity:.55}#fly{position:fixed;z-index:60;display:none;flex-direction:column;gap:2px;padding:6px;border-radius:12px;background:var(--panel);border:1px solid var(--border);box-shadow:0 10px 34px rgba(23,26,33,.2)}#fly.open{display:flex}#fly button{display:flex;align-items:center;gap:9px;height:34px;padding:0 12px 0 9px;border:0;border-radius:8px;background:none;color:inherit;font:600 12.5px Inter,system-ui,sans-serif;cursor:pointer;text-align:left}#fly button:hover{background:var(--accent-soft)}#fly button.on{background:var(--accent-soft);color:var(--accent-2)}#fly svg{width:18px;height:18px;flex:0 0 auto}#fly kbd{margin-left:auto;padding-left:16px;font:500 11px Inter,system-ui,sans-serif;color:var(--ink-3)}`; document.head.append(css);
const fly = document.createElement("div"); fly.id = "fly"; fly.setAttribute("role", "menu"); document.body.append(fly);
for (const [k, [id, list]] of Object.entries(GROUPS)) {
  now[k] = list[0]; const b = $("#" + id); b.dataset.group = k; if (list.length > 1) { b.classList.add("more"); b.setAttribute("aria-haspopup", "menu"); }
  const tip = () => { const t = D.tools[now[k]]; b.title = `${t.name} (${t.key}): ${t.hint}`; b.setAttribute("aria-label", t.name); }; tip(); b._tip = tip;
  b.onclick = () => { const on = list.includes(D.tool); if (list.length > 1) { if (on && fly.classList.contains("open") && fly.dataset.k === k) { shut(); D.use(null); return; } if (!on) D.use(now[k]); open(k, b); } else D.use(on ? null : list[0]); }; b.oncontextmenu = e => { e.preventDefault(); if (list.length > 1) open(k, b); };
}
function open(k, b) { fly.dataset.k = k; fly.innerHTML = GROUPS[k][1].map(t => `<button role="menuitem" data-t="${t}" class="${D.tool === t ? "on" : ""}">${D.tools[t].icon}<span>${D.tools[t].name}</span><kbd>${D.tools[t].key.replace("+", " ")}</kbd></button>`).join(""); fly.classList.add("open"); const r = b.getBoundingClientRect(); fly.style.left = r.right + 6 + "px"; fly.style.top = Math.max(6, Math.min(innerHeight - fly.offsetHeight - 6, r.top)) + "px"; }
const shut = () => fly.classList.remove("open"); fly.onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; if (D.tool !== b.dataset.t) D.use(b.dataset.t); shut(); }; addEventListener("pointerdown", e => { if (!e.target.closest("#fly,#rail")) shut(); }, true); addEventListener("keydown", e => { if (e.key === "Escape") shut(); });
function rail(t) { for (const [k, [id, list]] of Object.entries(GROUPS)) { const b = $("#" + id), on = list.includes(t); if (on) { now[k] = t; b.querySelector("svg").outerHTML = D.tools[t].icon; b.querySelector(".rl").textContent = { warp: "Bend", width: "Width", measure: "Measure", curve: "Curve", smooth: "Smooth", builder: "Build", gradient: "Gradient" }[t] || D.tools[t].name; b._tip(); } b.classList.toggle("active", on); } syncRail(); if (t) $("#selectBtn").classList.remove("active"); }
$("#selectBtn").addEventListener("click", () => { if (D.tool) D.use(null); shut(); });

/* ---------- menus ---------- */
const word = document.createElement("button"); word.className = "tbtn word"; word.dataset.word = "shape"; word.setAttribute("aria-haspopup", "menu"); word.textContent = "Shape"; document.querySelector('[data-word="arrange"]').after(word);
const vec = () => host.selected().filter(D.can), n = k => vec().length >= k, C = (...a) => () => D.run(...a);
const shapeMenu = () => [
  ["Join into one", C("combine", "union"), "", n(2)], ["Cut out of the lowest", C("combine", "subtract"), "", n(2)], ["Cut out of the top one", C("combine", "back"), "", n(2)], ["Only the common part", C("combine", "intersect"), "", n(2)], ["Without the common part", C("combine", "exclude"), "", n(2)], ["Take apart again", C("apart"), "", vec().some(s => s.parts)], 0,
  ["Divide into all pieces", C("split", "divide"), "", n(2)], ["Remove what is hidden", C("split", "trim"), "", n(2)], ["Same, and join equal colours", C("split", "merge"), "", n(2)], ["Crop to the top shape", C("split", "crop"), "", n(2)], 0,
  ["Offset, contours…", C("offset"), "", n(1)], ["Outline the line", C("outline"), "Ctrl+Alt+O", n(1)], ["Round corners…", C("round"), "", n(1)], ["Fewer points…", C("simplify"), "", n(1)], ["Bend…", C("distort"), "", n(1)], ["Roughen…", C("roughen"), "", n(1)], ["Zigzag, waves…", C("zigzag"), "", n(1)], 0,
  ["Join open lines", C("join"), "Ctrl+J", n(1)], ["More points", C("points2"), "", n(1)], ["Smooth all points", C("smooth"), "", n(1)], ["Fill the holes", C("noHoles"), "", n(1)], ["Turn the direction round", C("reverse"), "", n(1)]];
const repeatMenu = () => [["Blend between shapes…", C("blend"), "", n(2)], ["Text on a line", C("text"), "", sel.size > 1], 0, ["Repeat as a grid…", C("grid"), "", sel.size > 0], ["Repeat in a ring…", C("ring"), "", sel.size > 0], ["Repeat along a line…", C("along"), "", sel.size > 1], ["Mirror…", C("mirror"), "", sel.size > 0], ["Scatter…", C("scatter"), "", sel.size > 0]];
/* the order of the words is the order for the arrow keys */
const later = {}; for (const k of Object.keys(WORDS)) { later[k] = WORDS[k]; delete WORDS[k]; } for (const k of Object.keys(later)) { WORDS[k] = later[k]; if (k === "arrange") { WORDS.shape = shapeMenu; const a = WORDS.arrange; WORDS.arrange = () => { const l = a(), i = l.findIndex(q => q && /Lock all/.test(q[0])); return [...l.slice(0, i), ...repeatMenu(), 0, ...l.slice(i)]; }; } }
/* the panel's "path" row and joins also use the exact engine */
window.joinPaths = L => { pickThem(L); D.run("join"); };
renderAll();
