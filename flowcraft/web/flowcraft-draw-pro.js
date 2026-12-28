/* The drawing tools in Pro: what a shape is here, where the buttons are, which old commands they take over. */
import { createDraw, mountTools, shapePanel } from "./flowcraft-draw.js";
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
  dress(s, o) { s.fill = o.fill || "none"; s.stroke = o.stroke || "none"; s.strokeW = o.stroke ? o.width : 1; s.cap = o.cap; s.join = o.join === "bevel" || o.join === "round" ? o.join : "miter"; s.miter = o.miter; if (o.dash) { s.dash = "custom"; s.dashArr = o.dash.map(v => Math.round(v * 100) / 100).join(" "); } s.opacity = o.opacity * (o.fill && !o.stroke ? o.fillA : !o.fill && o.stroke ? o.strokeA : 1); },
  freshText(o) { const s = makeShape({ t: "text", w: 10, h: 10, text: o.text }, 0, 0); s.fontSize = Math.round(o.size * 10) / 10; s.font = o.font; s.tColor = o.color; s.bold = o.weight > 550; s.italic = o.italic; s.opacity = o.opacity; s.tAlign = { middle: "center", end: "right" }[o.anchor] || "left"; return s; },
  freshImage(o) { const s = makeShape({ t: "image", w: o.w, h: o.h, href: o.href }, 0, 0); s.opacity = o.opacity; return s; },
  fresh(cs, filled) { const s = makeShape({ t: "path", w: 10, h: 10, subpaths: [] }, 0, 0); s.fill = filled ? "#DCE6FF" : "none"; s.stroke = "#3B4252"; s.strokeW = 2; s.radius = 0; return s; },
  canGrad: s => !nonPathType(s.type), fillOf: s => has(s.fill) ? s.fill : null,
  hasText: s => !!String(s.text || "").trim() && !["equation", "ml", "frame", "svggroup", "emoji", "table", "chart", "image"].includes(s.type), fromText(n, s) { n.opacity = s.opacity ?? 1; if (s.shadow) n.shadow = s.shadow; },
  textElement(s) { const el = document.createElement("div"); el.style.cssText = `position:fixed;left:0;top:0;width:${s.w}px;height:${s.h}px;opacity:0;pointer-events:none;z-index:-1`; el.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${s.w}" height="${s.h}" style="overflow:visible;display:block">${textMarkup(s)}</svg>`; return { el, off: [0, 0] }; },
  lettersElse: (L, why) => { const n = traceText(L); if (n) toast(`${why}. The letters were traced from the picture instead`); return n; },
  /* every colour of a shape, with the way to change it */
  colours(s, f) { for (const k of ["fill", "stroke", "tColor"]) if (typeof s[k] === "string" && s[k][0] === "#" && (k !== "tColor" || s.text) && !(k === "fill" && s.fillType === "gradient") && !(k === "stroke" && s.strokeType === "gradient")) f(s[k], c => { s[k] = c; }); for (const [t, k] of [["fillType", "grad"], ["strokeType", "strokeGrad"]]) if (s[t] === "gradient" && s[k]) for (const q of [...(s[k].type === "points" ? s[k].pts || [] : s[k].stops || [])]) f(q.color, c => { q.color = c; }); }, pop() { undoStack.pop(); },
  push: () => pushHistory(), done() { renderAll(); if (typeof scheduleAutosave === "function") scheduleAutosave(); }, live() { if (!slow) slow = requestAnimationFrame(() => { slow = 0; plain(); }); },
  add(s) { state.shapes.push(s); }, after(s, ...n) { state.shapes.splice(state.shapes.indexOf(s) + 1, 0, ...n); },
  replace(old, news, at) { const ids = new Set(news.map(n => n.id)), gone = new Set(old.map(o => o.id)); let i = state.shapes.indexOf(at || old[0]); if (i < 0) i = state.shapes.length; let k = 0; for (let j = 0; j < i; j++) if (!gone.has(state.shapes[j].id)) k++; state.shapes = state.shapes.filter(s => !gone.has(s.id)); state.shapes.splice(k, 0, ...news); state.conns = state.conns.filter(c => ![c.from.shapeId, c.to.shapeId].some(q => gone.has(q) && !ids.has(q))); },
  textOn(t, p) { t.onPath = { id: p.id, at: D.raw(p)[0]?.closed ? 0 : t.tAlign === "center" ? 50 : t.tAlign === "right" ? 100 : 0, side: 1, dy: 0 }; const g = p.grp ?? t.grp ?? host.newGroup(); t.grp = p.grp = g; delete t.letterFx; t.flipH = t.flipV = false; host.select([t]); },
  dimension(a, b) { pushHistory(); const mid = [(a.x + b.x) / 2, (a.y + b.y) / 2], L = Math.hypot(b.x - a.x, b.y - a.y), nx = -(b.y - a.y) / L, ny = (b.x - a.x) / L, V = FCVector, tick = p => V.poly([[p.x - nx * 7, p.y - ny * 7], [p.x + nx * 7, p.y + ny * 7]], false), s = host.fresh([], false), g = host.newGroup(); D.setGeo(s, [V.poly([[a.x, a.y], [b.x, b.y]], false), tick(a), tick(b)]); s.stroke = "#4A5468"; s.strokeW = 1.4; s.name = "Dimension"; const w = Math.max(46, host.unit(L).length * 8 + 10), t = makeShape({ t: "text", w, h: 20, text: host.unit(L) }, mid[0], mid[1]); let r = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI; if (r > 90) r -= 180; if (r <= -90) r += 180; const q = r * Math.PI / 180; t.x = mid[0] + Math.sin(q) * 14 - w / 2; t.y = mid[1] - Math.cos(q) * 14 - 10; t.rot = (r + 360) % 360; t.tAlign = "center"; t.fontSize = 13; t.grp = s.grp = g; state.shapes.push(s, t); host.select([s, t]); host.done(); },
  unit: d => state.page ? `${(d * 25.4 / 96).toFixed(1)} mm` : `${Math.round(d * 10) / 10} px`,
  pan(e) { const x = e.clientX - view.x, y = e.clientY - view.y, mv = q => { view.x = q.clientX - x; view.y = q.clientY - y; applyView(); }, up = () => { removeEventListener("pointermove", mv, true); removeEventListener("pointerup", up, true); renderOverlay(); }; addEventListener("pointermove", mv, true); addEventListener("pointerup", up, true); },
  wheel(e) { e.preventDefault(); svg.dispatchEvent(new WheelEvent("wheel", e)); },
  quiet: () => modalIsOpen() || editorActive || $("#fcModal")?.style.display === "grid" || !!document.querySelector("dialog[open]"),
  keyOK: (id, e) => id !== "corners" && id !== "gradient" || id === "gradient" && sel.size > 0,
  toolChanged(t) { document.body.classList.toggle("fcd-on", !!t); rail(t); if (window.fcSelBar) fcSelBar(); renderOverlay(); },
};
const D = createDraw(host); D.opt.bcol = "#3D6BFF"; window.FC_DRAW = D;

/* ---------- drawing the page again ---------- */
const plain = renderAll; let busy = false;
renderAll = window.renderAll = function () { follow(); if (pathEditId != null) { const s = byId(pathEditId); pathEditId = null; if (s) { sel = new Set([s.id]); plain(); if (D.tool !== "points") D.use("points"); return; } } plain(); if (D.tool && !busy) { busy = true; try { D.refresh(); } finally { busy = false; } } };
for (const k of ["undo", "redo"]) { const f = window[k]; window[k] = function () { const keep = [...sel]; f(); if (D.tool || D.dialog) { sel = new Set(keep.filter(i => byId(i))); D.closeDlg(); renderAll(); D.reset(); } }; }

/* ---------- the old commands, by the new tools ---------- */
const pickThem = L => { const q = (L || []).filter(Boolean); if (q.length) { sel = new Set(q.map(s => s.id)); selConn = null; } };
const mode = (name, id) => { window[name] = on => { if (on) { if (D.tool !== id) D.use(id); } else if (D.tool === id) D.use(null); }; };
mode("setPenMode", "pen"); mode("setKnifeMode", "knife"); mode("setScissorsMode", "scissors"); mode("setEraserMode", "eraser"); mode("setShapeBuilderMode", "builder");
const hand = setHandMode; window.setHandMode = on => { if (on && D.tool) D.use(null); hand(on); }; const arrow = setArrowMode; window.setArrowMode = on => { if (on && D.tool) D.use(null); arrow(on); }; const corner = window.cornerToolToggle; window.cornerToolToggle = () => { if (D.tool) D.use(null); corner(); };
window.booleanCombine = (L, op) => { pickThem(L); D.run("combine", op); }; window.cropToTop = L => { pickThem(L); D.run("split", "crop"); }; window.outlineStroke = L => { pickThem(L); D.run("outline"); }; window.compoundPath = L => { pickThem(L); D.run("compound"); }; window.releaseCompound = L => { pickThem(L); D.run("release"); };
window.fcOpenPathFX = t => D.run(t === "roughen" ? "roughen" : "offset");
window.fillEnclosed = L => { const q = (L || []).filter(D.can); if (q.length > 1) { pickThem(q); D.run("combine", "exclude"); } const s = byId([...sel][0]); if (s && !host.filled(s)) { if (q.length < 2) pushHistory(); s.fill = has(s.stroke) ? s.stroke : "#3D6BFF"; renderAll(); } };
window.toggleAnchorEdit = one => { if (!one || !host.vector(one)) { toast(one ? "This object has no outline to edit" : "Select a shape to edit its points"); return false; } if (D.tool === "points") { D.use(null); return false; } sel = new Set([one.id]); D.use("points"); return true; };

const traceText = outlineText; window.outlineText = L => { pickThem(L); D.run("letters"); return 0; };

/* ---------- the tools at the left ---------- */
const btn = (id, tool, name) => { const b = document.createElement("button"); b.className = "tbtn rt"; b.id = id; b.innerHTML = D.tools[tool].icon + `<span class="rl">${name}</span>`; return b; };
$("#penBtn").after(btn("pointsBtn", "points", "Points")); $("#cornerToolBtn").after(btn("gradBtn", "gradient", "Gradient"), btn("bendBtn", "warp", "Bend")); $("#scissorsBtn").hidden = $("#eraserBtn").hidden = true;
const hideCss = document.createElement("style"); hideCss.textContent = "#rail .rt[hidden]{display:none}body.fcd-on #overlay,body.fcd-on #selBar{display:none!important}body.fcd-on #selectBtn{background:none!important;color:inherit!important}#wordMenu{max-height:calc(100vh - 66px);overflow-y:auto}"; document.head.append(hideCss);
const tools = mountTools(D, { pen: [$("#penBtn"), ["pen", "curve", "pencil", "brush", "smooth"]], points: [$("#pointsBtn"), ["points"]], builder: [$("#sbuildBtn"), ["builder"]], cut: [$("#knifeBtn"), ["knife", "scissors", "eraser"]], colour: [$("#gradBtn"), ["gradient"]], bend: [$("#bendBtn"), ["warp", "net", "width", "measure"]] }, { warp: "Bend", width: "Width", curve: "Curve", builder: "Build" });
$("#selectBtn").addEventListener("click", () => { if (D.tool) D.use(null); tools.shut(); });
function rail(t) { tools.show(t); syncRail(); if (t) $("#selectBtn").classList.remove("active"); }

/* ---------- menus ---------- */
const word = document.createElement("button"); word.className = "tbtn word"; word.dataset.word = "shape"; word.setAttribute("aria-haspopup", "menu"); word.textContent = "Shape"; document.querySelector('[data-word="arrange"]').after(word);
const vec = () => host.selected().filter(D.can), n = k => vec().length >= k, C = (...a) => () => D.run(...a);
const shapeMenu = () => [
  ["Join into one", C("combine", "union"), "", n(2)], ["Cut out of the lowest", C("combine", "subtract"), "", n(2)], ["Cut out of the top one", C("combine", "back"), "", n(2)], ["Only the common part", C("combine", "intersect"), "", n(2)], ["Without the common part", C("combine", "exclude"), "", n(2)], ["Put into the lowest shape", putInside, "Ctrl+7", sel.size > 1], ["Take it out", takeOut, "Ctrl+Shift+7", host.selected().some(s => s.inside != null)], 0, ["Take apart again", C("apart"), "", vec().some(s => s.parts)], 0,
  ["Divide into all pieces", C("split", "divide"), "", n(2)], ["Remove what is hidden", C("split", "trim"), "", n(2)], ["Same, and join equal colours", C("split", "merge"), "", n(2)], ["Crop to the top shape", C("split", "crop"), "", n(2)], 0,
  ["Offset, contours…", C("offset"), "", n(1)], ["Outline the line", C("outline"), "Ctrl+Alt+O", n(1)], ["Round corners…", C("round"), "", n(1)], ["Fewer points…", C("simplify"), "", n(1)], ["Bend…", C("distort"), "", n(1)], ["Roughen…", C("roughen"), "", n(1)], ["Zigzag, waves…", C("zigzag"), "", n(1)], ["Recolour…", C("recolour"), "", sel.size > 0], 0,
  ["Join open lines", C("join"), "Ctrl+J", n(1)], ["More points", C("points2"), "", n(1)], ["Smooth all points", C("smooth"), "", n(1)], ["Fill the holes", C("noHoles"), "", n(1)], ["Turn the direction round", C("reverse"), "", n(1)]];
const repeatMenu = () => [["Blend between shapes…", C("blend"), "", n(2)], ["Text on a line", C("text"), "", sel.size > 1], ["Letters into shapes", C("letters"), "Ctrl+Shift+O", host.selected().some(host.hasText)], 0, ["Repeat as a grid…", C("grid"), "", sel.size > 0], ["Repeat in a ring…", C("ring"), "", sel.size > 0], ["Repeat along a line…", C("along"), "", sel.size > 1], ["Mirror…", C("mirror"), "", sel.size > 0], ["Scatter…", C("scatter"), "", sel.size > 0]];
/* the order of the words is the order for the arrow keys */
const later = {}; for (const k of Object.keys(WORDS)) { later[k] = WORDS[k]; delete WORDS[k]; } for (const k of Object.keys(later)) { WORDS[k] = later[k]; if (k === "arrange") { WORDS.shape = shapeMenu; const a = WORDS.arrange; WORDS.arrange = () => { const l = a(), i = l.findIndex(q => q && /Lock all/.test(q[0])); return [...l.slice(0, i), ...repeatMenu(), 0, ...l.slice(i)]; }; } }
/* ---------- text that follows a line; things that show only inside a shape ---------- */
const V = window.FCVector, lines = new Map();
function pathFor(t) {                                         // the line of a text, on the page, beginning where the text needs it
  const o = t.onPath, p = byId(o.id); if (!p || !host.vector(p)) return null; const key = JSON.stringify([o, t.tAlign, p.x, p.y, p.w, p.h, p.rot, p.flipH, p.flipV, p.type, p.subpaths, p.corners, p.radius, p.cr, p.sp1, p.sp2]), c = lines.get(t.id); if (c && c.key === key) return c;
  let k = D.drawn(p)[0]; if (!k) return null; if (o.side < 0) k = V.reverse(k); const at = Math.max(0, Math.min(100, +o.at || 0)) / 100; let start = at; if (k.closed) { const turn = t.tAlign === "center" ? at - .5 : t.tAlign === "right" ? at - 1 : at; k = V.rotateStart(k, ((turn % 1) + 1) % 1); start = t.tAlign === "center" ? .5 : t.tAlign === "right" ? 1 : 0; k = { closed: false, segs: k.segs }; }
  const r = { key, k, start, b: V.box([k]) }; lines.set(t.id, r); return r;
}
const words = textMarkup; textMarkup = window.textMarkup = s => {
  if (!s.onPath || s.type !== "text") return words(s); const g = pathFor(s); if (!g) return words(s); const id = `tp${s.id}`, x = v => escXml(String(v)), d = V.toD(V.transform([g.k], [1, 0, 0, 1, -s.x, -s.y]), 2), a = { center: "middle", right: "end" }[s.tAlign] || "start", dy = -(+s.onPath.dy || 0) + (s.onPath.mid ? s.fontSize * .34 : -s.fontSize * .18);
  return `<path id="${id}" d="${d}" fill="none" stroke="none"/><text font-family="${fontFam(s.font)}" font-size="${s.fontSize}" font-weight="${s.bold ? 700 : 400}" font-style="${s.italic ? "italic" : "normal"}"${s.underline ? ' text-decoration="underline"' : ""}${+s.letterSp ? ` letter-spacing="${+s.letterSp}"` : ""} text-anchor="${a}" fill="${dcol(s.tColor)}"><textPath href="#${id}" startOffset="${g.start * 100}%"><tspan dy="${dy}">${x(String(s.text || "").replace(/\s*\n\s*/g, " "))}</tspan></textPath></text>`;
};
/* its box goes with the line */
const follow = () => { for (const s of state.shapes) if (s.onPath) { const p = byId(s.onPath.id); if (!p) { delete s.onPath; continue; } const g = pathFor(s); if (!g) continue; const m = s.fontSize * 1.3; s.rot = 0; s.x = g.b.x - m; s.y = g.b.y - m; s.w = g.b.w + 2 * m; s.h = g.b.h + 2 * m; } };
const one = shapeMarkup; shapeMarkup = window.shapeMarkup = (s, out) => {
  let m = one(s, out); if (s.onPath && !out) m = m.replace(/<rect x="-[\d.]+" y="-[\d.]+"[^>]*fill="transparent" stroke="none"\/>/, "");
  if (s.inside != null) { const f = byId(s.inside); if (f && f !== s && host.vector(f)) { const id = `in${s.id}`; m = `<g clip-path="url(#${id})"><clipPath id="${id}"><path d="${V.toD(D.geo(f).region, 2)}" clip-rule="evenodd"/></clipPath>${m}</g>`; } }
  return m;
};
const putInside = () => { const L = host.selected().filter(s => !s.locked), f = L.find(D.can); if (L.length < 2 || !f) return toast("Select a shape and what goes into it. The lowest shape is the frame"); pushHistory(); const g = f.grp ?? host.newGroup(); f.grp = g; for (const s of L) if (s !== f) { s.inside = f.id; s.grp = g; } renderAll(); toast("They show only inside the lowest shape now"); };
const takeOut = () => { const L = host.selected().filter(s => s.inside != null); if (!L.length) return toast("Nothing here is inside a shape"); pushHistory(); for (const s of L) delete s.inside; renderAll(); };
const format = renderFormat; renderFormat = window.renderFormat = function () {
  format(); const box = document.getElementById("format") || fmt, L = vec(), t = host.selected().length === 1 ? host.selected()[0] : null; if (!box) return;
  const old = [...box.querySelectorAll(".fsec")].find(s => /^Combine shapes/.test(s.querySelector("h4")?.textContent || "")); if (old) old.hidden = true; const first = box.querySelector(".fsec");
  if (L.length && !D.dialog) { const el = document.createElement("div"); el.className = "fsec"; el.append(shapePanel(D, L, L.length > 1 || host.selected().length > 1 ? `<div class="frow"><button class="stbtn" data-in style="flex:1;justify-content:center" title="Ctrl+7: the lowest shape is the frame, the rest shows only inside it">Put into the lowest shape</button></div>` : "")); el.querySelector("[data-in]")?.addEventListener("click", putInside); first ? first.before(el) : box.append(el); }
  if (host.selected().some(s => s.inside != null)) { const el = document.createElement("div"); el.className = "fsec"; el.innerHTML = `<h4>Inside a shape</h4><div class="frow"><button class="stbtn" style="flex:1;justify-content:center">Take it out</button></div>`; el.querySelector("button").onclick = takeOut; first ? first.before(el) : box.append(el); }
  if (t && t.onPath) {
    const o = t.onPath, el = document.createElement("div"); el.className = "fsec"; el.innerHTML = `<h4>Text on a line</h4><div class="frow"><label>Place</label><input type="range" min="0" max="100" step="0.5" data-tp="at" value="${o.at}"><span class="val">${o.at}%</span></div><div class="frow"><label>Distance</label><input type="range" min="-60" max="60" step="1" data-tp="dy" value="${o.dy || 0}"><span class="val">${o.dy || 0}</span></div><div class="frow"><button class="stbtn" style="flex:1;justify-content:center" data-tpb="side">Other side</button><button class="stbtn" style="flex:1;justify-content:center" data-tpb="mid">${o.mid ? "Above the line" : "On the line"}</button></div><div class="frow"><button class="stbtn" style="flex:1;justify-content:center" data-tpb="off">Take it off the line</button></div>`;
    let first_ = true; el.addEventListener("input", e => { const k = e.target.dataset.tp; if (!k) return; if (first_) { pushHistory(); first_ = false; } o[k] = +e.target.value; e.target.nextElementSibling.textContent = e.target.value + (k === "at" ? "%" : ""); paintShapes(); }); el.addEventListener("change", () => { first_ = true; renderAll(); }); el.addEventListener("click", e => { const k = e.target.closest("[data-tpb]")?.dataset.tpb; if (!k) return; pushHistory(); if (k === "side") o.side = -o.side; else if (k === "mid") o.mid = !o.mid; else { delete t.onPath; t.w = Math.max(80, t.text.length * t.fontSize * .6); t.h = t.fontSize * 1.8; } renderAll(); }); first ? first.before(el) : box.append(el);
  }
};
addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === "Digit7" && !host.quiet()) { e.shiftKey ? takeOut() : putInside(); e.preventDefault(); e.stopImmediatePropagation(); } }, true);
/* the panel's "path" row and joins also use the exact engine */
window.joinPaths = L => { pickThem(L); D.run("join"); };
renderAll();
