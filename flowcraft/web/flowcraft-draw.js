/* FlowCraft Draw: the drawing tools and shape commands of Pro and Poster.
 *
 * Both programs keep a shape the same way (x y w h, turn, mirror, points from 0 to 1),
 * so there is one set of tools. What differs is in a small "host": how to list, change
 * and draw the shapes, where the pointer is, and how to undo.
 *
 *   const D = createDraw(host);  D.use("pen");  D.run("union");
 */
import "./flowcraft-vector.js";
const V = window.FCVector, { abs, min, max, hypot, PI, cos, sin, atan2, round, sqrt } = Math;
const clone = o => o === undefined ? undefined : JSON.parse(JSON.stringify(o));
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

/* ---------- matrices: [a b c d e f] as in SVG ---------- */
export const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
export const inv = m => { const d = m[0] * m[3] - m[1] * m[2] || 1e-12; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
export const ap = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
/* from the shape's own box (0..w, 0..h) to the page */
export function frameOf(s) {
  const a = (s.rot || 0) * PI / 180, c = cos(a), n = sin(a), fx = s.flipH ? -1 : 1, fy = s.flipV ? -1 : 1, cx = s.x + s.w / 2, cy = s.y + s.h / 2;
  return mul([c, n, -n, c, cx, cy], [fx, 0, 0, fy, -fx * s.w / 2, -fy * s.h / 2]);
}
const unitOf = s => mul(frameOf(s), [s.w || 1, 0, 0, s.h || 1, 0, 0]);

/* ---------- gradients ----------
   g.m, when there, is a full frame: the gradient runs from 0 to 1 in it. It lets a colour
   run stay where it was when a shape is cut, and lets it be drawn at any angle and size. */
export function gradM(g) {
  if (Array.isArray(g.m)) return g.m;
  if (g.type === "radial" || g.type === "conic") return [g.type === "conic" ? 1 : 0.75, 0, 0, g.type === "conic" ? 1 : 0.75, (g.cx ?? 50) / 100, (g.cy ?? 50) / 100];
  const a = ((g.angle ?? 90) - 90) * PI / 180, dx = cos(a), dy = sin(a); return [dx, dy, -dy, dx, 0.5 - dx / 2, 0.5 - dy / 2];
}
const GRADS = [["fillType", "grad"], ["strokeType", "strokeGrad"]];

/* ---------- a shape as curves on the page ---------- */
const markupCache = new Map();
function elementsOf(markup) {
  let r = markupCache.get(markup); if (r) return r; r = [];
  const doc = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`, "image/svg+xml"), N = (e, k) => parseFloat(e.getAttribute(k)) || 0;
  for (const e of doc.documentElement.querySelectorAll("path,rect,ellipse,circle,polygon,polyline,line")) {
    if (e.closest("defs,clipPath,mask")) continue;
    let paths = [], t = e.tagName.toLowerCase();
    if (t === "path") paths = V.parseD(e.getAttribute("d"));
    else if (t === "rect") { const x = N(e, "x"), y = N(e, "y"), w = N(e, "width"), h = N(e, "height"); let rx = e.hasAttribute("rx") ? N(e, "rx") : N(e, "ry"), ry = e.hasAttribute("ry") ? N(e, "ry") : rx; rx = min(rx, w / 2); ry = min(ry, h / 2); if (w > 0 && h > 0) paths = rx > 1e-6 && ry > 1e-6 ? V.parseD(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`) : [V.rect(x, y, w, h)]; }
    else if (t === "ellipse" || t === "circle") { const rx = t === "circle" ? N(e, "r") : N(e, "rx"), ry = t === "circle" ? rx : N(e, "ry"); if (rx > 0 && ry > 0) paths = [V.ellipse(N(e, "cx"), N(e, "cy"), rx, ry)]; }
    else if (t === "line") paths = [{ closed: false, segs: [[N(e, "x1"), N(e, "y1"), N(e, "x2"), N(e, "y2")]] }];
    else { const v = (e.getAttribute("points") || "").match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi)?.map(Number) || [], P = []; for (let i = 0; i + 1 < v.length; i += 2) P.push([v[i], v[i + 1]]); if (P.length > 1) paths = [V.poly(P, t === "polygon")]; }
    for (let g = e; g && g !== doc.documentElement; g = g.parentNode) { const m = g.transform?.baseVal?.consolidate?.()?.matrix; if (m) paths = V.transform(paths, [m.a, m.b, m.c, m.d, m.e, m.f]); }
    const own = k => { for (let g = e; g && g.getAttribute; g = g.parentNode) { const v = g.style?.[k] || g.getAttribute(k.replace(/[A-Z]/g, c => "-" + c.toLowerCase())); if (v) return v; } return null; };
    paths = V.clean(paths); if (paths.length) r.push({ paths, rule: own("fillRule") === "evenodd" ? "evenodd" : "nonzero", line: own("fill") === "none" });
  }
  if (markupCache.size > 400) markupCache.clear(); markupCache.set(markup, r); return r;
}
const ptsToContours = (subs, w, h) => (subs || []).filter(p => (p.pts || []).length > 1).map(p => V.fromPts(p.pts, p.closed, (x, y) => [x * w, y * h]));

const CSS = `
#fcdLayer{position:absolute;inset:0;width:100%;height:100%;z-index:6;pointer-events:none;overflow:hidden;touch-action:none}
#fcdLayer.on{pointer-events:auto}#fcdLayer g,#fcdLayer g *{pointer-events:none}
#fcdBar{position:absolute;left:0;right:0;top:0;z-index:30;display:none;align-items:center;gap:9px;min-height:42px;padding:5px 10px 5px 14px;background:var(--panel,#fff);color:var(--ink,#171A21);border-bottom:1px solid var(--border,#E3E6EE);box-shadow:0 2px 10px rgba(23,26,33,.07);font:12.5px/1.3 Inter,system-ui,sans-serif;white-space:nowrap;box-sizing:border-box}
#fcdBar.on{display:flex}#fcdBar b{font-weight:650}#fcdBar .hint{color:var(--ink-3,#6B7385);flex:1 1 60px;min-width:0;overflow:hidden;text-overflow:ellipsis}#fcdBar>*{flex:0 0 auto}#fcdBar .items{display:flex;align-items:center;gap:8px;flex:0 1 auto;min-width:0;overflow-x:auto;scrollbar-width:none}
#fcdBar button,.fcdDlg button,.fcdPop button{height:28px;min-width:28px;padding:0 9px;border:1px solid var(--border,#E3E6EE);border-radius:7px;background:transparent;color:inherit;font:inherit;cursor:pointer}
#fcdBar button:hover,.fcdDlg button:hover,.fcdPop button:hover{background:var(--accent-soft,#EEF3FF)}#fcdBar button.on{background:var(--accent-soft,#EEF3FF);border-color:var(--accent,#3D6BFF);color:var(--accent-2,#2348C7)}
#fcdBar button.main,.fcdDlg button.main{background:var(--accent,#3D6BFF);border-color:transparent;color:#fff}#fcdBar button:disabled{opacity:.4;cursor:default}
#fcdBar label,.fcdDlg label{display:flex;align-items:center;gap:6px;white-space:nowrap}#fcdBar input[type=range]{width:86px}#fcdBar output{min-width:30px;font-variant-numeric:tabular-nums}#fcdBar input[type=color],.fcdDlg input[type=color],.fcdPop input[type=color]{width:30px;height:26px;padding:0;border:1px solid var(--border,#E3E6EE);border-radius:6px;background:none}
#fcdBar select,.fcdDlg select,.fcdPop select{height:28px;border:1px solid var(--border,#E3E6EE);border-radius:7px;background:var(--panel,#fff);color:inherit;font:inherit}#fcdBar i{width:1px;height:18px;background:var(--border,#E3E6EE)}
.fcdDlg{position:absolute;right:14px;top:54px;z-index:40;width:290px;max-width:calc(100% - 28px);max-height:calc(100% - 70px);overflow:auto;padding:14px;border-radius:14px;background:var(--panel,#fff);color:var(--ink,#171A21);border:1px solid var(--border,#E3E6EE);box-shadow:0 14px 44px rgba(23,26,33,.24);font:13px/1.4 Inter,system-ui,sans-serif}
.fcdDlg h4{margin:0 0 10px;font-size:14px}.fcdDlg .row{display:grid;grid-template-columns:88px 1fr 44px;align-items:center;gap:8px;margin:7px 0}.fcdDlg .row input[type=range]{width:100%;min-width:0}.fcdDlg .row output{text-align:right;font-variant-numeric:tabular-nums}.fcdDlg .row select{grid-column:2/4;width:100%}.fcdDlg .row.chk{grid-template-columns:1fr}.fcdDlg p{margin:0 0 8px;color:var(--ink-3,#6B7385);font-size:12px}.fcdDlg .end{display:flex;gap:8px;justify-content:flex-end;margin-top:12px}
.fcdPop{position:absolute;z-index:45;display:flex;gap:7px;align-items:center;padding:7px 9px;border-radius:10px;background:var(--panel,#fff);color:var(--ink,#171A21);border:1px solid var(--border,#E3E6EE);box-shadow:0 8px 26px rgba(23,26,33,.22);font:12px Inter,system-ui,sans-serif}.fcdPop input[type=range]{width:80px}
`;
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

export function createDraw(host) {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
  const layer = document.createElementNS("http://www.w3.org/2000/svg", "svg"); layer.id = "fcdLayer"; const g = document.createElementNS("http://www.w3.org/2000/svg", "g"); layer.append(g);
  const bar = document.createElement("div"); bar.id = "fcdBar"; bar.setAttribute("role", "toolbar"); host.stage.append(layer, bar);
  const say = m => host.toast(m), z = () => host.view().z || 1, P = n => n / z();

  /* ================= shapes ================= */
  const isPath = s => !!host.subs(s);
  /* what the shape covers and its lines, on the page */
  function local(s) {
    const d = host.baked && host.baked(s); if (d) return [{ paths: V.parseD(d), rule: "evenodd" }];
    if (isPath(s)) return [{ paths: ptsToContours(host.subs(s), s.w, s.h), rule: "evenodd" }];
    const m = host.markup(s); return m ? elementsOf(m) : [];
  }
  const can = s => !!s && !s.locked && !s.hidden && host.vector(s);
  function geo(s) {                                           // { region: closed area, lines: open lines }
    const m = frameOf(s), E = local(s), sh = [], lines = [];
    for (const e of E) { const c = V.transform(e.paths, m), closed = c.filter(k => k.closed || (k.segs.length > 1 && !e.line)); for (const k of c) if (!k.closed) lines.push(k); if (closed.length && !e.line) sh.push({ paths: closed.map(k => ({ ...k, closed: true })), rule: e.rule }); }
    const region = !sh.length ? [] : sh.length === 1 && (sh[0].rule === "evenodd" || sh[0].paths.length === 1 && sh[0].paths[0].segs.length < 5) ? closeAll(sh[0].paths) : sh.length === 1 ? V.simplifyRule(sh[0].paths, sh[0].rule) : V.combine(sh, "union");
    return { region: region.filter(c => abs(V.area([c])) > 1e-6), lines };
  }
  const closeAll = cs => cs.map(c => { const f = c.segs[0], l = c.segs[c.segs.length - 1], x = l[l.length - 2], y = l[l.length - 1]; return { closed: true, segs: hypot(x - f[0], y - f[1]) > 1e-9 ? [...c.segs, [x, y, f[0], f[1]]] : c.segs }; });
  /* the outline as it can be edited: raw points, corners not yet rounded */
  const raw = s => isPath(s) ? V.transform(ptsToContours(host.subs(s), s.w, s.h), frameOf(s)) : V.transform(local(s).flatMap(e => e.paths), frameOf(s));
  const drawn = s => V.transform(local(s).flatMap(e => e.paths), frameOf(s));
  /* gives the shape new curves; its turn, mirror, colours and name stay */
  function setGeo(s, cs) {
    cs = V.clean(cs); const f = frameOf(s), L = V.transform(cs, inv(f)), b = V.box(L); if (!b) return false;
    const W = max(b.w, b.w < 1e-6 ? 1 : 1e-3), H = max(b.h, b.h < 1e-6 ? 1 : 1e-3), c = ap(f, b.x + W / 2, b.y + H / 2);
    if (!isPath(s)) host.toPath(s);
    s.w = W; s.h = H; s.x = c[0] - W / 2; s.y = c[1] - H / 2;
    const n = V.transform(L, [1 / W, 0, 0, 1 / H, -b.x / W, -b.y / H]);
    host.setSubs(s, n.map(k => ({ closed: k.closed, pts: V.toPts(k) }))); return true;
  }
  /* a new shape with the look of another. keep: its colour run stays where it was on the page */
  function made(cs, from, keep) {
    const s = host.clone(from); host.toPath(s); s.rot = 0; s.flipH = false; s.flipV = false; s.x = s.y = 0; s.w = s.h = 1; s.id = host.id(); delete s.parts; delete s.cnr;
    if (!setGeo(s, cs)) return null; carry(s, from, keep); return s;
  }
  function carry(s, from, keep) {
    for (const [t, k] of GRADS) if (from[t] === "gradient" && from[k]) {
      const old = clone(from[k]);
      if (keep) s[k] = { ...old, m: mul(inv(unitOf(s)), mul(unitOf(from), gradM(old))) };
      else { if (old.type === "linear" && (from.rot || from.flipH || from.flipV)) { const a = (old.angle ?? 90) * PI / 180, f = frameOf(from), v = [f[0] * sin(a) - f[2] * cos(a), f[1] * sin(a) - f[3] * cos(a)]; old.angle = (atan2(v[0], -v[1]) * 180 / PI + 360) % 360; } delete old.m; s[k] = old; }
    }
  }
  const cut = (s, cs) => { const o = clone(s); host.corners0?.(s); if (!setGeo(s, cs)) return false; carry(s, o, true); return true; };

  const chosen = () => host.selected().filter(can);
  /* a group counts as one shape when it is combined with something else */
  function operands(list) {
    const out = [], by = new Map(); let skipped = 0;
    for (const s of list) { const G = geo(s); if (!G.region.length) { skipped++; continue; } const k = host.group(s); if (k == null || !by.has(k)) { const o = { shapes: [s], sets: [{ paths: G.region }] }; out.push(o); if (k != null) by.set(k, o); } else { const o = by.get(k); o.shapes.push(s); o.sets.push({ paths: G.region }); } }
    const r = out.length === 1 && out[0].shapes.length > 1 ? out[0].shapes.map((s, i) => ({ shapes: [s], sets: [out[0].sets[i]] })) : out;
    return { list: r.map(o => ({ shapes: o.shapes, paths: o.sets.length === 1 ? o.sets[0].paths : V.combine(o.sets, "union") })), skipped };
  }
  /* the shapes a result was made of are kept with it, to take it apart again */
  function remember(s, list, op) { const parts = list.map(clone), size = JSON.stringify(parts).length; if (size < 300000) s.parts = { op, box: [s.x, s.y, s.w, s.h, s.rot || 0], list: parts }; }
  const last = a => a[a.length - 1];
  const names = { union: "Joined into one shape", subtract: "Cut out of the shape below", back: "Cut out of the shape on top", intersect: "Only the common part is left", exclude: "The common part is taken out" };

  const cmd = {
    combine(op) {
      const all = chosen(), { list, skipped } = operands(all);
      if (list.length < 2) return say(all.length < 2 ? "Select two shapes or more" : "Lines without an area cannot be combined. Turn them into shapes first: Outline the line");
      const res = V.combine(list, op); if (!res.length) return say({ intersect: "These shapes have nothing in common", subtract: "Nothing would be left", back: "Nothing would be left" }[op] || "Nothing would be left");
      host.push(); const src = list.flatMap(o => o.shapes), look = op === "subtract" ? list[0].shapes[0] : last(last(list).shapes), base = op === "back" ? last(src) : src[0], s = made(res, look, op === "subtract" || op === "back" || op === "intersect"); s.id = base.id; host.words(s, base); remember(s, src, op); host.replace(src, [s], op === "union" || op === "intersect" || op === "exclude" ? last(src) : base); host.select([s]); host.done(); say(names[op] + (skipped ? `. ${skipped} line${skipped > 1 ? "s" : ""} left out` : ""));
    },
    split(op) {
      const all = chosen(), src = all.map(s => ({ s, paths: geo(s).region })).filter(o => o.paths.length); if (src.length < 2) return say("Select two shapes or more that overlap");
      const kin = i => { const s = src[i].s; return JSON.stringify([s.fill, s.fillType === "gradient" ? s.grad : 0]); }, R = V.pathfinder(src, op, { kin }); if (!R.length) return say(op === "crop" ? "Nothing lies under the shape on top" : "Nothing to split");
      host.push(); const out = R.map(r => made(r.paths, src[r.from].s, true)).filter(Boolean); for (const s of out) { host.words(s, null); host.setGroup(s, null); if (op === "trim" || op === "merge" || op === "crop") host.noLine(s); } host.replace(src.map(o => o.s), out, last(src).s); host.select(out); host.done(); say(op === "divide" ? `Divided into ${out.length} pieces` : op === "crop" ? `Cropped: ${out.length} piece${out.length > 1 ? "s" : ""}` : `${out.length} pieces, nothing hidden is left`);
    },
    apart() {
      const L = chosen().filter(s => s.parts); if (!L.length) return say("Only a shape that was combined can be taken apart"); host.push(); const got = [];
      for (const s of L) { const b = s.parts.box, was = { x: b[0], y: b[1], w: b[2], h: b[3], rot: b[4] }, m = mul(unitOf(s), inv(unitOf(was))), parts = s.parts.list.map(clone); for (const p of parts) { p.id = host.id(); if (max(...[[1, 0, 0, 1, 0, 0]].map(i => max(...i.map((v, k) => abs(v - m[k]))))) > 1e-6) moveBy(p, m); } host.replace([s], parts, s); got.push(...parts); }
      host.select(got); host.done(); say("Taken apart");
    },
    outline() {
      const L = chosen().filter(s => host.line(s).width > 0); if (!L.length) return say("Select a shape with a line"); host.push(); const sel = [];
      for (const s of L) { const l = host.line(s), in_ = l.align === "inside" || l.align === "outside"; let cs = V.outline(drawn(s), in_ ? { ...l, width: l.width * 2 } : l); if (in_) cs = V.combine(l.align === "inside" ? [{ paths: cs }, { paths: geo(s).region }] : [{ paths: cs }, { paths: geo(s).region }], l.align === "inside" ? "intersect" : "subtract"); if (!cs.length) continue; const n = made(cs, s); host.words(n, null); host.lineToFill(n, s); n.id = host.id(); if (host.filled(s)) { host.noLine(s); const k = host.group(s) ?? host.newGroup(); host.setGroup(s, k); host.setGroup(n, k); host.after(s, n); sel.push(s, n); } else { n.id = s.id; host.replace([s], [n], s); sel.push(n); } }
      host.select(sel); host.done(); say("The line is a shape now");
    },
    simplify: () => dialog("Fewer points", "Takes points away and keeps the drawing.", [["Strength", "tol", 0.1, 20, 1.5, 0.1], ["Corners from", "corner", 5, 90, 25, 1, "°"]], (s, v) => V.neat(raw(s), v.tol, v.corner), { note: (a, b) => `${a} points become ${b}` }),
    offset: () => dialog("Offset", "Bigger or smaller by the same distance all round.", [["Distance", "d", -80, 80, 10, 0.5], ["Corners", "join", { miter: "Sharp", round: "Round", bevel: "Cut" }, "miter"], ["Copies", "n", 1, 12, 1, 1], ["Keep the shape", "keep", true]], (s, v) => null, { many(s, v) { const G = geo(s), out = []; for (let i = 1; i <= v.n; i++) { const c = V.offset(G.region, v.d * i, { join: v.join }); if (c.length) out.push(c); } return { keep: v.keep, back: v.d > 0, sets: out }; }, need: s => geo(s).region.length }),
    round: () => dialog("Round corners", "Every sharp corner of the selection.", [["Radius", "r", 0, 200, 16, 0.5], ["Kind", "kind", { round: "Round", cut: "Cut", bite: "Inward" }, "round"]], (s, v) => V.roundCorners(raw(s), v.r, v.kind)),
    roughen: () => dialog("Roughen", "Like paper torn by hand.", [["Amount", "a", 0.5, 40, 5, 0.5], ["Detail", "d", 3, 80, 16, 1], ["Soft", "soft", false], ["Other result", "seed", 1, 50, 1, 1]], (s, v) => rough(raw(s), v.a, v.d, v.seed, v.soft)),
    zigzag: () => dialog("Zigzag and waves", "Even teeth along the outline.", [["Height", "a", 1, 60, 8, 0.5], ["Width", "d", 4, 120, 24, 1], ["Waves", "soft", false]], (s, v) => zigzag(raw(s), v.a, v.d, v.soft)),
    distort: () => dialog("Bend", "Bends the whole selection together.", [["Kind", "k", { arc: "Arc", arch: "Arch", bulge: "Bulge", flag: "Flag", wave: "Wave", fish: "Fish", rise: "Rise", inflate: "Inflate", squeeze: "Squeeze", twist: "Twist", persp: "Perspective" }, "arc"], ["Amount", "a", -100, 100, 40, 1, "%"], ["Upright", "v", false]], (s, v, B) => V.neat(V.deform(raw(s), bend(v.k, v.a / 100, v.v, B), 0.05), 0.1)),
    smooth() { edit("Smoothed", c => { const n = c.segs.length * 2; return smoothAll(c, 1); }); },
    points2() { edit("Points added", c => ({ closed: c.closed, segs: c.segs.flatMap(s => [V.sub(s, 0, .5), V.sub(s, .5, 1)]) })); },
    reverse() { edit("Direction turned round", V.reverse); },
    noHoles() { const L = chosen(); let n = 0; const J = L.map(s => { const cs = raw(s), k = cs.filter((c, i) => !c.closed || !cs.some((d, j) => j !== i && d.closed && abs(V.area([d])) > abs(V.area([c])) && V.contains([d], c.segs[0][0], c.segs[0][1]))); n += cs.length - k.length; return [s, k]; }); if (!n) return say("No holes in the selection"); host.push(); for (const [s, k] of J) cut(s, k); host.done(); say(`${n} hole${n > 1 ? "s" : ""} filled`); },
    compound() { const L = chosen(); if (L.length < 2) return say("Select two shapes or more"); host.push(); const s = made(L.flatMap(raw), L[0]); s.id = L[0].id; host.words(s, L[0]); remember(s, L, "compound"); host.replace(L, [s], L[0]); host.select([s]); host.done(); say("One shape now: where they overlap is a hole"); },
    release() {
      const L = chosen().filter(s => raw(s).length > 1); if (!L.length) return say("This shape has one part only"); host.push(); const got = [];
      for (const s of L) { const cs = raw(s), parts = islands(cs).map((k, i) => { const n = made(k, s, true); if (!i) { n.id = s.id; host.words(n, s); } else host.words(n, null); return n; }); host.replace([s], parts, s); got.push(...parts); } host.select(got); host.done(); say(`${got.length} shapes`);
    },
    join() {
      const L = chosen(), ends = L.flatMap(s => raw(s).filter(c => !c.closed).map(c => ({ s, c }))); if (!ends.length) return say("Select open lines to join their ends"); const cs = joinLines(ends.map(e => e.c), P(6)); const src = [...new Set(ends.map(e => e.s))]; host.push(); const s = made([...cs, ...src.flatMap(k => raw(k).filter(c => c.closed))], src[0]); s.id = src[0].id; host.words(s, src[0]); host.replace(src, [s], src[0]); host.select([s]); host.done(); say(cs.every(c => c.closed) ? "Joined and closed" : "Joined");
    },
    grid: () => copies("grid"), ring: () => copies("ring"), mirror: () => copies("mirror"), along: () => copies("along"), scatter: () => copies("scatter"),
    blend: () => blendUp(),
    /* words become shapes: one for each letter, or for each line when there are many */
    async letters() {
      const L = chosen0().filter(s => host.hasText(s)); if (!L.length) return say("Select a text"); const jobs = []; const { lettersOf } = await import("./flowcraft-letters.js"); let sad = "";
      for (const s of L) { const { el, off } = host.textElement(s); document.body.append(el); try { const G = await lettersOf(el); if (G.length) jobs.push([s, G, off]); } catch (e) { sad = e.message; console.warn(e); } finally { el.remove(); } }
      if (!jobs.length) return host.lettersElse ? host.lettersElse(L, sad) : say(sad || "There are no letters here"); host.push(); const got = []; const css = c => { const m = /rgba?\(([^)]+)\)/.exec(c); return m ? "#" + m[1].split(/[\s,/]+/).slice(0, 3).map(v => (+v | 0).toString(16).padStart(2, "0")).join("") : c; };
      for (const [s, G, off] of jobs) { const m = mul(frameOf(s), [1, 0, 0, 1, off[0], off[1]]), by = new Map(); G.forEach((q, i) => { const k = G.length > 60 ? "l" + q.line : i; (by.get(k) || by.set(k, []).get(k)).push(q); }); const news = [...by.values()].map(l => { const cs = V.transform(l.flatMap(q => q.paths), m), n = host.fresh(cs, true); if (!setGeo(n, cs)) return null; host.noLine(n); host.setFill(n, css(l[0].color)); host.fromText(n, s); n.name = l.map(q => q.text).join("").slice(0, 30) || "Letter"; return n; }).filter(Boolean); if (news.length > 1) { const g = host.newGroup(); news.forEach(n => host.setGroup(n, g)); } else if (host.group(s) != null) news.forEach(n => host.setGroup(n, host.group(s))); if (host.isText(s)) host.replace([s], news, s); else { host.words(s, null); host.after(s, ...news); } got.push(...news); }
      host.select(got); host.done(); say(`${got.length} shape${got.length > 1 ? "s" : ""} from the letters${sad ? ". " + sad : ""}`); return got.length;
    },
    text: () => textOn(), recolour: () => recolour(),
  };
  const edit = (word, f) => { const L = chosen(); if (!L.length) return say("Select a shape first"); host.push(); for (const s of L) setGeo(s, raw(s).map(f)); host.done(); say(word); };
  /* moves a whole shape by any even change (shift, turn, size, mirror); others are baked into the points */
  function moveBy(s, m) {
    const f = mul(m, frameOf(s)), sx = hypot(f[0], f[1]), sy = hypot(f[2], f[3]), skew = abs(f[0] * f[2] + f[1] * f[3]) > 1e-6 * sx * sy;
    if (skew && isPath(s)) { setGeo(s, V.transform(raw(s), m)); return s; }
    const det = f[0] * f[3] - f[1] * f[2], c = ap(f, s.w / 2, s.h / 2), fx = s.flipH ? -1 : 1; let a = atan2(f[1] * fx, f[0] * fx); s.flipV = det * fx < 0; const k = sqrt(sx * sy); s.w *= sx; s.h *= sy; s.x = c[0] - s.w / 2; s.y = c[1] - s.h / 2; s.rot = ((a * 180 / PI) % 360 + 360) % 360; if (abs(s.rot - 360) < 1e-9) s.rot = 0; if (abs(k - 1) > 1e-6) host.scaleLine(s, k); return s;
  }
  const islands = cs => { const A = cs.map(c => abs(V.area([c]))), up = cs.map((c, i) => { let b = -1; if (!c.closed) return b; cs.forEach((d, j) => { if (i !== j && d.closed && A[j] > A[i] && V.contains([d], c.segs[0][0], c.segs[0][1]) && (b < 0 || A[j] < A[b])) b = j; }); return b; }), deep = i => up[i] < 0 ? 0 : 1 + deep(up[i]), out = new Map(); cs.forEach((c, i) => { if (deep(i) % 2 === 0) out.set(i, [c]); }); cs.forEach((c, i) => { if (deep(i) % 2) out.get(up[i]).push(c); }); return [...out.values()]; };
  function joinLines(cs, eps) {
    cs = cs.map(c => ({ closed: false, segs: c.segs.map(s => s.slice()) })); const A = c => c.segs[0], E = c => last(c.segs), dist = (x1, y1, x2, y2) => hypot(x1 - x2, y1 - y2), ex = s => s[s.length - 2], ey = s => s[s.length - 1];
    while (cs.length > 1) { let b = null; for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) for (const [p, q] of [[0, 0], [0, 1], [1, 0], [1, 1]]) { const u = p ? E(cs[i]) : A(cs[i]), v = q ? E(cs[j]) : A(cs[j]), d = dist(p ? ex(u) : u[0], p ? ey(u) : u[1], q ? ex(v) : v[0], q ? ey(v) : v[1]); if (!b || d < b[0]) b = [d, i, j, p, q]; }
      let [d, i, j, p, q] = b, x = cs[i], y = cs[j]; if (!p) x = V.reverse(x); if (q) y = V.reverse(y); const e = last(x.segs), f = y.segs[0]; if (d <= eps) { const mx = (ex(e) + f[0]) / 2, my = (ey(e) + f[1]) / 2; e[e.length - 2] = mx; e[e.length - 1] = my; f[0] = mx; f[1] = my; } else x.segs.push([ex(e), ey(e), f[0], f[1]]); cs.splice(j, 1); cs[i] = { closed: false, segs: [...x.segs, ...y.segs] }; }
    const c = cs[0], a = A(c), e = E(c), d = dist(ex(e), ey(e), a[0], a[1]); if (c.segs.length > 1 && (d <= eps || cs.solo)) { if (d > 1e-9) { e[e.length - 2] = a[0]; e[e.length - 1] = a[1]; } c.closed = true; } return cs;
  }
  function rnd(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
  const evenly = (c, d) => { const L = V.length([c]), n = max(c.closed ? 3 : 1, round(L / d)); return V.resample(c, n).slice(0, c.closed ? n : n + 1); };
  const polyline = (Q, closed, soft) => soft ? V.through(Q.map(p => ({ x: p[0], y: p[1] })), closed) : V.poly(Q, closed);
  function rough(cs, a, d, seed, soft) { const r = rnd(seed + 7); return cs.map(c => { const cor = c.segs.map(s => [s[0], s[1]]), Q = []; c.segs.forEach(s => { const L = V.segLen(s), n = max(1, round(L / d)); for (let i = 0; i < n; i++) Q.push(V.at(s, V.tAtLen(s, L * i / n, L))); }); if (!c.closed) { const s = last(c.segs); Q.push([s[s.length - 2], s[s.length - 1]]); } return polyline(Q.map(p => [p[0] + (r() * 2 - 1) * a, p[1] + (r() * 2 - 1) * a]), c.closed, soft); }); }
  function zigzag(cs, a, d, soft) { return cs.map(c => { const L = V.length([c]); let n = max(4, round(L / d * 2)); if (c.closed && n % 2) n++; const S = V.sampler(c.segs), Q = []; for (let i = 0; i < n + (c.closed ? 0 : 1); i++) { const u = i / n, p = S.at(u), t = S.dir(u), k = i % 2 ? a / 2 : -a / 2; Q.push([p[0] + t[1] * k, p[1] - t[0] * k]); } return polyline(Q, c.closed, soft); }); }
  const smoothAll = (c, k) => { const Q = c.segs.map(s => ({ x: s[0], y: s[1] })); if (!c.closed) { const s = last(c.segs); Q.push({ x: s[s.length - 2], y: s[s.length - 1] }); } if (Q.length < 3) return c; return V.through(Q, c.closed); };
  /* bends of the plane, in the box B; u and v run from -1 to 1 */
  function bend(k, a, upright, B) {
    const cx = B.x + B.w / 2, cy = B.y + B.h / 2, W = max(B.w, 1) / 2, H = max(B.h, 1) / 2;
    const f = (u, v, W, H) => {
      switch (k) {
        case "arc": { const t = a * PI * 0.9; if (abs(t) < 1e-4) return [u * W, v * H]; const R = W * 2 / t, w = u * t / 2, r = R - v * H; return [r * sin(w), R - r * cos(w) - 0]; }
        case "arch": return [u * W, v * H - a * H * 1.2 * (1 - u * u)];
        case "bulge": return [u * W, v * H * (1 + a * (1 - u * u))];
        case "flag": return [u * W, v * H + a * H * 0.7 * sin(u * PI)];
        case "wave": return [u * W + a * W * 0.08 * sin(v * PI), v * H + a * H * 0.45 * sin(u * 2 * PI)];
        case "fish": return [u * W, v * H * (1 + a * 0.9 * sin(u * PI))];
        case "rise": { const t = (u + 1) / 2; return [u * W, v * H - a * H * 1.4 * t * t * (3 - 2 * t)]; }
        case "inflate": return [u * W * (1 + a * 0.35 * (1 - v * v)), v * H * (1 + a * 0.6 * (1 - u * u))];
        case "squeeze": return [u * W * (1 - a * 0.5 * (1 - v * v)), v * H];
        case "twist": { const r = min(1.5, hypot(u, v)), t = a * PI * max(0, 1 - r / 1.5), x = u * W, y = v * H; return [x * cos(t) - y * sin(t), x * sin(t) + y * cos(t)]; }
        case "persp": { const s = 1 + a * v * 0.75; return [u * W * s, v * H]; }
      } return [u * W, v * H];
    };
    return (x, y) => { const p = upright ? f((y - cy) / H, (x - cx) / W, H, W) : f((x - cx) / W, (y - cy) / H, W, H); return upright ? [cx + p[1], cy + p[0]] : [cx + p[0], cy + p[1]]; };
  }

  /* ---------- a window with sliders and a live preview ---------- */
  let dlg = null;
  function dialog(title, text, fields, f, o = {}) {
    closeDlg(); const L = (o.list || chosen()).filter(s => !o.need || o.need(s)); if (!L.length) return say("Select a shape first"); use(null);
    const v = {}, el = document.createElement("div"); el.className = "fcdDlg"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", title);
    const lim = V.box(L.flatMap(raw)) || { x: 0, y: 0, w: 1, h: 1 };
    el.innerHTML = `<h4>${esc(title)}</h4><p>${esc(text)}</p>` + fields.map(([n, k, a, b, c, s, unit]) => typeof a === "boolean" ? `<div class="row chk"><label><input type="checkbox" data-k="${k}" ${a ? "checked" : ""}> ${esc(n)}</label></div>` : typeof a === "object" ? `<div class="row"><span>${esc(n)}</span><select data-k="${k}" aria-label="${esc(n)}">${Object.entries(a).map(([q, w]) => `<option value="${q}" ${q === b ? "selected" : ""}>${esc(w)}</option>`).join("")}</select></div>` : `<div class="row"><span>${esc(n)}</span><input type="range" data-k="${k}" data-u="${unit || ""}" min="${a}" max="${b}" step="${s}" value="${c}" aria-label="${esc(n)}"><output></output></div>`).join("") + `<p class="note"></p><div class="end"><button data-x>Cancel</button><button class="main" data-ok>Apply</button></div>`;
    const read = () => { for (const i of el.querySelectorAll("[data-k]")) v[i.dataset.k] = i.type === "checkbox" ? i.checked : i.type === "range" ? +i.value : i.value; for (const i of el.querySelectorAll("input[type=range]")) i.nextElementSibling.textContent = (+i.value) + i.dataset.u; };
    const count = cs => cs.reduce((n, c) => n + c.segs.length, 0); let res = [], timer = 0;
    const go = () => { timer = 0; read(); res = L.map(s => { try { return o.many ? o.many(s, v, lim) : { keep: false, sets: [f(s, v, lim)] }; } catch (e) { console.warn(e); return null; } }); if (o.note) el.querySelector(".note").textContent = o.note(L.reduce((n, s) => n + count(raw(s)), 0), res.reduce((n, r) => n + (r ? count(r.sets[0] || []) : 0), 0)); paint(); };
    el.addEventListener("input", () => { read(); if (!timer) timer = requestAnimationFrame(go); });
    el.querySelector("[data-x]").onclick = () => closeDlg(); el.querySelector("[data-ok]").onclick = () => {
      if (timer) { cancelAnimationFrame(timer); go(); } if (!res.some(r => r && r.sets.some(c => c.length))) return say("Nothing would be left"); host.push(); const sel = [];
      L.forEach((s, i) => { const r = res[i]; if (!r || !r.sets.some(c => c.length)) { if (!r) sel.push(s); return; } if (o.apply) { sel.push(...o.apply(s, r, v)); return; } const news = r.sets.filter(c => c.length); if (!r.keep && news.length === 1 && !o.many) { setGeo(s, news[0]); delete s.parts; sel.push(s); return; } const made_ = news.map(c => { const n = made(c, s); host.words(n, null); n.id = host.id(); return n; }); if (r.back) made_.reverse(); if (!r.keep) { const k = r.back ? last(made_) : made_[0]; k.id = s.id; host.words(k, s); host.replace([s], made_, s); sel.push(...made_); } else { host.replace([s], r.back ? [...made_, s] : [s, ...made_], s); sel.push(...made_, s); } });
      closeDlg(); host.select(sel); host.done(); say(title + ": done");
    };
    el.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") closeDlg(); else if (e.key === "Enter" && e.target.tagName !== "BUTTON") el.querySelector("[data-ok]").click(); });
    dlg = { el, L, preview: () => res.map((r, i) => r ? r.sets.map(c => `<path d="${V.toD(c, 2)}" fill="#3D6BFF" fill-opacity=".14" fill-rule="evenodd" stroke="#3D6BFF" stroke-width="${P(1.6)}"/>`).join("") : "").join("") + (o.extra ? o.extra(v) : "") }; host.stage.append(el); go(); el.querySelector("input,select")?.focus({ preventScroll: true }); watch();
  }
  function closeDlg() { if (!dlg) return; if (dlg.shut) { dlg.shut(true); return; } dlg.el.remove(); dlg = null; paint(); }

  /* ---------- copies ---------- */
  function copies(kind) {
    const L = chosen0(); if (!L.length) return say("Select something first"); const B = V.box(L.flatMap(s => boxLine(s))) || { x: 0, y: 0, w: 10, h: 10 }, cx = B.x + B.w / 2, cy = B.y + B.h / 2; let path = null, body = L;
    if (kind === "along") { const p = L.filter(s => can(s) && host.vector(s)).sort((a, b) => V.length(raw(b)) - V.length(raw(a)))[0]; if (L.length < 2 || !p) return say("Select an object and a line. The copies follow the longest line"); path = p; body = L.filter(s => s !== p); }
    const b = V.box(body.flatMap(boxLine)), mx = b.x + b.w / 2, my = b.y + b.h / 2, T = (x, y) => [1, 0, 0, 1, x, y], turn = (a, x, y) => mul(mul(T(x, y), [cos(a), sin(a), -sin(a), cos(a), 0, 0]), T(-x, -y)), size = (k, x, y) => mul(mul(T(x, y), [k, 0, 0, k, 0, 0]), T(-x, -y));
    const F = { grid: ["Repeat as a grid", "", [["Columns", "c", 1, 20, 4, 1], ["Rows", "r", 1, 20, 3, 1], ["Gap across", "gx", -50, 200, 12, 1], ["Gap down", "gy", -50, 200, 12, 1], ["Shift every second row", "brick", false]], v => { const o = []; for (let r = 0; r < v.r; r++) for (let c = 0; c < v.c; c++) if (r || c) o.push(T(c * (b.w + v.gx) + (v.brick && r % 2 ? (b.w + v.gx) / 2 : 0), r * (b.h + v.gy))); return o; }],
      ring: ["Repeat in a ring", "", [["Copies", "n", 2, 72, 8, 1], ["Radius", "r", 0, 600, round(max(b.w, b.h) * 1.4), 1], ["Turn with the ring", "t", true], ["Part of the ring", "p", 10, 360, 360, 1, "°"]], v => { const o = [], cxx = mx, cyy = my + v.r; for (let i = 1; i < v.n; i++) { const a = v.p * PI / 180 * i / (v.p >= 359.5 ? v.n : v.n - 1 || 1), m = turn(a, cxx, cyy); if (v.t) o.push(m); else { const p = ap(m, mx, my); o.push(T(p[0] - mx, p[1] - my)); } } return o; }],
      mirror: ["Mirror", "", [["Side", "s", { right: "To the right", left: "To the left", down: "Down", up: "Up" }, "right"], ["Gap", "g", -100, 300, 0, 1], ["Join the halves", "j", false]], v => { const x = v.s === "right" ? b.x + b.w + v.g / 2 : b.x - v.g / 2, y = v.s === "down" ? b.y + b.h + v.g / 2 : b.y - v.g / 2; return [v.s === "right" || v.s === "left" ? [-1, 0, 0, 1, 2 * x, 0] : [1, 0, 0, -1, 0, 2 * y]]; }],
      along: ["Repeat along a line", "", [["Copies", "n", 2, 100, 10, 1], ["Turn with the line", "t", true], ["Keep the line", "k", true], ["From", "a", 0, 100, 0, 1, "%"], ["To", "b", 0, 100, 100, 1, "%"]], v => { const w = V.walker(raw(path)), closed = raw(path).every(c => c.closed) && v.b - v.a >= 100, o = []; for (let i = 0; i < v.n; i++) { const p = w.at(w.total * (v.a + (v.b - v.a) * i / (closed ? v.n : v.n - 1)) / 100); let m = T(p.x - mx, p.y - my); if (v.t) m = mul(turn(p.a, p.x, p.y), m); o.push(m); } return o; }],
      scatter: ["Scatter", "", [["Copies", "n", 1, 200, 24, 1], ["Width", "w", 20, 2000, round(max(200, b.w * 5)), 5], ["Height", "h", 20, 2000, round(max(150, b.h * 5)), 5], ["Turn", "t", 0, 180, 30, 1, "°"], ["Sizes", "s", 0, 95, 30, 1, "%"], ["Keep apart", "far", true], ["Other result", "seed", 1, 99, 1, 1]], v => { const r = rnd(v.seed), o = [], Q = [], R = hypot(b.w, b.h) / 2; for (let i = 0; i < v.n; i++) { let x, y, k = 1 - r() * v.s / 100, n = 0; do { x = mx + (r() - .5) * v.w; y = my + (r() - .5) * v.h; } while (v.far && ++n < 60 && Q.some(q => hypot(q[0] - x, q[1] - y) < (q[2] + k) * R * 0.8)); if (n >= 60) continue; Q.push([x, y, k]); o.push(mul(T(x - mx, y - my), mul(turn((r() * 2 - 1) * v.t * PI / 180, mx, my), size(k, mx, my)))); } return o; }] }[kind];
    let ms = [];
    dialog(F[0], { along: "The copies follow the line.", mirror: "A mirrored copy beside it." }[kind] || "The copies stay ordinary objects.", F[2], () => [], { list: body, many: (s, v) => { ms = F[3](v).slice(0, 600); return { sets: [boxLine(s, true)] }; }, extra: () => body.map(s => { const d = V.toD(boxLine(s, true), 1); return ms.map(m => `<path d="${d}" transform="matrix(${m.join(" ")})" fill="#3D6BFF" fill-opacity=".14" fill-rule="evenodd" stroke="#3D6BFF" stroke-width="${P(1.2)}"/>`).join(""); }).join(""), apply(s, r, v) {
      const out = []; if (s !== body[0]) return out; const groups = new Map(), all = []; ms.forEach((m, i) => { for (const q of body) { const n = host.clone(q); n.id = host.id(); const k = host.group(q); if (k != null || body.length > 1) { const key = (k ?? "x") + "/" + i; if (!groups.has(key)) groups.set(key, host.newGroup()); host.setGroup(n, groups.get(key)); } moveBy(n, m); all.push(n); } });
      const top = last(body); host.after(top, ...all); if (kind === "along") { host.replace(body, [], body[0]); if (!v.k) host.replace([path], [], path); }
      if (kind === "mirror" && v.j && body.every(can) && all.every(can)) { const set = [...body, ...all], c = V.combine(set.map(q => ({ paths: geo(q).region })).filter(q => q.paths.length), "union"); if (c.length) { const n = made(c, body[0]); n.id = body[0].id; host.words(n, body[0]); host.replace(set, [n], body[0]); return [n]; } }
      return kind === "along" ? all : [...body, ...all];
    } });
  }
  const chosen0 = () => host.selected().filter(s => !s.locked && !s.hidden);
  const boxLine = (s, real) => real && host.vector(s) ? drawn(s) : V.transform([V.rect(0, 0, s.w, s.h)], frameOf(s));

  /* ---------- steps between two shapes ---------- */
  function hex(c) { const m = /^#?([0-9a-f]{3,8})$/i.exec(String(c || "").trim()); if (!m) return null; let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(""); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); }
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, gam = v => round(255 * max(0, min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
  const ok = c => { const [r, g, b] = c.map(lin), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b); return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; };
  const unok = ([L, a, b]) => { const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(gam); };
  const mix = (a, b, t) => { const p = hex(a), q = hex(b); if (!p || !q) return t < .5 ? a : b; const u = ok(p), v = ok(q); return "#" + unok(u.map((x, i) => x + (v[i] - x) * t)).map(x => x.toString(16).padStart(2, "0")).join(""); };
  function blendUp() {
    const L = chosen(); if (L.length < 2) return say("Select two shapes or more: the steps go from one to the next"); const G = L.map(s => { const g = geo(s); return host.filled(s) && g.region.length ? g.region : drawn(s); });
    let sets = []; dialog("Blend", "Builds the shapes in between.", [["Steps", "n", 1, 60, 6, 1], ["Speed", "e", { even: "Even", in: "Slow start", out: "Slow end", both: "Slow at both ends" }, "even"], ["In one group", "g", true]], () => [], { list: L, many(s, v) { if (s !== L[0]) return { sets: [G[L.indexOf(s)]] }; sets = []; const E = { even: t => t, in: t => t * t, out: t => 1 - (1 - t) ** 2, both: t => t * t * (3 - 2 * t) }[v.e]; for (let i = 0; i + 1 < L.length; i++) for (let k = 1; k <= v.n; k++) { const t = E(k / (v.n + 1)); sets.push([V.blend(G[i], G[i + 1], t), i, t]); } return { sets: [G[0]] }; }, extra: () => sets.map(([c]) => `<path d="${V.toD(c, 1)}" fill="#3D6BFF" fill-opacity=".08" fill-rule="evenodd" stroke="#3D6BFF" stroke-width="${P(1.1)}"/>`).join(""), apply(s, r, v) {
      if (s !== L[0]) return []; const all = [], k = v.g ? host.newGroup() : null; L.forEach((q, i) => { all.push(q); for (const [c, j, t] of sets) if (j === i) { const n = made(c, t < .5 ? q : L[i + 1]); n.id = host.id(); host.words(n, null); host.between(n, q, L[i + 1], t, mix); all.push(n); } }); if (v.g) all.forEach(q => host.setGroup(q, k)); host.replace(L, all, last(L)); return all;
    } });
  }

  /* ---------- all colours of the selection at once ---------- */
  function recolour() {
    const L = chosen0(); if (!L.length) return say("Select what gets new colours"); closeDlg(); use(null);
    const slots = new Map(), add = (c, set) => { const h = hex(c); if (!h) return; const k = "#" + h.map(v => v.toString(16).padStart(2, "0")).join(""); (slots.get(k) || slots.set(k, []).get(k)).push(set); };
    const el = document.createElement("div"); el.className = "fcdDlg"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Recolour"); const before = L.map(clone);
    for (const s of L) host.colours(s, (c, set) => add(c, set)); if (!slots.size) return say("There are no colours here to change"); const K = [...slots.keys()], now = K.slice(); let first = true;
    el.innerHTML = `<h4>Recolour</h4><p>Change one colour everywhere, or all of them together.</p><div style="display:flex;flex-wrap:wrap;gap:6px;margin:4px 0 10px">${K.slice(0, 40).map((c, i) => `<input type="color" data-i="${i}" value="${c}" title="${slots.get(c).length} place${slots.get(c).length > 1 ? "s" : ""}" aria-label="Colour ${i + 1}">`).join("")}</div>` + [["Hue", "h", -180, 180, 0], ["Strength", "s", -100, 100, 0], ["Light", "l", -60, 60, 0], ["Towards one", "t", 0, 100, 0]].map(([n, k, a, b, v]) => `<div class="row"><span>${n}</span><input type="range" data-k="${k}" min="${a}" max="${b}" value="${v}" aria-label="${n}"><output>${v}</output></div>`).join("") + `<div class="row"><span>That one</span><input type="color" data-one value="#3d6bff" aria-label="The one colour"></div><div class="end"><button data-mix>Shuffle</button><button data-x>Cancel</button><button class="main" data-ok>Apply</button></div>`;
    const base = K.slice(), go = () => { if (first) { host.push(); first = false; } const v = {}; for (const i of el.querySelectorAll("[data-k]")) { v[i.dataset.k] = +i.value; i.nextElementSibling.textContent = i.value; } const one = el.querySelector("[data-one]").value; K.forEach((k, i) => { let [Lt, a, b] = ok(hex(base[i])); const r = v.h * PI / 180, s = 1 + v.s / 100, x = a * cos(r) - b * sin(r), y = a * sin(r) + b * cos(r); let c = "#" + unok([max(0, min(1, Lt + v.l / 100)), x * s, y * s]).map(q => q.toString(16).padStart(2, "0")).join(""); if (v.t) c = mix(c, one, v.t / 100); if (c !== now[i]) { now[i] = c; for (const set of slots.get(k)) set(c); } }); host.live(); };
    el.addEventListener("input", e => { if (e.target.dataset.i) base[+e.target.dataset.i] = e.target.value; go(); }); const shut = back => { if (back && !first) { host.pop(); L.forEach((s, i) => { for (const k of Object.keys(s)) delete s[k]; Object.assign(s, before[i]); }); } dlg = null; el.remove(); host.done(); };
    el.querySelector("[data-mix]").onclick = () => { const q = base.slice(); base.push(base.shift()); el.querySelectorAll("[data-i]").forEach((e, i) => e.value = base[i]); go(); }; el.querySelector("[data-x]").onclick = () => shut(true); el.querySelector("[data-ok]").onclick = () => shut(false); el.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Escape") shut(true); });
    dlg = { el, L, preview: () => "", shut }; host.stage.append(el); watch();
  }

  /* ---------- text on a line ---------- */
  function textOn() { const L = chosen0(), t = L.find(s => host.isText(s)), p = L.find(s => s !== t && host.vector(s)); if (!t || !p) return say("Select a text and a line or shape"); host.push(); host.textOn(t, p, raw(p)); host.done(); say("The text follows the line. Its place is in the panel at the right"); }

  /* ================= tools ================= */
  let tool = null, T = null, drag = null, hover = null, guides = [], ctl = {}; const opt = {};
  const T0 = {};
  const world = e => { const r = host.stage.getBoundingClientRect(), v = host.view(); return { x: (e.clientX - r.left - v.x) / v.z, y: (e.clientY - r.top - v.y) / v.z }; };
  const angle45 = (o, p) => { const d = hypot(p.x - o.x, p.y - o.y), a = round(atan2(p.y - o.y, p.x - o.x) / (PI / 4)) * PI / 4; return { x: o.x + d * cos(a), y: o.y + d * sin(a) }; };
  const dot = (x, y, r, fill, more = "") => `<circle cx="${x}" cy="${y}" r="${P(r)}" fill="${fill}" stroke="#3D6BFF" stroke-width="${P(1.4)}" ${more}/>`, sq = (x, y, r, fill) => `<rect x="${x - P(r)}" y="${y - P(r)}" width="${P(2 * r)}" height="${P(2 * r)}" fill="${fill}" stroke="#3D6BFF" stroke-width="${P(1.4)}"/>`;
  const outlineOf = (cs, c = "#3D6BFF", w = 1.2, more = "") => `<path d="${V.toD(cs, 2)}" fill="none" stroke="${c}" stroke-width="${P(w)}" ${more}/>`;
  /* lines up with other points: gives the place, and shows why */
  function snap(p, list, off) {
    guides = []; if (off) return p; const e = P(6); let bx = null, by = null, at = null;
    for (const q of list) { const dx = abs(q[0] - p.x), dy = abs(q[1] - p.y); if (dx < e && dy < e && (!at || hypot(dx, dy) < at[0])) at = [hypot(dx, dy), q]; if (dx < e * .7 && (!bx || dx < bx[0])) bx = [dx, q]; if (dy < e * .7 && (!by || dy < by[0])) by = [dy, q]; }
    const gx = host.near?.("v", p.x, e), gy = host.near?.("h", p.y, e); if (gx != null || gy != null) { const r = { x: gx ?? (bx ? bx[1][0] : p.x), y: gy ?? (by ? by[1][1] : p.y) }; if (!at || hypot(r.x - p.x, r.y - p.y) < at[0]) { guides = [["o", r.x, r.y]]; return { ...r, hit: gx != null && gy != null }; } }
    if (at) { guides = [["o", at[1][0], at[1][1]]]; return { x: at[1][0], y: at[1][1], hit: true }; }
    const r = { x: bx ? bx[1][0] : p.x, y: by ? by[1][1] : p.y }; if (bx) guides.push(["l", bx[1][0], bx[1][1], r.x, r.y]); if (by) guides.push(["l", by[1][0], by[1][1], r.x, r.y]); return r;
  }
  const guideMarks = () => guides.map(q => q[0] === "o" ? `<circle cx="${q[1]}" cy="${q[2]}" r="${P(8)}" fill="none" stroke="#F0308A" stroke-width="${P(1.4)}"/>` : `<path d="M${q[1]} ${q[2]}L${q[3]} ${q[4]}" stroke="#F0308A" stroke-width="${P(1)}" fill="none"/>`).join("");
  const anchorsOf = (skip) => { const o = []; for (const s of host.list()) { if (s.hidden || !host.vector(s) || skip?.has(s)) continue; for (const c of raw(s)) { if (o.length > 3000) return o; for (const q of c.segs) o.push([q[0], q[1]]); if (!c.closed) { const q = last(c.segs); o.push([q[q.length - 2], q[q.length - 1]]); } } } return o; };
  const hitShape = (p, lines = 7) => { const L = host.list(); for (let i = L.length - 1; i >= 0; i--) { const s = L[i]; if (!can(s)) continue; const n = V.nearest(drawn(s), p.x, p.y), w = host.line(s).width / 2; if (n && n.d <= max(P(lines), w)) return s; if (host.filled(s) && V.contains(geo(s).region, p.x, p.y)) return s; } return null; };

  /* ----- points: move, add, take away, bend ----- */
  const pt = { sel: new Set(), E: [] };
  const key = (k, c, i) => k + ":" + c + ":" + i;
  function ptLoad() { pt.E = chosen().slice(0, 60).map(s => ({ s, C: raw(s).map(c => ({ closed: c.closed, pts: V.toPts(c) })) })); const ok_ = new Set(); pt.E.forEach((e, k) => e.C.forEach((c, j) => c.pts.forEach((_, i) => ok_.add(key(k, j, i))))); for (const k of [...pt.sel]) if (!ok_.has(k)) pt.sel.delete(k); }
  const ptEach = f => { for (const k of pt.sel) { const [a, b, c] = k.split(":").map(Number), C = pt.E[a]?.C[b], p = C?.pts[c]; if (p) f(p, C, c, pt.E[a], a, b); } };
  const ptStore = es => { for (const e of new Set(es || pt.E)) { const cs = e.C.filter(c => c.pts.length > 1).map(c => V.fromPts(c.pts, c.closed)); if (!cs.length) { host.replace([e.s], [], e.s); continue; } setGeo(e.s, cs); delete e.s.parts; } };
  const ptChange = (f, word) => { if (!pt.sel.size) return say("Click a point first"); host.push(); const es = new Set(); ptEach((p, C, i, e) => { f(p, C, i, e); es.add(e); }); ptStore(es); after(word); };
  const after = word => { host.done(); ptLoad(); refreshBar(); paint(); if (word) say(word); };
  const corner = p => { p.hi = p.ho = null; delete p.sm; };
  const smoothPt = (p, C, i) => { const n = C.pts.length, a = C.pts[(i - 1 + n) % n], b = C.pts[(i + 1) % n], e0 = !C.closed && i === 0, e1 = !C.closed && i === n - 1, dx = (e1 ? p : b).x - (e0 ? p : a).x, dy = (e1 ? p : b).y - (e0 ? p : a).y, l = hypot(dx, dy) || 1, la = hypot(p.x - a.x, p.y - a.y) / 3, lb = hypot(p.x - b.x, p.y - b.y) / 3; p.hi = e0 ? null : { x: -dx / l * la, y: -dy / l * la }; p.ho = e1 ? null : { x: dx / l * lb, y: dy / l * lb }; p.sm = true; };
  T0.points = {
    name: "Points", hint: "Drag points, handles or the line itself. Double-click the line: new point. Alt-click a point: corner or smooth", key: "Shift+A",
    icon: I('<path d="M4 3l6 15 2-6 6-2z"/><rect x="16" y="16" width="5" height="5"/>'),
    start() { pt.sel.clear(); ptLoad(); if (!pt.E.length) say("Click a shape to edit its points"); }, reload: ptLoad,
    bar: () => { const n = pt.sel.size; return [["b", "corner", "Corner", () => ptChange(p => corner(p)), n], ["b", "smooth", "Smooth", () => ptChange((p, C, i) => smoothPt(p, C, i)), n], ["b", "del", "Delete", ptDelete, n], ["b", "open", "Cut here", ptCut, n === 1], ["b", "link", "Join", ptJoin, n === 2], ["i"], ["b", "ax", "Line up ↕", () => { let v = 0, k = 0; ptEach(p => { v += p.x; k++; }); ptChange(p => { p.x = v / k; }); }, n > 1], ["b", "ay", "Line up ↔", () => { let v = 0, k = 0; ptEach(p => { v += p.y; k++; }); ptChange(p => { p.y = v / k; }); }, n > 1], ["b", "all", "All", () => { pt.E.forEach((e, k) => e.C.forEach((c, j) => c.pts.forEach((_, i) => pt.sel.add(key(k, j, i))))); refreshBar(); paint(); }, true]]; },
    pick(p, e) {
      const r = P(8); let b = null; const see = (d, o) => { if (d < r && (!b || d < b.d - 1e-9)) b = { d, ...o }; };
      pt.E.forEach((E, k) => E.C.forEach((c, j) => c.pts.forEach((q, i) => { if (showH(k, j, i, c)) for (const h of ["hi", "ho"]) if (q[h]) see(hypot(q.x + q[h].x - p.x, q.y + q[h].y - p.y) + P(1), { kind: h, k, j, i }); })));
      pt.E.forEach((E, k) => E.C.forEach((c, j) => c.pts.forEach((q, i) => see(hypot(q.x - p.x, q.y - p.y), { kind: "p", k, j, i })))); if (b) return b;
      pt.E.forEach((E, k) => E.C.forEach((c, j) => { const n = V.nearest([V.fromPts(c.pts, c.closed)], p.x, p.y); if (n) see(n.d + P(.5), { kind: "s", k, j, i: n.seg, t: n.t }); })); return b;
    },
    down(p, e) {
      const h = this.pick(p, e); if (!h) { const s = hitShape(p); if (s && !pt.E.some(E => E.s === s)) { host.select(e.shiftKey ? [...host.selected(), s] : [s]); pt.sel.clear(); ptLoad(); host.done(); ptLoad(); refreshBar(); return; } drag = { kind: "box", x: p.x, y: p.y, add: e.shiftKey, was: new Set(e.shiftKey ? pt.sel : []) }; return; }
      const E = pt.E[h.k], c = E.C[h.j], id = key(h.k, h.j, h.i), q = c.pts[h.i];
      if (h.kind === "p") {
        if (e.altKey) { host.push(); q.hi || q.ho ? corner(q) : smoothPt(q, c, h.i); ptStore([E]); pt.sel = new Set([id]); after(); return; }
        if (e.shiftKey) { pt.sel.has(id) ? pt.sel.delete(id) : pt.sel.add(id); refreshBar(); if (!pt.sel.has(id)) return; } else if (!pt.sel.has(id)) { pt.sel = new Set([id]); refreshBar(); }
        const skip = new Set(pt.E.map(x => x.s)), around = [...anchorsOf(skip), ...pt.E.flatMap((x, a) => x.C.flatMap((y, b) => y.pts.flatMap((w, i) => pt.sel.has(key(a, b, i)) ? [] : [[w.x, w.y]])))], list = []; ptEach((w, C, i, x) => list.push([w, w.x, w.y, x])); drag = { kind: "p", x: p.x, y: p.y, q, ox: q.x, oy: q.y, list, around };
      } else if (h.kind === "s") {
        const n = c.pts.length, b = c.pts[(h.i + 1) % n]; pt.sel = new Set([id, key(h.k, h.j, (h.i + 1) % n)]); refreshBar(); drag = { kind: "s", x: p.x, y: p.y, a: q, b, t: max(.12, min(.88, h.t)), line: !q.ho && !b.hi, was: clone([q, b]), E };
      } else { pt.sel = new Set([id]); refreshBar(); const o = h.kind === "hi" ? "ho" : "hi"; drag = { kind: "h", q, h: h.kind, o, was: clone(q), E }; }
    },
    move(p, e) {
      if (!drag) { hover = this.pick(p, e); layer.style.cursor = hover ? hover.kind === "s" ? "copy" : "move" : "default"; return; }
      if (drag.kind === "box") { drag.x2 = p.x; drag.y2 = p.y; const [a, b, c, d] = [min(drag.x, p.x), min(drag.y, p.y), max(drag.x, p.x), max(drag.y, p.y)]; pt.sel = new Set(drag.was); pt.E.forEach((E, k) => E.C.forEach((C, j) => C.pts.forEach((q, i) => { if (q.x >= a && q.x <= c && q.y >= b && q.y <= d) pt.sel.add(key(k, j, i)); }))); return; }
      if (!drag.on) { if (hypot(p.x - (drag.x ?? p.x), p.y - (drag.y ?? p.y)) < P(2) && drag.kind !== "h") return; host.push(); drag.on = true; }
      if (drag.kind === "p") { let t = { x: drag.ox + p.x - drag.x, y: drag.oy + p.y - drag.y }; if (e.shiftKey) t = angle45({ x: drag.ox, y: drag.oy }, t); else t = snap(t, drag.around, e.ctrlKey || e.metaKey); const dx = t.x - drag.ox, dy = t.y - drag.oy; for (const [w, x, y] of drag.list) { w.x = x + dx; w.y = y + dy; } }
      else if (drag.kind === "h") { const q = drag.q; let t = e.shiftKey ? angle45(q, p) : p; q[drag.h] = { x: t.x - q.x, y: t.y - q.y }; const w = drag.was[drag.o]; if (w && !e.altKey && drag.was.sm) { const l = hypot(w.x, w.y), n = hypot(q[drag.h].x, q[drag.h].y) || 1; q[drag.o] = { x: -q[drag.h].x / n * l, y: -q[drag.h].y / n * l }; } else if (e.altKey) delete q.sm; }
      else { const { a, b, t } = drag, [A, B] = drag.was, dx = p.x - drag.x, dy = p.y - drag.y; if (drag.line && !e.altKey) { a.x = A.x + dx; a.y = A.y + dy; b.x = B.x + dx; b.y = B.y + dy; } else { const u = 1 - t, c1 = 3 * u * u * t, c2 = 3 * u * t * t, k = c1 * c1 + c2 * c2, ha = A.ho || { x: (B.x - A.x) / 3, y: (B.y - A.y) / 3 }, hb = B.hi || { x: (A.x - B.x) / 3, y: (A.y - B.y) / 3 }; a.ho = { x: ha.x + dx * c1 / k, y: ha.y + dy * c1 / k }; b.hi = { x: hb.x + dx * c2 / k, y: hb.y + dy * c2 / k }; for (const [q, was, m, o] of [[a, A, "ho", "hi"], [b, B, "hi", "ho"]]) if (was.sm && was[o]) { const l = hypot(was[o].x, was[o].y), n = hypot(q[m].x, q[m].y) || 1; q[o] = { x: -q[m].x / n * l, y: -q[m].y / n * l }; } } }
    },
    up() { guides = []; if (drag?.on) { ptStore(drag.kind === "p" ? drag.list.map(l => l[3]) : [drag.E]); after(); } else if (drag?.kind === "box" && drag.x2 == null && !drag.add) { pt.sel.clear(); } refreshBar(); },
    dbl(p, e) { const h = this.pick(p, e); if (!h) return; if (h.kind === "s") ptAdd(h); else if (h.kind === "p") { host.push(); const E = pt.E[h.k], c = E.C[h.j], q = c.pts[h.i]; q.hi || q.ho ? corner(q) : smoothPt(q, c, h.i); ptStore([E]); after(); } },
    press(e) { if (e.key === "Delete" || e.key === "Backspace") { if (pt.sel.size) { ptDelete(); return true; } return false; } const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (d && pt.sel.size) { const k = e.shiftKey ? 10 : 1; ptChange(p => { p.x += d[0] * k; p.y += d[1] * k; }); return true; } if (e.key === "Escape" && pt.sel.size) { pt.sel.clear(); refreshBar(); paint(); return true; } },
    draw() {
      let m = ""; for (const E of pt.E) m += outlineOf(E.C.filter(c => c.pts.length > 1).map(c => V.fromPts(c.pts, c.closed)));
      pt.E.forEach((E, k) => E.C.forEach((c, j) => c.pts.forEach((q, i) => { if (!showH(k, j, i, c)) return; for (const h of ["hi", "ho"]) if (q[h]) m += `<path d="M${q.x} ${q.y}L${q.x + q[h].x} ${q.y + q[h].y}" stroke="#7A5CFF" stroke-width="${P(1)}"/>` + dot(q.x + q[h].x, q.y + q[h].y, 3.8, "#7A5CFF"); })));
      pt.E.forEach((E, k) => E.C.forEach((c, j) => c.pts.forEach((q, i) => { const on = pt.sel.has(key(k, j, i)), f = on ? "#3D6BFF" : "#fff"; m += q.sm ? dot(q.x, q.y, 4, f) : sq(q.x, q.y, 3.8, f); })));
      if (drag?.kind === "box" && drag.x2 != null) m += `<rect x="${min(drag.x, drag.x2)}" y="${min(drag.y, drag.y2)}" width="${abs(drag.x2 - drag.x)}" height="${abs(drag.y2 - drag.y)}" fill="#3D6BFF" fill-opacity=".08" stroke="#3D6BFF" stroke-width="${P(1)}" stroke-dasharray="${P(4)} ${P(3)}"/>`; return m;
    },
  };
  const showH = (k, j, i, c) => { const n = c.pts.length; return pt.sel.has(key(k, j, i)) || pt.sel.has(key(k, j, (i + 1) % n)) || pt.sel.has(key(k, j, (i - 1 + n) % n)); };
  function ptAdd(h) { host.push(); const E = pt.E[h.k], c = E.C[h.j], cs = V.fromPts(c.pts, c.closed), s = cs.segs[h.i], t = max(.02, min(.98, h.t)); cs.segs.splice(h.i, 1, V.sub(s, 0, t), V.sub(s, t, 1)); c.pts = V.toPts(cs); ptStore([E]); ptLoad(); pt.sel = new Set([key(h.k, h.j, h.i + 1)]); after(); }
  function ptDelete() {
    host.push(); const es = new Set(), by = new Map(); ptEach((p, C, i, e) => { es.add(e); if (!by.has(C)) by.set(C, new Set()); by.get(C).add(i); });
    for (const [C, S] of by) { const n = C.pts.length, keep = C.pts.map((_, i) => i).filter(i => !S.has(i)); if (keep.length < (C.closed ? 2 : 2)) { C.pts = []; continue; }
      const cs = V.fromPts(C.pts, C.closed), segs = [], m = keep.length; for (let a = 0; a < (C.closed ? m : m - 1); a++) { const i = keep[a], j = keep[(a + 1) % m], run = []; let k = i; do { run.push(cs.segs[k]); k = (k + 1) % n; } while (k !== j); if (run.length === 1) segs.push(run[0]); else if (run.every(s => s.length === 4)) segs.push([run[0][0], run[0][1], last(run)[2], last(run)[3]]); else { const f = V.neat([{ closed: false, segs: run }], 1e6, 180)[0].segs; segs.push(...f); } } C.pts = V.toPts({ closed: C.closed, segs }); }
    pt.sel.clear(); ptStore(es); after();
  }
  function ptCut() { host.push(); let E = null; ptEach((p, C, i, e) => { E = e; const n = C.pts.length; if (C.closed) { const q = clone(p), r = clone(p); q.hi = null; r.ho = null; delete q.sm; delete r.sm; C.pts = [q, ...C.pts.slice(i + 1), ...C.pts.slice(0, i), r]; C.closed = false; } else if (i > 0 && i < n - 1) { const q = clone(p); p.ho = null; q.hi = null; delete p.sm; delete q.sm; const rest = [q, ...C.pts.slice(i + 1)]; C.pts = C.pts.slice(0, i + 1); e.C.push({ closed: false, pts: rest }); } }); pt.sel.clear(); ptStore([E]); after("The line is open here now"); }
  function ptJoin() {
    const S = []; ptEach((p, C, i, e, a, b) => S.push({ p, C, i, e })); const end = x => !x.C.closed && (x.i === 0 || x.i === x.C.pts.length - 1); if (!S.every(end)) return say("Select two end points of open lines"); host.push(); const [a, b] = S;
    if (a.C === b.C) { a.C.closed = true; const f = a.C.pts[0], l = last(a.C.pts); if (hypot(f.x - l.x, f.y - l.y) < P(8)) { f.hi = l.hi; a.C.pts.pop(); } ptStore([a.e]); }
    else { const L = x => { let c = V.fromPts(x.C.pts, false); return x.i === 0 ? V.reverse(c) : c; }, A = L(a), B = V.reverse(L(b)), j = joinLines([A, B], P(8)); a.C.pts = V.toPts(j[0]); a.C.closed = j[0].closed; b.C.pts = []; if (a.e !== b.e) { a.e.C.push(...b.e.C.filter(c => c.pts.length)); b.e.C.length = 0; } ptStore([a.e, b.e]); host.select(host.selected().filter(s => s !== b.e.s || a.e === b.e)); }
    pt.sel.clear(); after("Joined");
  }

  /* ----- pen ----- */
  const pen = { pts: null, from: null };
  const penEnd = close => {
    const Q = pen.pts, F = pen.from; pen.pts = null; pen.from = null; drag = null; guides = []; if (!Q || Q.length < 2) { paint(); refreshBar(); return; } const c = V.fromPts(tool === "curve" ? curvePts(Q, close) : Q, close); host.push();
    if (F) { const cs = raw(F.s); cs[F.c] = c; setGeo(F.s, cs); host.select([F.s]); } else { const s = host.fresh([c], close && opt.penFill); setGeo(s, [c]); host.add(s); host.select([s]); } host.done(); refreshBar(); paint();
  };
  const curvePts = (Q, close) => V.toPts(V.through(Q, close));
  const openEnds = () => chosen().flatMap(s => raw(s).map((c, i) => ({ s, c, i })).filter(o => !o.c.closed).flatMap(o => { const q = last(o.c.segs); return [{ ...o, end: 0, x: o.c.segs[0][0], y: o.c.segs[0][1] }, { ...o, end: 1, x: q[q.length - 2], y: q[q.length - 1] }]; }));
  const penBar = () => [["c", "penFill", "Fill closed shapes"], ["i"], ["b", "undo", "Undo last point", () => { pen.pts?.pop(); if (!pen.pts?.length) pen.pts = null; refreshBar(); paint(); }, !!pen.pts], ["b", "end", "Finish", () => penEnd(false), pen.pts?.length > 1], ["b", "close", "Close", () => penEnd(true), pen.pts?.length > 2]];
  const penCommon = {
    bar: penBar, start() { pen.pts = null; }, stop() { penEnd(false); },
    press(e) { if (!pen.pts) return e.key === "Escape" ? false : undefined; if (e.key === "Enter") { penEnd(false); return true; } if (e.key === "Escape") { penEnd(false); return true; } if (e.key === "Backspace" || e.key === "Delete" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z")) { pen.pts.pop(); if (!pen.pts.length) pen.pts = null; refreshBar(); paint(); return true; } },
    place(p, e) { const Q = pen.pts; if (Q && e.shiftKey) return angle45(last(Q), p); const f = Q && Q.length > 1 && hypot(Q[0].x - p.x, Q[0].y - p.y) < P(9); if (f) { guides = [["o", Q[0].x, Q[0].y]]; return { x: Q[0].x, y: Q[0].y, close: true }; } return snap(p, pen.near || [], e.ctrlKey || e.metaKey); },
  };
  T0.pen = {
    ...penCommon, name: "Pen", key: "P", hint: "Click: corner. Drag: curve. Alt while dragging: free handle. Space: move the point. On a selected line: click adds a point, click on a point takes it away",
    icon: I('<path d="M12 19l7-7 3 3-7 7zM18 13l-1.5-7.5L2 2l3.5 14.5L13 18zM2 2l7.6 7.6"/><circle cx="11" cy="11" r="2"/>'),
    begin() { pen.near = anchorsOf(); },
    down(p, e) {
      if (!pen.pts) {
        this.begin(); const en = openEnds().find(o => hypot(o.x - p.x, o.y - p.y) < P(9));
        if (en) { const c = en.end ? en.c : V.reverse(en.c); pen.pts = V.toPts(c); pen.from = { s: en.s, c: en.i }; drag = { kind: "h", q: last(pen.pts) }; refreshBar(); return; }
        ptLoad(); const h = T0.points.pick(p, e); if (h && h.kind === "p" && !e.shiftKey) { pt.sel = new Set([key(h.k, h.j, h.i)]); ptDelete(); return; } if (h && h.kind === "s") { ptAdd(h); return; }
      }
      const q = this.place(p, e); if (q.close) { drag = { kind: "close", q: pen.pts[0] }; return; }
      const en = pen.pts && openEnds().find(o => o.s !== pen.from?.s && hypot(o.x - q.x, o.y - q.y) < P(6)); const n = { x: q.x, y: q.y, hi: null, ho: null }; (pen.pts ||= []).push(n); drag = { kind: "n", q: n, en }; refreshBar();
    },
    move(p, e) {
      hover = p; if (!drag) { hover = pen.pts ? this.place(p, e) : p; layer.style.cursor = "crosshair"; return; } const q = drag.q; if (hypot(p.x - q.x, p.y - q.y) < P(3) && !drag.on) return; drag.on = true;
      if (spaceDown && drag.kind === "n") { const d = drag.lastP || p; q.x += p.x - d.x; q.y += p.y - d.y; drag.lastP = p; return; } drag.lastP = p;
      const t = e.shiftKey ? angle45(q, p) : p; q.ho = { x: t.x - q.x, y: t.y - q.y }; if (!e.altKey && drag.kind !== "h") { q.hi = { x: -q.ho.x, y: -q.ho.y }; q.sm = true; } else if (e.altKey) delete q.sm; if (drag.kind === "close" && !e.altKey) q.hi = { x: -q.ho.x, y: -q.ho.y };
    },
    up() { const d = drag; drag = null; if (d?.kind === "close") { penEnd(true); return; } if (d?.en && pen.pts) { const o = d.en, c = o.end ? V.reverse(o.c) : o.c, more = V.toPts(c); const l = pen.pts.pop(); more[0].hi = l.hi; pen.pts.push(...more); const cs = raw(o.s).filter((_, i) => i !== o.i); if (cs.length) setGeo(o.s, cs); else host.replace([o.s], [], o.s); penEnd(false); } refreshBar(); },
    dbl() { if (pen.pts) { pen.pts.pop(); penEnd(false); } },
    draw() { const Q = pen.pts; let m = ""; if (!Q) { for (const s of chosen()) m += outlineOf(raw(s), "#3D6BFF", 1); for (const o of openEnds()) m += sq(o.x, o.y, 3.6, "#fff"); return m; } if (Q.length > 1) m += outlineOf([V.fromPts(Q, false)], "#3D6BFF", 1.8); if (hover && !drag) m += outlineOf([V.fromPts([last(Q), hover.close ? Q[0] : { x: hover.x, y: hover.y }], false)], "#3D6BFF", 1.2, `stroke-dasharray="${P(4)} ${P(3)}"`); Q.forEach((q, i) => { if (i > Q.length - 3) for (const h of ["hi", "ho"]) if (q[h]) m += `<path d="M${q.x} ${q.y}L${q.x + q[h].x} ${q.y + q[h].y}" stroke="#7A5CFF" stroke-width="${P(1)}"/>` + dot(q.x + q[h].x, q.y + q[h].y, 3.4, "#7A5CFF"); m += sq(q.x, q.y, 3.8, i === Q.length - 1 ? "#3D6BFF" : "#fff"); }); return m; },
  };
  T0.curve = {
    ...penCommon, name: "Curve pen", key: "Shift+P", hint: "Click point after point: the line bends by itself. Alt-click: a corner. Drag a point to move it. Click the first point to close",
    icon: I('<path d="M3 17C6 5 12 5 13 12s6 6 8-3"/><circle cx="3" cy="17" r="1.6"/><circle cx="13" cy="12" r="1.6"/><circle cx="21" cy="9" r="1.6"/>'),
    down(p, e) { if (!pen.pts) pen.near = anchorsOf(); const Q = pen.pts, i = Q ? Q.findIndex(q => hypot(q.x - p.x, q.y - p.y) < P(8)) : -1; if (i >= 0) { drag = { kind: "m", q: Q[i], first: i === 0 && Q.length > 2, i }; return; } const q = this.place(p, e), n = { x: q.x, y: q.y, corner: e.altKey }; (pen.pts ||= []).push(n); drag = { kind: "m", q: n }; refreshBar(); },
    move(p, e) { if (drag?.kind === "m") { if (!drag.on && hypot(p.x - drag.q.x, p.y - drag.q.y) < P(4)) return; drag.on = true; drag.q.x = p.x; drag.q.y = p.y; } else { hover = pen.pts ? this.place(p, e) : p; layer.style.cursor = "crosshair"; } },
    up() { const d = drag; drag = null; if (d?.first && !d.on) penEnd(true); refreshBar(); }, dbl(p) { const Q = pen.pts; if (!Q) return; const i = Q.findIndex(q => hypot(q.x - p.x, q.y - p.y) < P(8)); if (i === Q.length - 1) { Q.pop(); penEnd(false); } else if (i >= 0) { Q[i].corner = !Q[i].corner; paint(); } },
    draw() { const Q = pen.pts; if (!Q) return ""; let m = Q.length > 1 ? outlineOf([V.through(Q, false)], "#3D6BFF", 1.8) : ""; if (hover && !drag) m += outlineOf([V.through([...Q, ...(hover.close ? [] : [{ x: hover.x, y: hover.y }])], !!hover.close)], "#3D6BFF", 1, `stroke-dasharray="${P(4)} ${P(3)}"`); for (const q of Q) m += q.corner ? sq(q.x, q.y, 3.8, "#fff") : dot(q.x, q.y, 4, "#fff"); return m; },
  };

  /* ----- pencil and brush ----- */
  Object.assign(opt, { penFill: true, soft: 45, pfill: false, pclose: true, bsize: 18, bmerge: true, esize: 24, gap: "0", builder: "merge", paint: "#3D6BFF", warp: "push", wsize: 90, wforce: 60, ssize: 60, wsym: true, ckind: "round", net: "2", persp: true });
  const free = { P: null };
  const tolOf = () => P(0.6 + opt.soft / 100 * 6.5);
  T0.pencil = {
    name: "Pencil", key: "N", hint: "Draw freely. Start and end on a selected line to redraw that part", icon: I('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>'),
    bar: () => [["r", "soft", "Smooth", 0, 100, 1], ["c", "pclose", "Close when ends meet"], ["c", "pfill", "Fill"]],
    down(p, e) { free.P = [[p.x, p.y, e.pressure]]; }, move(p, e) { layer.style.cursor = "crosshair"; if (free.P) for (const q of coalesced(e)) free.P.push(q); },
    up() {
      const Q = free.P; free.P = null; if (!Q || Q.length < 3) return; const a = Q[0], b = last(Q), near = hypot(a[0] - b[0], a[1] - b[1]) < P(14) && V.length([V.poly(Q, false)]) > P(50);
      const S = chosen(); for (const s of S) { const cs = raw(s), n1 = V.nearest(cs, a[0], a[1]), n2 = V.nearest(cs, b[0], b[1]); if (n1 && n2 && n1.d < P(9) && n2.d < P(9) && n1.contour === n2.contour && !(near && n1.seg === n2.seg)) { const r = redraw(cs[n1.contour], n1, n2, Q); if (r) { host.push(); cs[n1.contour] = r; setGeo(s, cs); host.done(); say("That part is drawn again"); return; } } }
      const close = near && opt.pclose, c = V.fitPoints(Q, { tol: tolOf(), closed: close, smooth: round(opt.soft / 20), corner: 40 + opt.soft * .5, reach: P(6 + opt.soft / 8) }); if (!c) return; host.push(); const s = host.fresh([c], close && opt.pfill); setGeo(s, [c]); host.add(s); host.select([s]); host.done();
    }, draw: () => free.P ? `<path d="M${free.P.map(q => q[0] + " " + q[1]).join("L")}" fill="none" stroke="#3D6BFF" stroke-width="${P(2)}" stroke-linecap="round" stroke-linejoin="round"/>` : chosen().map(s => outlineOf(raw(s), "#3D6BFF", 1)).join(""),
  };
  const coalesced = e => (e.getCoalescedEvents?.() || [e]).concat().map(q => { const w = world(q); return [w.x, w.y, q.pressure]; });
  function redraw(c, n1, n2, Q) {
    const lens = c.segs.map(s => V.segLen(s)), pre = i => lens.slice(0, i).reduce((a, b) => a + b, 0), T1 = pre(n1.seg) + V.segLen(c.segs[n1.seg], 0, n1.t), T2 = pre(n2.seg) + V.segLen(c.segs[n2.seg], 0, n2.t), tot = pre(lens.length), f = V.fitPoints([[n1.x, n1.y], ...Q.slice(1, -1), [n2.x, n2.y]], { tol: tolOf(), smooth: round(opt.soft / 20), reach: P(6 + opt.soft / 8) }); if (!f) return null;
    const piece = (a, b) => { const out = []; let L = 0; c.segs.forEach((s, i) => { const u = max(0, a - L), v = min(lens[i], b - L); if (v > u + 1e-6) out.push(V.sub(s, V.tAtLen(s, u, lens[i]), V.tAtLen(s, v, lens[i]))); L += lens[i]; }); return out; }, link = (...l) => { const o = l.flat(); for (let i = 1; i < o.length; i++) { const p = o[i - 1]; o[i][0] = p[p.length - 2]; o[i][1] = p[p.length - 1]; } return o; };
    if (!c.closed) return T1 <= T2 ? { closed: false, segs: link(piece(0, T1), f.segs, piece(T2, tot)) } : { closed: false, segs: link(piece(0, T2), V.reverse(f).segs, piece(T1, tot)) };
    const [lo, hi, g] = T1 <= T2 ? [T1, T2, f] : [T2, T1, V.reverse(f)], ins = piece(lo, hi), out = [...piece(hi, tot), ...piece(0, lo)], m = V.at(g.segs[g.segs.length >> 1], .5), di = ins.length ? V.nearest([{ segs: ins }], m[0], m[1]).d : 1e9, dO = out.length ? V.nearest([{ segs: out }], m[0], m[1]).d : 1e9;
    const segs = di <= dO ? link(out, g.segs) : link(ins, V.reverse(g).segs); const e = last(segs); e[e.length - 2] = segs[0][0]; e[e.length - 1] = segs[0][1]; return { closed: true, segs };
  }
  const strokeArea = (Q, w, tol) => { const pen_ = Q.some(q => q[2] > 0 && q[2] !== .5 && q[2] !== 1); if (Q.length < 2) return [V.ellipse(Q[0][0], Q[0][1], w / 2, w / 2)]; const c = V.fitPoints(Q, { tol, smooth: 1, corner: 70, reach: tol * 4 }); if (!c) return [V.ellipse(Q[0][0], Q[0][1], w / 2, w / 2)]; const n = Q.length; return V.outline([c], { width: w, join: "round", cap: "round", ...(pen_ ? { at: u => { const q = Q[min(n - 1, round(u * (n - 1)))][2]; const r = w / 2 * max(.08, q); return [r, r]; } } : {}), fit: tol / 6 }); };
  T0.brush = {
    name: "Brush", key: "Shift+B", hint: "Paints shapes. Strokes of one colour that touch grow together", icon: I('<path d="M9.1 11.9l8.1-8.1a2.8 2.8 0 014 4l-8.1 8.1M7.1 14.9A3 3 0 004 18c0 1.4-1 2.4-2 3 3 .8 8 .3 8-3a3 3 0 00-2.9-3.1z"/>'),
    bar: () => [["k", "bcol", "Colour"], ["r", "bsize", "Size", 1, 200, 1], ["r", "soft", "Smooth", 0, 100, 1], ["c", "bmerge", "Grow together"]],
    down(p, e) { free.P = [[p.x, p.y, e.pressure]]; }, move(p, e) { hover = p; layer.style.cursor = "none"; if (free.P) free.P.push(...coalesced(e)); },
    up() { const Q = free.P; free.P = null; if (!Q) return; let cs = strokeArea(Q, opt.bsize, max(P(.4), tolOf() * .6)); if (!cs.length) return; const n = host.fresh(cs, true); host.brushLook(n); const L = host.list(), eat = opt.bmerge ? L.filter(s => can(s) && isPath(s) && host.filled(s) && !(host.line(s).width > 0) && host.sameFill(s, n) && overlap(raw(s), cs)) : []; host.push(); if (eat.length) { cs = V.combine([...eat.map(s => ({ paths: geo(s).region })), { paths: cs }], "union"); const k = eat[0]; setGeo(k, cs); if (eat.length > 1) host.replace(eat.slice(1), [], k); host.select([k]); } else { setGeo(n, cs); host.add(n); host.select([n]); } host.done(); },
    draw: () => (free.P ? `<path d="M${free.P.map(q => q[0] + " " + q[1]).join("L")}${free.P.length < 2 ? "h.01" : ""}" fill="none" stroke="${esc(host.brushColour())}" stroke-opacity=".75" stroke-width="${opt.bsize}" stroke-linecap="round" stroke-linejoin="round"/>` : "") + ring(opt.bsize / 2),
  };
  const ring = (r, c = "#3D6BFF") => hover ? `<circle cx="${hover.x}" cy="${hover.y}" r="${r}" fill="none" stroke="#fff" stroke-width="${P(3)}" stroke-opacity=".7"/><circle cx="${hover.x}" cy="${hover.y}" r="${r}" fill="none" stroke="${c}" stroke-width="${P(1.3)}"/>` : "";
  const overlap = (a, b) => { const p = V.box(a), q = V.box(b); if (!p || !q || p.x > q.x + q.w || q.x > p.x + p.w || p.y > q.y + q.h || q.y > p.y + p.h) return false; return V.combine([{ paths: a }, { paths: b }], "intersect").length > 0; };
  T0.smooth = {
    name: "Smooth", key: "Shift+N", hint: "Rub over an outline to calm it", icon: I('<path d="M3 15c3-8 5-8 8-3s6 4 10-4"/><path d="M3 20h18" stroke-dasharray="2 3"/>'), bar: () => [["r", "ssize", "Size", 10, 300, 1]],
    start() { if (!chosen().length) say("Select a shape first, then rub over its outline"); }, down(p) { drag = { kind: "sm", L: chosen().map(s => ({ s, cs: raw(s) })), P: [[p.x, p.y]] }; }, move(p) { hover = p; layer.style.cursor = "none"; if (drag) { drag.P.push([p.x, p.y]); const r = opt.ssize / 2; for (const o of drag.L) o.cs = o.cs.map(c => calm(c, p, r)); } }, up() { if (!drag) return; const tol = max(.05, P(.4)); host.push(); for (const o of drag.L) setGeo(o.s, V.neat(o.cs, tol, 20)); drag = null; host.done(); },
    draw: () => (drag ? drag.L : chosen().map(s => ({ cs: raw(s) }))).map(o => outlineOf(o.cs, "#3D6BFF", 1.4)).join("") + ring(opt.ssize / 2),
  };
  /* cut finely under the brush, then every point goes a little to the middle of its neighbours */
  function fine(c, p, r, step) { const segs = []; for (const s of c.segs) { const n = V.nearestOnSeg(s, p.x, p.y), L = V.segLen(s); if (n.d > r || L <= step * 1.5) { segs.push(s); continue; } const k = min(64, max(1, round(L / step))); for (let i = 0; i < k; i++) segs.push(V.sub(s, V.tAtLen(s, L * i / k, L), V.tAtLen(s, L * (i + 1) / k, L))); } return { closed: c.closed, segs }; }
  function calm(c, p, r) { const f = fine(c, p, r, r / 5), Q = V.toPts(f), n = Q.length; let hit = false; const N = Q.map((q, i) => { const d = hypot(q.x - p.x, q.y - p.y); if (d >= r || (!c.closed && (i === 0 || i === n - 1))) return q; hit = true; const a = Q[(i - 1 + n) % n], b = Q[(i + 1) % n], k = .5 * (1 - (d / r) ** 2); return { x: q.x + ((a.x + b.x) / 2 - q.x) * k, y: q.y + ((a.y + b.y) / 2 - q.y) * k, hi: q.hi, ho: q.ho, mv: true }; }); if (!hit) return c; N.forEach((q, i) => { if (q.mv) smoothPt(q, { pts: N, closed: c.closed }, i); }); return V.fromPts(N, c.closed); }

  /* ----- eraser, knife, scissors ----- */
  T0.eraser = {
    name: "Eraser", key: "Shift+E", hint: "Rub out shapes and lines. [ and ] change the size", icon: I('<path d="M20 20H8l-5-5a2 2 0 010-2.8l8.5-8.5a2 2 0 012.8 0l5.7 5.7a2 2 0 010 2.8L13 19M7 9l8 8"/>'), bar: () => [["r", "esize", "Size", 2, 300, 1]],
    down(p, e) { free.P = [[p.x, p.y, .5]]; }, move(p, e) { hover = p; layer.style.cursor = "none"; if (free.P) free.P.push(...coalesced(e)); },
    up() {
      const Q = free.P; free.P = null; if (!Q) return; const A = strokeArea(Q.map(q => [q[0], q[1], .5]), opt.esize, max(P(.3), opt.esize / 60)), S = chosen(), L = (S.length ? S : host.list()).filter(can), J = []; let gone = 0;
      for (const s of L) { const r = without(s, A); if (r) J.push([s, r]); } if (!J.length) return say("Nothing under the eraser"); host.push(); const sel = [];
      for (const [s, r] of J) { if (!r.length) { host.replace([s], [], s); gone++; continue; } const news = r.map((c, i) => { const n = made(c, s, true); if (!i) { n.id = s.id; host.words(n, s); } else host.words(n, null); return n; }); host.replace([s], news, s); sel.push(...news); }
      host.select(S.length ? sel : []); host.done(); if (gone) say(`${gone} shape${gone > 1 ? "s" : ""} rubbed out completely`);
    }, draw: () => (free.P ? `<path d="M${free.P.map(q => q[0] + " " + q[1]).join("L")}${free.P.length < 2 ? "h.01" : ""}" fill="none" stroke="#E5484D" stroke-opacity=".3" stroke-width="${opt.esize}" stroke-linecap="round" stroke-linejoin="round"/>` : "") + ring(opt.esize / 2, "#E5484D"),
  };
  /* what is left of a shape without an area: a list of pieces, or null when it was not touched */
  function without(s, A) {
    const b = V.box(drawn(s)), a = V.box(A), w = host.line(s).width / 2; if (!b || !a || b.x - w > a.x + a.w || a.x > b.x + b.w + w || b.y - w > a.y + a.h || a.y > b.y + b.h + w) return null;
    const cs = drawn(s), fill = host.filled(s), G = fill ? geo(s) : null, closed = fill ? G.region : [], lines = fill ? cs.filter(c => !c.closed) : cs; let hit = false; const out = [];
    if (closed.length) { const r = V.combine([{ paths: closed }, { paths: A }], "subtract"); if (abs(abs(V.area(r)) - abs(V.area(closed))) > 1e-3 * min(abs(V.area(A)), abs(V.area(closed)))) { hit = true; for (const k of islands(r)) out.push(k); } else out.push(closed); }
    if (!fill || !closed.length) for (const c of lines) { const r = V.clipLine(c, A, false); if (r.length !== 1 || r[0] !== c) hit = true; out.push(...r.map(k => [k])); } if (!hit) return null; if (!fill && out.length > 1 && out.some(k => k[0].closed)) { const cl = out.filter(k => k[0].closed).flat(), op = out.filter(k => !k[0].closed); return [cl, ...op]; } return out;
  }
  T0.knife = {
    name: "Knife", key: "K", hint: "Draw through shapes to cut them. Shift: a straight cut. Nothing is lost at the cut", icon: I('<path d="M3 21L14 10M14 10l5.5-5.5a1.8 1.8 0 012.5 2.5L16 13c-1 1-3 1-4 0z"/>'),
    down(p, e) { free.P = [[p.x, p.y]]; free.s = e.shiftKey; }, move(p, e) { layer.style.cursor = "crosshair"; if (!free.P) return; if (e.shiftKey || free.s) { free.s = true; const q = e.shiftKey ? angle45({ x: free.P[0][0], y: free.P[0][1] }, p) : p; free.P = [free.P[0], [q.x, q.y]]; } else free.P.push(...coalesced(e)); },
    up() {
      const Q = free.P; free.P = null; if (!Q || Q.length < 2 || V.length([V.poly(Q, false)]) < P(4)) return; const c = Q.length === 2 ? V.poly(Q, false) : V.fitPoints(Q, { tol: P(1), corner: 50 }); const f = c.segs[0], l = last(c.segs), d0 = V.dir(f, 0), d1 = V.dir(l, 1), k = P(3), knife = [{ closed: false, segs: [[f[0] - d0[0] * k, f[1] - d0[1] * k, f[0], f[1]], ...c.segs, [l[l.length - 2], l[l.length - 1], l[l.length - 2] + d1[0] * k, l[l.length - 1] + d1[1] * k]] }];
      const S = chosen(), L = (S.length ? S : host.list()).filter(can), J = [];
      for (const s of L) { const b = V.box(drawn(s)), a = V.box(knife); if (!b || b.x > a.x + a.w || a.x > b.x + b.w || b.y > a.y + a.h || a.y > b.y + b.h) continue; const G = geo(s); if (host.filled(s) && G.region.length) { const r = V.knife({ paths: G.region }, knife); if (r.length > islands(G.region).length) J.push([s, r]); } else { const cs = drawn(s), r = cs.map(q => V.cutLine(q, knife)); if (r.some((q, i) => q.length > 1 || q[0] !== cs[i])) J.push([s, r.flat().map(q => [q])]); } }
      if (!J.length) return say("The cut went through nothing. Draw right across a shape"); host.push(); const sel = []; for (const [s, r] of J) { const news = r.map((q, i) => { const n = made(q, s, true); if (!i) { n.id = s.id; host.words(n, s); } else host.words(n, null); return n; }); host.replace([s], news, s); sel.push(...news); } host.select(sel); host.done(); say(`${sel.length} pieces`);
    }, draw: () => free.P ? `<path d="M${free.P.map(q => q[0] + " " + q[1]).join("L")}" fill="none" stroke="#E5484D" stroke-width="${P(1.8)}"/>` : "",
  };
  T0.scissors = {
    name: "Scissors", key: "Shift+S", hint: "Click an outline to open it at that place", icon: I('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12"/>'),
    pick(p) { let b = null; const S = chosen(); for (const s of (S.length ? S : host.list()).filter(can)) { const cs = raw(s), n = V.nearest(cs, p.x, p.y); if (n && n.d < P(10) && (!b || n.d <= b.d)) b = { ...n, s, cs }; } if (b) { const q = b.cs[b.contour].segs[b.seg]; if (hypot(q[0] - b.x, q[1] - b.y) < P(6)) b.t = 0; else if (hypot(q[q.length - 2] - b.x, q[q.length - 1] - b.y) < P(6)) b.t = 1; const w = V.at(q, b.t); b.x = w[0]; b.y = w[1]; } return b; },
    move(p) { hover = this.pick(p); layer.style.cursor = "crosshair"; }, down(p) { const h = this.pick(p); if (!h) return say("Click right on an outline"); const c = h.cs[h.contour], s = c.segs[h.seg], a = c.segs.slice(0, h.seg), b = c.segs.slice(h.seg + 1); if (h.t > 1e-6) a.push(V.sub(s, 0, h.t)); if (h.t < 1 - 1e-6) b.unshift(V.sub(s, h.t, 1)); if (!c.closed && (!a.length || !b.length)) return say("The line already ends here"); host.push(); let news; if (c.closed) { h.cs[h.contour] = { closed: false, segs: [...b, ...a] }; setGeo(h.s, h.cs); news = [h.s]; } else { const rest = h.cs.filter((_, i) => i !== h.contour), x = made([{ closed: false, segs: a }, ...rest], h.s, true), y = made([{ closed: false, segs: b }], h.s, true); x.id = h.s.id; host.words(x, h.s); host.words(y, null); host.replace([h.s], [x, y], h.s); news = [x, y]; } host.select(news); host.done(); say(c.closed ? "Open here now" : "Two lines now"); },
    draw: () => hover?.s ? outlineOf(hover.cs, "#3D6BFF", 1.2) + `<circle cx="${hover.x}" cy="${hover.y}" r="${P(6)}" fill="#fff" stroke="#E5484D" stroke-width="${P(2)}"/>` : "",
  };

  /* ----- shape builder and paint bucket ----- */
  const sb = { B: null, src: [], pick: new Set(), hov: -1 };
  function sbLoad() { const L = chosen().filter(s => !sb.only || sb.only.includes(s.id)); sb.src = L; sb.pick.clear(); sb.hov = -1; if (!L.length) { sb.B = null; return; } const sh = L.map(s => { const G = geo(s), f = host.filled(s) || G.region.length && !G.lines.length; return f && G.region.length ? { paths: G.region } : { cut: true, paths: drawn(s) }; }); sb.B = V.builder(sh, { voids: true, gap: +opt.gap ? P(+opt.gap) : 0, step: P(2) }); }
  const sbTop = i => { const c = sb.B.regions[i].cover; return c.length ? sb.src[last(c)] : null; };
  T0.builder = {
    name: "Shape Builder", key: "Shift+M", hint: "Drag through areas to join them. Click one: it becomes a shape of its own. Alt: take away", icon: I('<path d="M4 4h10v6h6v10H10v-6H4z"/><path d="M10 10h4v4h-4z" fill="currentColor" stroke="none" opacity=".45"/>'),
    start() { sb.only = null; sbLoad(); if (!sb.B?.regions.length) say("Select shapes that overlap, then choose Shape Builder"); }, reload: sbLoad,
    bar: () => [["s", "builder", "", { merge: "Join areas", paint: "Fill areas with a colour" }], ...(opt.builder === "paint" ? [["k", "paint", "Colour"]] : []), ["s", "gap", "Close gaps", { 0: "None", 6: "Small", 14: "Medium", 28: "Large" }]],
    changed(k) { if (k === "gap") sbLoad(); },
    down(p, e) { if (!sb.B) return; const i = sb.B.at(p.x, p.y); sb.pick.clear(); sb.away = e.altKey; if (i < 0) { drag = { kind: "sb", l: p }; return; } sb.pick.add(i); sb.first = i; drag = { kind: "sb", l: p }; },
    move(p, e) { layer.style.cursor = "crosshair"; if (!sb.B) return; if (drag) { for (const i of sb.B.along(drag.l.x, drag.l.y, p.x, p.y)) { if (!sb.pick.size) sb.first = i; sb.pick.add(i); } drag.l = p; } else { sb.hov = sb.B.at(p.x, p.y); sb.away = e.altKey; } },
    up() { const S = [...sb.pick]; sb.pick.clear(); if (!S.length || !sb.B) return; sbDo(S); },
    draw() { if (!sb.B) return ""; let m = sb.B.regions.map((r, i) => { const on = sb.pick.has(i), h = i === sb.hov && !drag; return on || h ? `<path d="${r.d}" fill="${opt.builder === "paint" && !sb.away ? esc(opt.paint) : "url(#fcdHatch)"}" fill-opacity="${on ? 1 : .75}" fill-rule="evenodd" stroke="#fff" stroke-width="${P(4)}"/><path d="${r.d}" fill="none" stroke="${sb.away ? "#E5484D" : "#F0308A"}" stroke-width="${P(2)}"/>` : ""; }).join(""), all = sb.B.regions.map(r => r.d).join(" "), c = sb.away ? "#E5484D" : "#F0308A"; return `<defs><pattern id="fcdHatch" width="${P(7)}" height="${P(7)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="${P(7)}" height="${P(7)}" fill="#fff" fill-opacity=".38"/><rect width="${P(2.2)}" height="${P(7)}" fill="${c}"/></pattern></defs><path d="${all}" fill="none" stroke="#fff" stroke-width="${P(2.6)}" stroke-opacity=".85"/><path d="${all}" fill="none" stroke="#171A21" stroke-width="${P(1)}" stroke-dasharray="${P(4)} ${P(3)}"/>` + m; },
  };
  function sbDo(S) {
    const B = sb.B, first = sb.first ?? S[0], look = sbTop(first) || S.map(sbTop).find(Boolean) || last(sb.src), merged = sb.away ? [] : B.merge(S), rest = B.rest(S), touched = new Set(S.flatMap(i => B.regions[i].cover)), paintIt = opt.builder === "paint" && !sb.away;
    if (sb.away && !touched.size) return say("There is nothing to take away here"); host.push(); const keep = new Map(); sb.src.forEach((s, i) => { if (touched.has(i)) keep.set(s, rest.kept(i)); });
    const news = merged.map(r => { const n = made(r.paths, look, true); n.id = host.id(); host.words(n, null); if (paintIt) host.setFill(n, opt.paint); else if (!host.filled(n)) host.brushLook(n, true); return n; }), top = [...sb.src].reverse().find(s => keep.has(s)) || last(sb.src); if (news.length) host.after(top, ...news); const sel = [];
    for (const s of sb.src) { const cs = keep.get(s); if (!cs) { sel.push(s); continue; } if (!cs.length) { host.replace([s], [], s); continue; } const isl = islands(cs); if (isl.length === 1) { cut(s, cs); delete s.parts; sel.push(s); } else { const parts = isl.map((k, i) => { const n = made(k, s, true); if (!i) { n.id = s.id; host.words(n, s); } else host.words(n, null); return n; }); host.replace([s], parts, s); sel.push(...parts); } }
    host.select([...sel, ...news]); host.done(); sbLoad(); paint();
  }

  /* ----- bend by brush ----- */
  T0.warp = {
    name: "Bend brush", key: "Shift+W", hint: "Push, twirl, pinch or blow up outlines by hand", icon: I('<path d="M3 7c4-4 6 4 9 0s5 4 9 0M3 17c4-4 6 4 9 0s5 4 9 0"/><path d="M12 9v6M10 13l2 2 2-2"/>'),
    bar: () => [["s", "warp", "", { push: "Push", twirl: "Twirl", twirl2: "Twirl back", pinch: "Pinch", bloat: "Blow up", rough: "Roughen" }], ["r", "wsize", "Size", 10, 500, 1], ["r", "wforce", "Force", 5, 100, 1]], start() { if (!chosen().length) say("Select shapes first, then work on their outlines"); },
    down(p) { const L = chosen(); if (!L.length) return say("Select shapes first"); drag = { kind: "w", L: L.map(s => ({ s, cs: raw(s) })), l: p, p, t: 0 }; const tick = () => { if (!drag || drag.kind !== "w") return; if (opt.warp !== "push") { this.apply(drag.p, 0, 0); paint(); } requestAnimationFrame(tick); }; requestAnimationFrame(tick); },
    apply(p, dx, dy) { const r = opt.wsize / 2, k = opt.wforce / 100, W = opt.warp; drag.on = true; const f = (x, y) => { const ux = x - p.x, uy = y - p.y, d = hypot(ux, uy); if (d >= r) return [x, y]; const q = (1 - (d / r) ** 2) ** 2 * k; if (W === "push") return [x + dx * q, y + dy * q]; if (W === "pinch" || W === "bloat") { const s = 1 + (W === "bloat" ? .05 : -.05) * q; return [p.x + ux * s, p.y + uy * s]; } if (W === "rough") { const a = Math.random() * 2 * PI, n = r * .02 * q; return [x + cos(a) * n, y + sin(a) * n]; } const a = (W === "twirl" ? .07 : -.07) * q, c = cos(a), s = sin(a); return [p.x + ux * c - uy * s, p.y + ux * s + uy * c]; };
      for (const o of drag.L) o.cs = o.cs.map(c => { if (!c.segs.some(s => V.nearestOnSeg(s, p.x, p.y).d < r)) return c; const n = fine(c, p, r, r / (W === "rough" ? 8 : 4)); return { closed: n.closed, segs: n.segs.map(s => { const o = []; for (let i = 0; i < s.length; i += 2) o.push(...f(s[i], s[i + 1])); return o; }) }; }); },
    move(p) { hover = p; layer.style.cursor = "none"; if (!drag) return; if (opt.warp === "push") { const n = max(1, Math.ceil(hypot(p.x - drag.l.x, p.y - drag.l.y) / (opt.wsize / 6))); for (let i = 1; i <= n; i++) this.apply({ x: drag.l.x + (p.x - drag.l.x) * i / n, y: drag.l.y + (p.y - drag.l.y) * i / n }, (p.x - drag.l.x) / n, (p.y - drag.l.y) / n); } drag.l = drag.p = p; },
    up() { if (!drag) return; const d = drag; drag = null; if (!d.on) return; host.push(); for (const o of d.L) { setGeo(o.s, opt.warp === "rough" ? o.cs : V.neat(o.cs, max(.05, P(.3)), 12)); delete o.s.parts; } host.done(); },
    draw: () => (drag ? drag.L : chosen().map(s => ({ cs: raw(s) }))).map(o => outlineOf(o.cs, "#3D6BFF", 1.4)).join("") + ring(opt.wsize / 2),
  };

  /* ----- a net around the shapes: pull its knots and the shapes follow ----- */
  const nt = { K: null };
  function netLoad() { const L = chosen(); nt.K = null; if (!L.length) return; const b = V.box(L.flatMap(drawn)); if (!b || b.w < 1e-6 && b.h < 1e-6) return; const n = +opt.net, W = max(b.w, 1), H = max(b.h, 1); nt.b = { x: b.x, y: b.y, w: W, h: H }; nt.n = n; nt.src = L.map(s => ({ s, cs: raw(s), look: clone(s) })); nt.K = Array.from({ length: n + 1 }, (_, j) => Array.from({ length: n + 1 }, (_, i) => [b.x + W * i / n, b.y + H * j / n])); nt.moved = false; }
  /* smooth between the knots; with four knots only, as in a real perspective */
  function netMap() {
    const { K, n, b } = nt; if (n === 1 && opt.persp) {
      const [p0, p1] = K[0], [p3, p2] = K[1], dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0], dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1], D = dx1 * dy2 - dx2 * dy1;
      if (abs(D) > 1e-9) { const g = (sx * dy2 - dx2 * sy) / D, h = (dx1 * sy - sx * dy1) / D, A = [p1[0] - p0[0] + g * p1[0], p3[0] - p0[0] + h * p3[0], p0[0], p1[1] - p0[1] + g * p1[1], p3[1] - p0[1] + h * p3[1], p0[1]]; if (min(1, 1 + g, 1 + h, 1 + g + h) > .02) return (x, y) => { const u = (x - b.x) / b.w, v = (y - b.y) / b.h, w = max(.02, g * u + h * v + 1); return [(A[0] * u + A[1] * v + A[2]) / w, (A[3] * u + A[4] * v + A[5]) / w]; }; }
    }
    const cr = (a, b_, c, d, t) => b_ + .5 * t * (c - a + t * (2 * a - 5 * b_ + 4 * c - d + t * (3 * (b_ - c) + d - a))), row = (j, i, k) => { const G = K[j]; return i < 0 ? 2 * G[0][k] - G[1][k] : i > n ? 2 * G[n][k] - G[n - 1][k] : G[i][k]; }, at2 = (j, i, k) => j < 0 ? 2 * row(0, i, k) - row(1, i, k) : j > n ? 2 * row(n, i, k) - row(n - 1, i, k) : row(j, i, k);
    return (x, y) => { const u = (x - b.x) / b.w * n, v = (y - b.y) / b.h * n, i = max(0, min(n - 1, Math.floor(u))), j = max(0, min(n - 1, Math.floor(v))), s = u - i, t = v - j, o = [0, 0]; for (let k = 0; k < 2; k++) { if (n === 1) { o[k] = (1 - t) * ((1 - s) * K[0][0][k] + s * K[0][1][k]) + t * ((1 - s) * K[1][0][k] + s * K[1][1][k]); continue; } const r = [-1, 0, 1, 2].map(q => cr(at2(j + q, i - 1, k), at2(j + q, i, k), at2(j + q, i + 1, k), at2(j + q, i + 2, k), s)); o[k] = cr(...r, t); } return o; };
  }
  T0.net = {
    name: "Net", key: "Shift+G", hint: "Drag the knots: everything inside bends with them. Shift: a whole row or column", icon: I('<path d="M4 5c5-2 11 2 16 0M4 12c5-2 11 2 16 0M4 19c5-2 11 2 16 0M4 5v14M12 5.2v14M20 5v14"/>'), start() { netLoad(); if (!nt.K) say("Select shapes first"); }, reload() { if (!nt.moved && !drag) netLoad(); },
    bar: () => [["s", "net", "Knots", { 1: "Four corners", 2: "3 × 3", 3: "4 × 4", 4: "5 × 5" }], ...(+opt.net === 1 ? [["c", "persp", "Perspective"]] : []), ["b", "again", "New net", () => { netLoad(); paint(); }, true]], changed(k) { if (k === "net") netLoad(); },
    pick(p) { if (!nt.K) return null; for (let j = 0; j <= nt.n; j++) for (let i = 0; i <= nt.n; i++) if (hypot(nt.K[j][i][0] - p.x, nt.K[j][i][1] - p.y) < P(10)) return { i, j }; return null; },
    down(p, e) { const h = this.pick(p); if (!h) { const s = hitShape(p); if (s && !chosen().includes(s)) { nt.moved = false; host.select([s]); host.done(); netLoad(); } return; } drag = { kind: "nt", ...h, x: p.x, y: p.y, K0: clone(nt.K), row: e.shiftKey }; },
    move(p) { if (!drag) { hover = this.pick(p); layer.style.cursor = hover ? "move" : "default"; return; } const dx = p.x - drag.x, dy = p.y - drag.y, flat = abs(dy) > abs(dx); drag.on = true; nt.K = clone(drag.K0); for (let j = 0; j <= nt.n; j++) for (let i = 0; i <= nt.n; i++) if (drag.row ? (flat ? j === drag.j : i === drag.i) : i === drag.i && j === drag.j) { nt.K[j][i][0] += dx; nt.K[j][i][1] += dy; } const f = netMap(); nt.now = nt.src.map(o => V.deform(o.cs, f, max(.05, P(.4)))); },
    up() { const on = drag?.on; drag = null; if (!on) return; host.push(); nt.moved = true; const f = netMap(); for (const o of nt.src) { setGeo(o.s, V.neat(V.deform(o.cs, f, max(.03, P(.15))), max(.03, P(.15)))); delete o.s.parts; delete o.s.cnr; } nt.now = null; host.done(); }, stop() { nt.K = null; nt.now = null; nt.moved = false; },
    draw() { if (!nt.K) return ""; let m = (nt.now || []).map(c => outlineOf(c, "#F0308A", 1.4)).join(""); const f = netMap(), { b, n } = nt, L = []; for (let k = 0; k <= n; k++) { const A = [], B = []; for (let t = 0; t <= 24; t++) { A.push(f(b.x + b.w * t / 24, b.y + b.h * k / n)); B.push(f(b.x + b.w * k / n, b.y + b.h * t / 24)); } L.push(A, B); } m += `<path d="${L.map(l => "M" + l.map(q => q[0].toFixed(2) + " " + q[1].toFixed(2)).join("L")).join("")}" fill="none" stroke="#3D6BFF" stroke-width="${P(1.2)}"/>`; for (const r of nt.K) for (const k of r) m += dot(k[0], k[1], 5, "#fff"); return m; },
  };

  /* ----- corners on the object ----- */
  const cn = { L: [] };
  const sharp = cs => { const o = []; let id = 0; cs.forEach((c, ci) => c.segs.forEach((s, i) => { const k = id++, n = c.segs.length; if (!c.closed && i === 0) return; const a = V.dir(c.segs[(i - 1 + n) % n], 1), b = V.dir(s, 0), d = a[0] * b[0] + a[1] * b[1]; if (d > .995 || n < 2) return; let vx = b[0] - a[0], vy = b[1] - a[1]; const l = hypot(vx, vy) || 1; o.push({ id: k, x: s[0], y: s[1], vx: vx / l, vy: vy / l, k: sqrt(2 / max(1e-6, 1 - d)) }); })); return o; };
  const cnLoad = () => { cn.L = chosen().slice(0, 40).map(s => { const was = s.cnr && s.cnr.key === sig(s) ? s.cnr : null, cs = was ? V.transform(ptsToContours(was.subs, was.w, was.h), was.f ? mul(frameOf(s), was.f) : frameOf(s)) : raw(s); return { s, cs, r: was ? { ...was.r } : {}, kind: was?.kind, C: sharp(cs) }; }); };
  const sig = s => { const p = host.subs(s); return p ? p.map(c => c.pts.length).join() + "/" + round(s.w * 100) + "/" + round(s.h * 100) : ""; };
  T0.corners = {
    name: "Corners", key: "C", hint: "Drag a dot inward to round the corners. Alt: only that corner. It can be changed again later", icon: I('<path d="M4 20V12a8 8 0 018-8h8"/><circle cx="9" cy="9" r="1.7" fill="currentColor"/>'), start: cnLoad, reload: cnLoad, bar: () => [["s", "ckind", "", { round: "Round", cut: "Cut", bite: "Inward" }], ["b", "zero", "Sharp again", () => { host.push(); for (const o of cn.L) { o.r = {}; cnStore(o); } host.done(); cnLoad(); paint(); }, true]],
    changed(k) { if (k === "ckind" && cn.L.some(o => Object.values(o.r).some(v => v > 0))) { host.push(); for (const o of cn.L) { o.kind = opt.ckind; cnStore(o); } host.done(); cnLoad(); } },
    spot(o, c) { const r = o.r[c.id] || 0, d = P(14) + r * (c.k - 1) + r * .3; return [c.x + c.vx * d, c.y + c.vy * d]; },
    pick(p) { for (const o of cn.L) for (const c of o.C) { const q = this.spot(o, c); if (hypot(q[0] - p.x, q[1] - p.y) < P(9)) return { o, c }; } return null; },
    down(p, e) { const h = this.pick(p); if (!h) { const s = hitShape(p); if (s) { host.select([s]); host.done(); cnLoad(); } return; } drag = { kind: "c", ...h, x: p.x, y: p.y, r0: h.o.r[h.c.id] || 0, one: e.altKey }; },
    move(p) { if (!drag) { hover = this.pick(p); layer.style.cursor = hover ? "grab" : "default"; return; } const d = (p.x - drag.x) * drag.c.vx + (p.y - drag.y) * drag.c.vy, r = max(0, drag.r0 + d / (drag.c.k - 1 + .3)); drag.on = true; drag.r = r; if (drag.one) drag.o.r[drag.c.id] = r; else for (const o of cn.L) for (const c of o.C) o.r[c.id] = r; },
    up() { if (!drag) return; const on = drag.on; drag = null; if (!on) return; host.push(); for (const o of cn.L) { o.kind = opt.ckind; cnStore(o); } host.done(); cnLoad(); },
    draw() { let m = ""; for (const o of cn.L) { m += outlineOf(drag ? V.roundCorners(o.cs, i => o.r[i] || 0, opt.ckind) : drawn(o.s), "#3D6BFF", 1.5); for (const c of o.C) { const q = this.spot(o, c); m += dot(q[0], q[1], 4.4, hover?.c === c ? "#3D6BFF" : "#fff"); } } if (drag?.on) m += label(drag.c.x, drag.c.y, round(drag.r * 10) / 10 + ""); return m; },
  };
  function cnStore(o) { const s = o.s, any = Object.values(o.r).some(v => v > 0), src = o.cs; if (!any) { setGeo(s, src); delete s.cnr; return; } const cs = V.roundCorners(src, i => o.r[i] || 0, o.kind || "round"); setGeo(s, cs); const L = V.transform(src, inv(frameOf(s))); host.corners0?.(s); s.cnr = { subs: L.map(c => ({ closed: c.closed, pts: V.toPts(c) })), w: 1, h: 1, r: o.r, kind: o.kind || "round" }; s.cnr.key = sig(s); }
  const label = (x, y, t) => `<g transform="translate(${x + P(10)} ${y - P(12)}) scale(${P(1)})"><rect x="0" y="-15" width="${t.length * 7 + 12}" height="20" rx="5" fill="#171A21"/><text x="6" y="0" font-size="12" font-family="Inter,system-ui,sans-serif" fill="#fff">${esc(t)}</text></g>`;

  /* ----- the width of a line, by hand ----- */
  const wd = { s: null };
  const wdStops = s => { const w = host.widths(s); return w && w.length ? clone(w) : [{ t: 0, w: 1 }, { t: 1, w: 1 }]; };
  const wAt = (S, t) => { S = S.slice().sort((a, b) => a.t - b.t); if (t <= S[0].t) return S[0].w; for (let i = 1; i < S.length; i++) if (t <= S[i].t) { const a = S[i - 1], b = S[i], u = (t - a.t) / max(1e-9, b.t - a.t); return a.w + (b.w - a.w) * u; } return last(S).w; };
  T0.width = {
    name: "Line width", key: "Shift+L", hint: "Drag out from a line to make it thicker there. Double-click a point to take it away", icon: I('<path d="M3 12c5-7 13-7 18 0-5 7-13 7-18 0z"/><path d="M12 6v12" stroke-dasharray="2 2"/>'),
    start() { if (!chosen().some(s => host.line(s).width > 0)) say("Select a shape with a line first"); }, bar: () => [["b", "even", "Even again", () => { host.push(); for (const s of chosen()) host.setWidths(s, null); host.done(); paint(); }, true]],
    pick(p) { let b = null; for (const s of chosen()) { const W = host.line(s).width; if (!(W > 0)) continue; const cs = drawn(s), n = V.nearest(cs, p.x, p.y), k = V.walker(cs); if (!n) continue; const lens = cs.flatMap((c, i) => c.segs.map((q, j) => [i, j, V.segLen(q)])); let L = 0; for (const [i, j, l] of lens) { if (i === n.contour && j === n.seg) { L += V.segLen(cs[i].segs[j], 0, n.t); break; } L += l; } const t = L / k.total, S = wdStops(s), reach = W * wAt(S, t) / 2 + P(12); if (n.d < reach && (!b || n.d < b.n.d)) { let i = S.findIndex(q => abs(q.t - t) * k.total < P(9)); b = { s, n, t: i >= 0 ? S[i].t : t, i, S, W, L: k.total }; } } return b; },
    down(p) { const h = this.pick(p); if (!h) return; let i = h.i; if (i < 0) { h.S.push({ t: h.t, w: wAt(h.S, h.t) }); h.S.sort((a, b) => a.t - b.t); i = h.S.findIndex(q => q.t === h.t); } const c = V.walker(drawn(h.s)).at(h.S[i].t * h.L); drag = { kind: "wd", ...h, i, c, off: V.nearest(drawn(h.s), p.x, p.y).d - h.S[i].w * h.W / 2 }; },
    move(p) { if (!drag) { hover = this.pick(p); layer.style.cursor = hover ? "ns-resize" : "default"; return; } drag.on = true; const n = [-sin(drag.c.a), cos(drag.c.a)], d = abs((p.x - drag.c.x) * n[0] + (p.y - drag.c.y) * n[1]); drag.S[drag.i].w = max(.02, min(20, (d - (drag.off > 0 && drag.off < P(12) ? drag.off : 0)) * 2 / drag.W)); },
    up() { const d = drag; drag = null; if (!d?.on) return; host.push(); host.setWidths(d.s, d.S); host.done(); }, dbl(p) { const h = this.pick(p); if (!h || h.i <= 0 || h.i >= h.S.length - 1) return; host.push(); h.S.splice(h.i, 1); host.setWidths(h.s, h.S); host.done(); },
    draw() { let m = ""; for (const s of chosen()) { const W = host.line(s).width; if (!(W > 0)) continue; const cs = drawn(s), S = drag?.s === s ? drag.S : wdStops(s), k = V.walker(cs); m += outlineOf(cs, "#3D6BFF", 1); if (drag?.s === s) m += `<path d="${V.toD(V.outline(cs, { at: u => { const r = W * wAt(S, u) / 2; return [r, r]; }, join: "round" }), 1)}" fill="#3D6BFF" fill-opacity=".25" fill-rule="evenodd"/>`; for (const q of S) { const c = k.at(q.t * k.total * (1 - 1e-9)), r = W * q.w / 2, n = [-sin(c.a), cos(c.a)]; m += `<path d="M${c.x + n[0] * r} ${c.y + n[1] * r}L${c.x - n[0] * r} ${c.y - n[1] * r}" stroke="#3D6BFF" stroke-width="${P(1)}"/>` + dot(c.x + n[0] * r, c.y + n[1] * r, 3.4, "#fff") + dot(c.x - n[0] * r, c.y - n[1] * r, 3.4, "#fff"); } } if (hover?.n && !drag) m += dot(hover.n.x, hover.n.y, 4, "#3D6BFF"); return m; },
  };

  /* ----- gradient on the object ----- */
  const gr = { slot: 0, stop: 0 };
  const grOf = () => { const s = chosen0().find(q => host.canGrad(q)); if (!s) return null; const [t, k] = GRADS[gr.slot]; return { s, t, k, g: s[t] === "gradient" && s[k] ? s[k] : null }; };
  const grSet = (o, f) => { if (!o.g) { const c = host.fillOf(o.s) || "#3D6BFF"; o.s[o.t] = "gradient"; o.s[o.k] = o.g = { type: "linear", angle: 90, stops: [{ color: c, pos: 0 }, { color: mix(c, "#ffffff", .75), pos: 100 }] }; } o.g.m = gradM(o.g).slice(); f && f(o.g); };
  T0.gradient = {
    name: "Gradient", key: "G", hint: "Drag across the shape. Drag the dots to move colours, click one to change it, double-click for a new one, pull one away to take it out", icon: I('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M6 18L18 6"/><circle cx="6" cy="18" r="2.2" fill="currentColor"/><circle cx="18" cy="6" r="2.2"/>'),
    start() { gr.stop = 0; if (!grOf()) say("Select a shape to give it a gradient"); }, stop: () => pop(null),
    bar() { const o = grOf(); return [["s", "gtype", "", { linear: "Straight", radial: "Round", conic: "Around", points: "Free colours" }, o?.g?.type || "linear"], ["s", "gslot", "", { 0: "Fill", 1: "Line" }, gr.slot], ["b", "turn", "Swap ends", () => { const o = grOf(); if (!o?.g) return; host.push(); o.g.stops = o.g.stops.map(q => ({ ...q, pos: 100 - q.pos })).reverse(); host.done(); paint(); }, !!o?.g], ["b", "off", "Plain colour", () => { const o = grOf(); if (!o?.g) return; host.push(); o.s[o.t] = "solid"; host.done(); refreshBar(); paint(); }, !!o?.g]]; },
    changed(k, v) { if (k === "gslot") { gr.slot = +v; refreshBar(); return; } if (k === "gtype") { const o = grOf(); if (!o) return; host.push(); grSet(o); const g = o.g, m = gradM(g); if (g.type !== v) { if (v === "points") { if (!g.pts) g.pts = window.FCGradient.points(g); } else if (g.type === "points") g.m = gradM({ type: v, angle: 90 }); else if (v !== "linear" && g.type === "linear") g.m = [m[0] / 2, m[1] / 2, m[2] / 2, m[3] / 2, m[4] + m[0] / 2, m[5] + m[1] / 2]; else if (v === "linear") g.m = [m[0] * 2, m[1] * 2, m[2] * 2, m[3] * 2, m[4] - m[0], m[5] - m[1]]; g.type = v; } host.done(); refreshBar(); } },
    pts(o) { if (o.g.type === "points") { const U = unitOf(o.s); return { U, S: o.g.pts.map(q => ap(U, q.x, q.y)) }; } const M = mul(unitOf(o.s), gradM(o.g)), A = ap(M, 0, 0), B = ap(M, 1, 0), C = ap(M, 0, 1); return { M, A, B, C, S: o.g.stops.map(q => o.g.type === "conic" ? [A[0] + (B[0] - A[0]) * cos(q.pos / 50 * PI) + (C[0] - A[0]) * sin(q.pos / 50 * PI), A[1] + (B[1] - A[1]) * cos(q.pos / 50 * PI) + (C[1] - A[1]) * sin(q.pos / 50 * PI)] : [A[0] + (B[0] - A[0]) * q.pos / 100, A[1] + (B[1] - A[1]) * q.pos / 100]) }; },
    pick(p) { const o = grOf(); if (!o?.g) return null; const q = this.pts(o), d = (a) => hypot(a[0] - p.x, a[1] - p.y); for (let i = q.S.length - 1; i >= 0; i--) if (d(q.S[i]) < P(9)) return { o, q, k: "s", i }; if (o.g.type === "points") return null; if (d(q.A) < P(12)) return { o, q, k: "a" }; if (d(q.B) < P(14)) return { o, q, k: "b" }; if (o.g.type === "radial" && d(q.C) < P(10)) return { o, q, k: "c" }; const n = V.nearestOnSeg([...q.A, ...q.B], p.x, p.y); return n.d < P(7) && o.g.type !== "conic" ? { o, q, k: "l", t: n.t } : null; },
    down(p, e) { const h = this.pick(p); pop(null); if (h && h.k !== "l") { if (h.k === "s") gr.stop = h.i; drag = { kind: "g", ...h, x: p.x, y: p.y, was: clone(h.o.g) }; return; } if (h) { drag = { kind: "gl" }; return; } const s = hitShape(p); if (s && !chosen0().includes(s) && host.canGrad(s)) { host.select([s]); host.done(); refreshBar(); return; } const o = grOf(); if (o && o.g?.type !== "points") drag = { kind: "gn", o, x: p.x, y: p.y }; },
    move(p, e) {
      if (!drag) { layer.style.cursor = this.pick(p) ? "pointer" : "crosshair"; return; } if (drag.kind === "gl") return; if (!drag.on) { if (hypot(p.x - drag.x, p.y - drag.y) < P(3)) return; host.push(); drag.on = true; grSet(drag.o); }
      const o = drag.o, U = inv(unitOf(o.s)), g = o.g, put = (A, B, ratio) => { const dx = B[0] - A[0], dy = B[1] - A[1], C = [A[0] - dy * ratio, A[1] + dx * ratio]; const a = ap(U, ...A), b = ap(U, ...B), c = ap(U, ...C); g.m = [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], a[0], a[1]]; };
      if (g.type === "points") { const a = ap(U, p.x, p.y), s = g.pts[drag.i]; s.x = max(-.3, min(1.3, a[0])); s.y = max(-.3, min(1.3, a[1])); host.live(o.s); return; }
      if (drag.kind === "gn") { let q = p; if (e.shiftKey) q = angle45(drag, p); if (hypot(q.x - drag.x, q.y - drag.y) > P(2)) put([drag.x, drag.y], [q.x, q.y], 1); host.live(o.s); return; }
      const { A, B, C } = drag.q, rat = hypot(C[0] - A[0], C[1] - A[1]) / (hypot(B[0] - A[0], B[1] - A[1]) || 1); let q = p;
      if (drag.k === "s") { const s = g.stops[drag.i]; if (g.type === "conic") { const l = ap(inv(drag.q.M), p.x, p.y); s.pos = ((atan2(l[1], l[0]) / PI * 50) + 100) % 100; } else { const L = hypot(B[0] - A[0], B[1] - A[1]) || 1, ux = (B[0] - A[0]) / L, uy = (B[1] - A[1]) / L, t = ((p.x - A[0]) * ux + (p.y - A[1]) * uy) / L, off = abs((p.x - A[0]) * uy - (p.y - A[1]) * ux); drag.away = off > P(40) && g.stops.length > 2; s.pos = round(max(0, min(1, t)) * 1000) / 10; } }
      else if (drag.k === "a") { const dx = p.x - A[0], dy = p.y - A[1]; if (g.type === "linear") put([p.x, p.y], B, 1); else { const m = drag.was.m || gradM(drag.was), a = ap(U, A[0] + dx, A[1] + dy), z0 = ap(U, ...A); g.m = [...m.slice(0, 4), m[4] + a[0] - z0[0], m[5] + a[1] - z0[1]]; } }
      else if (drag.k === "b") { if (e.shiftKey) q = angle45({ x: A[0], y: A[1] }, p); put(A, [q.x, q.y], rat); } else if (drag.k === "c") { const L = hypot(B[0] - A[0], B[1] - A[1]) || 1, d = abs((p.x - A[0]) * (B[1] - A[1]) - (p.y - A[1]) * (B[0] - A[0])) / L; put(A, B, max(.02, d / L)); } host.live(o.s);
    },
    up(p) { const d = drag; drag = null; if (!d) return; if (d.on) { if (d.o.g.type === "points") { } else if (d.away) { d.o.g.stops.splice(d.i, 1); gr.stop = 0; } else if (d.k === "s") { const s = d.o.g.stops[d.i]; d.o.g.stops.sort((a, b) => a.pos - b.pos); gr.stop = d.o.g.stops.indexOf(s); } host.done(); refreshBar(); } else if (d.kind === "g" && d.k === "s") pop(d.o, d.i); },
    dbl(p) { const h = this.pick(p), w = grOf(); if (!h && w?.g?.type === "points") { const a = ap(inv(unitOf(w.s)), p.x, p.y), n = [...w.g.pts].sort((u, v) => hypot(u.x - a[0], u.y - a[1]) - hypot(v.x - a[0], v.y - a[1])); host.push(); w.g.pts.push({ x: a[0], y: a[1], color: mix(n[0].color, n[1]?.color || "#ffffff", .5) }); gr.stop = w.g.pts.length - 1; host.done(); paint(); pop(grOf(), gr.stop); return; } if (h?.k !== "l") return; host.push(); grSet(h.o); const S = h.o.g.stops, pos = round(h.t * 1000) / 10, a = [...S].reverse().find(q => q.pos <= pos) || S[0], b = S.find(q => q.pos >= pos) || last(S), t = b.pos > a.pos ? (pos - a.pos) / (b.pos - a.pos) : 0, n = { color: mix(a.color, b.color, t), pos }; if (a.a != null || b.a != null) n.a = (a.a ?? 1) + ((b.a ?? 1) - (a.a ?? 1)) * t; S.push(n); S.sort((x, y) => x.pos - y.pos); gr.stop = S.indexOf(n); host.done(); paint(); pop(grOf(), gr.stop); },
    press(e) { if ((e.key === "Delete" || e.key === "Backspace")) { const o = grOf(); const L = o?.g && (o.g.type === "points" ? o.g.pts : o.g.stops); if (L && L.length > 2) { host.push(); L.splice(gr.stop, 1); gr.stop = 0; host.done(); paint(); } return true; } },
    draw() { const o = grOf(); if (!o) return ""; let m = outlineOf(boxLine(o.s, true), "#3D6BFF", 1, `stroke-opacity=".6"`); if (!o.g) return m; const q = this.pts(o); if (o.g.type === "points") return m + o.g.pts.map((s, i) => { const c = q.S[i]; return `<circle cx="${c[0]}" cy="${c[1]}" r="${P(i === gr.stop ? 9 : 7.5)}" fill="#fff" stroke="${i === gr.stop ? "#3D6BFF" : "#171A21"}" stroke-width="${P(i === gr.stop ? 2.4 : 1.3)}"/><circle cx="${c[0]}" cy="${c[1]}" r="${P(5)}" fill="${esc(s.color)}"/>`; }).join(""); if (o.g.type === "conic" || o.g.type === "radial") { const [A, B, C] = [q.A, q.B, q.C], k = 24, Q = []; for (let i = 0; i < k; i++) { const a = i / k * 2 * PI; Q.push([A[0] + (B[0] - A[0]) * cos(a) + (C[0] - A[0]) * sin(a), A[1] + (B[1] - A[1]) * cos(a) + (C[1] - A[1]) * sin(a)]); } m += outlineOf([V.through(Q.map(v => ({ x: v[0], y: v[1] })), true)], "#fff", 2.6) + outlineOf([V.through(Q.map(v => ({ x: v[0], y: v[1] })), true)], "#171A21", 1, `stroke-dasharray="${P(4)} ${P(3)}"`); if (o.g.type === "radial") m += dot(...C, 4, "#fff"); }
      m += `<path d="M${q.A}L${q.B}" stroke="#fff" stroke-width="${P(4.5)}"/><path d="M${q.A}L${q.B}" stroke="#171A21" stroke-width="${P(1.6)}"/>` + `<circle cx="${q.A[0]}" cy="${q.A[1]}" r="${P(10)}" fill="none" stroke="#171A21" stroke-width="${P(1.4)}"/><rect x="${q.B[0] - P(10)}" y="${q.B[1] - P(10)}" width="${P(20)}" height="${P(20)}" rx="${P(3)}" fill="none" stroke="#171A21" stroke-width="${P(1.4)}"/>`; o.g.stops.forEach((s, i) => { if (drag?.away && drag.i === i) return; const c = q.S[i]; m += `<circle cx="${c[0]}" cy="${c[1]}" r="${P(i === gr.stop ? 7.5 : 6)}" fill="#fff" stroke="${i === gr.stop ? "#3D6BFF" : "#171A21"}" stroke-width="${P(i === gr.stop ? 2.4 : 1.3)}"/><circle cx="${c[0]}" cy="${c[1]}" r="${P(4)}" fill="${esc(s.color)}" fill-opacity="${s.a ?? 1}"/>`; }); return m; },
  };
  let popEl = null;
  function pop(o, i) { popEl?.remove(); popEl = null; if (!o) return; const free = o.g.type === "points", L = free ? o.g.pts : o.g.stops, s = L[i], c = T0.gradient.pts(o).S[i], v = host.view(); popEl = document.createElement("div"); popEl.className = "fcdPop"; popEl.innerHTML = `<input type="color" value="${esc(/^#[0-9a-f]{6}$/i.test(s.color) ? s.color : "#000000")}" aria-label="Colour"><label>Visible <input type="range" min="0" max="100" value="${round((s.a ?? 1) * 100)}" aria-label="Opacity"></label>${free ? `<label>Reach <input type="range" min="20" max="400" value="${round((s.k ?? 1) * 100)}" aria-label="Reach"></label>` : ""}<button title="Take this colour out" ${L.length < 3 ? "disabled" : ""}>✕</button>`; let first = true; const a = popEl.children[0], b = popEl.children[1], x = popEl.lastElementChild, go = f => { if (first) { host.push(); first = false; } f(); host.live(o.s); paint(); }; a.oninput = () => go(() => s.color = a.value); b.querySelector("input").oninput = e => go(() => { s.a = +e.target.value / 100; if (s.a === 1) delete s.a; }); if (free) popEl.children[2].querySelector("input").oninput = e => go(() => s.k = +e.target.value / 100); popEl.addEventListener("change", () => { if (!first) { host.done(); first = true; } }); x.onclick = () => { host.push(); L.splice(i, 1); gr.stop = 0; host.done(); pop(null); paint(); }; popEl.addEventListener("keydown", e => e.stopPropagation()); popEl.addEventListener("pointerdown", e => e.stopPropagation()); popEl.style.left = max(4, min(host.stage.clientWidth - 250, c[0] * v.z + v.x + 14)) + "px"; popEl.style.top = max(4, min(host.stage.clientHeight - 50, c[1] * v.z + v.y + 14)) + "px"; host.stage.append(popEl); }

  /* ----- measure ----- */
  const ms = { l: null };
  T0.measure = {
    name: "Measure", key: "Shift+R", hint: "Drag from one place to another. It snaps to points", icon: I('<path d="M3 17L17 3l4 4L7 21zM8 12l2 2M11 9l2 2M14 6l2 2"/>'), bar: () => [["b", "keep", "Keep as a dimension", () => { if (ms.l) host.dimension(ms.l[0], ms.l[1]); ms.l = null; paint(); }, !!ms.l && !!host.dimension]],
    down(p, e) { ms.near = anchorsOf(); const q = snap(p, ms.near, e.ctrlKey); ms.l = [q, q]; drag = { kind: "ms" }; }, move(p, e) { layer.style.cursor = "crosshair"; if (!drag) { snap(p, ms.near ||= anchorsOf(), e.ctrlKey); return; } ms.l[1] = e.shiftKey ? angle45(ms.l[0], p) : snap(p, ms.near, e.ctrlKey); }, up() { drag = null; guides = []; if (ms.l && hypot(ms.l[1].x - ms.l[0].x, ms.l[1].y - ms.l[0].y) < P(3)) ms.l = null; refreshBar(); }, stop() { ms.l = null; ms.near = null; },
    draw() { if (!ms.l) return ""; const [a, b] = ms.l, d = hypot(b.x - a.x, b.y - a.y), t = -atan2(b.y - a.y, b.x - a.x) * 180 / PI; return `<path d="M${a.x} ${a.y}L${b.x} ${b.y}" stroke="#F0308A" stroke-width="${P(1.8)}"/><path d="M${a.x} ${a.y}H${b.x}V${b.y}" fill="none" stroke="#F0308A" stroke-width="${P(.9)}" stroke-dasharray="${P(4)} ${P(3)}"/>` + dot(a.x, a.y, 3.5, "#fff") + dot(b.x, b.y, 3.5, "#fff") + label(b.x, b.y, `${host.unit(d)}  ·  ${round(((t % 360) + 360) % 360 * 10) / 10}°  ·  ↔ ${host.unit(abs(b.x - a.x))}  ↕ ${host.unit(abs(b.y - a.y))}`); },
  };

  /* ================= running ================= */
  let spaceDown = false, lastView = "", watching = false;
  function use(id, quiet) {
    if (dlg && id) closeDlg(); if (tool && T.stop) { const t = T; tool === id || t.stop(); } if (tool === id && id) id = null; drag = null; hover = null; guides = []; free.P = null; tool = id || null; T = id ? T0[id] : null; layer.classList.toggle("on", !!T); layer.style.cursor = "crosshair"; if (T?.start) T.start(); refreshBar(); paint(); host.toolChanged?.(tool); watch();
  }
  function refreshBar() {
    bar.classList.toggle("on", !!T); if (!T) { bar.textContent = ""; return; } const items = (T.bar?.() || []); ctl = {};
    bar.innerHTML = `<b>${T.name}</b>` + (items.length ? "<i></i>" : "") + `<span class="items">` + items.map(b => { if (b[0] === "i") return "<i></i>"; if (b[0] === "b") { ctl[b[1]] = b[3]; return `<button data-b="${b[1]}" ${b[4] ? "" : "disabled"}>${esc(b[2])}</button>`; } if (b[0] === "r") return `<label>${esc(b[2])}<input type="range" data-o="${b[1]}" min="${b[3]}" max="${b[4]}" step="${b[5]}" value="${opt[b[1]]}" aria-label="${esc(b[2])}"><output>${opt[b[1]]}</output></label>`; if (b[0] === "c") return `<label><input type="checkbox" data-o="${b[1]}" ${opt[b[1]] ? "checked" : ""}>${esc(b[2])}</label>`; if (b[0] === "k") return `<label>${esc(b[2])}<input type="color" data-o="${b[1]}" value="${esc(opt[b[1]])}"></label>`; const v = b[4] ?? opt[b[1]]; return `<label>${esc(b[2])}<select data-o="${b[1]}" aria-label="${esc(b[2] || T.name)}">${Object.entries(b[3]).map(([k, w]) => `<option value="${k}" ${String(v) === k ? "selected" : ""}>${esc(w)}</option>`).join("")}</select></label>`; }).join("") + `</span><i></i><span class="hint" title="${esc(T.hint)}">${esc(T.hint)}</span><button data-done title="Leave this tool (Esc)">Done</button>`;
  }
  bar.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if ("done" in b.dataset) use(null); else ctl[b.dataset.b]?.(); });
  bar.addEventListener("input", e => { const k = e.target.dataset.o; if (!k) return; const v = e.target.type === "checkbox" ? e.target.checked : e.target.type === "range" ? +e.target.value : e.target.value; if (k in opt) opt[k] = v; const out = e.target.nextElementSibling; if (out?.tagName === "OUTPUT") out.textContent = v; T.changed?.(k, v); if (e.target.tagName === "SELECT") refreshBar(); paint(); });
  bar.addEventListener("keydown", e => { if (e.key !== "Escape") e.stopPropagation(); }); bar.addEventListener("pointerdown", e => e.stopPropagation());
  function paint() { const v = host.view(); g.setAttribute("transform", `translate(${v.x} ${v.y}) scale(${v.z})`); lastView = v.x + "," + v.y + "," + v.z; g.innerHTML = (T?.draw?.() || "") + guideMarks() + (dlg ? dlg.preview() : ""); }
  function watch() { if (watching) return; watching = true; const f = () => { if (!T && !dlg) { watching = false; return; } const v = host.view(); if (v.x + "," + v.y + "," + v.z !== lastView) paint(); requestAnimationFrame(f); }; requestAnimationFrame(f); }
  let pid = null;
  layer.addEventListener("pointerdown", e => {
    if (!T) return; if (e.button === 1 || (e.button === 0 && spaceDown && !pen.pts) || e.pointerType === "touch" && pid != null) { host.pan?.(e); return; } if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); pid = e.pointerId; try { layer.setPointerCapture(pid); } catch (x) { } const p = world(e); T.move?.(p, e); T.down?.(p, e); paint();
  });
  layer.addEventListener("pointermove", e => { if (!T || (pid != null && e.pointerId !== pid)) return; T.move?.(world(e), e); paint(); });
  const end = e => { if (!T || e.pointerId !== pid) return; pid = null; T.up?.(world(e), e); if (drag && T !== T0.pen) drag = null; paint(); };
  layer.addEventListener("pointerup", end); layer.addEventListener("pointercancel", end); layer.addEventListener("dblclick", e => { if (!T?.dbl) return; e.stopPropagation(); T.dbl(world(e), e); paint(); });
  layer.addEventListener("contextmenu", e => { if (T) e.preventDefault(); }); layer.addEventListener("wheel", e => host.wheel?.(e), { passive: false });
  const typing = e => { const t = e.composedPath?.()[0] || e.target; return t?.closest?.("input:not([type=range]):not([type=checkbox]):not([type=color]),textarea,select,[contenteditable=true],[contenteditable='']"); };
  window.addEventListener("keydown", e => {
    if (e.key === " " && T && !typing(e)) { spaceDown = true; e.preventDefault(); e.stopImmediatePropagation(); return; } if (dlg && e.key === "Escape") { closeDlg(); e.stopImmediatePropagation(); e.preventDefault(); return; } if (host.quiet?.() || typing(e)) return;
    if (T) { if (T.press?.(e)) { e.preventDefault(); e.stopImmediatePropagation(); paint(); return; } if (e.key === "Escape") { use(null); e.preventDefault(); e.stopImmediatePropagation(); return; } if ((e.key === "[" || e.key === "]") && !e.ctrlKey) { const k = { eraser: "esize", brush: "bsize", smooth: "ssize", warp: "wsize" }[tool]; if (k) { opt[k] = max(1, round(opt[k] * (e.key === "]" ? 1.2 : 1 / 1.2) + (e.key === "]" ? 1 : -1))); refreshBar(); paint(); e.preventDefault(); e.stopImmediatePropagation(); return; } } if (e.key.toLowerCase() === "v" && !e.ctrlKey && !e.metaKey && !e.altKey) { use(null); } }
    if (e.ctrlKey || e.metaKey || e.altKey) return; const k = (e.shiftKey ? "Shift+" : "") + e.key.toUpperCase(), id = Object.keys(T0).find(i => T0[i].key === k); if (id && host.keyOK?.(id, e) !== false) { use(id); e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  window.addEventListener("keyup", e => { if (e.key === " ") spaceDown = false; }, true); window.addEventListener("blur", () => { spaceDown = false; });
  /* after undo, or when something else changed the drawing */
  function refresh() { if (drag) return; if (T?.reload) T.reload(); if (T) { refreshBar(); paint(); } }

  /* a drawing from another program: every part becomes a shape, a text or a picture, in one group */
  const placeSVG = (text, at) => placeScene(readSVG(text), at);
  function placeScene(S, at) {
    if (!S.items.length) { say("There is nothing in this drawing that can be shown"); return []; } const kx = at?.w ? at.w / S.w : at?.k || 1, ky = at?.h ? at.h / S.h : kx, T1 = mul(at?.m || [1, 0, 0, 1, at?.x || 0, at?.y || 0], [kx, 0, 0, ky, 0, 0]), kk = sqrt(abs(T1[0] * T1[3] - T1[1] * T1[2])), out = [], G = S.items.length > 1 && !at?.loose ? host.newGroup() : null; let G2 = null;
    for (const o of S.items) { let s = null;
      if (o.para) { s = host.freshText(o); const q = host.words(s, o, kk), a = atan2(T1[1], T1[0]) + o.ang, [px, py] = ap(T1, o.x, o.y), dx = q.dx + s.w / 2, dy = s.h / 2 - q.base, c = cos(a), n = sin(a); s.x = px + dx * c - dy * n - s.w / 2; s.y = py + dx * n + dy * c - s.h / 2; s.rot = round(((a * 180 / PI) % 360 + 360) % 360 * 100) / 100; if (G) host.setGroup(s, G); out.push(s); continue; }
      if (o.kind === "path") { const cs = V.transform(o.paths, T1); s = host.fresh(cs, true); if (!setGeo(s, cs)) continue; host.dress(s, { ...o, width: o.width * kk, dash: o.dash && o.dash.map(v => v * kk) }); for (const [t, k, v] of [["fillType", "grad", o.grad], ["strokeType", "strokeGrad", o.strokeGrad]]) if (v) { s[t] = "gradient"; { const m = mul(inv(unitOf(s)), mul(T1, v.page)); s[k] = v.type === "points" ? { type: "points", stops: v.stops, pts: v.pts.map(p => { const c = ap(m, p.x, p.y); return { ...p, x: c[0], y: c[1] }; }) } : { type: v.type, angle: 90, cx: 50, cy: 50, stops: v.stops, m }; } if (t === "fillType") s.fill = v.stops[0].color; } if (o.name) s.name = o.name.slice(0, 40); }
      else if (o.along && host.textOn) { const cs = V.transform(o.along, T1), p = host.fresh(cs, true); if (!setGeo(p, cs)) continue; host.dress(p, { fill: null, stroke: null, width: 0, opacity: 1, cap: "butt", join: "miter", miter: 4 }); s = host.freshText({ ...o, size: o.size * kk }); host.textOn(s, p, cs); if (s.onPath) { s.onPath.at = o.at; s.onPath.dy = Math.round((-o.dy * kk - s.fontSize * .18) * 100) / 100 || 0; delete p.grp; delete s.grp; p.name = "Line of the text"; host.setGroup(p, G || (G2 = G2 || host.newGroup())); if (!G) host.setGroup(s, G2); out.push(p); } }
      else { const m = mul(T1, o.m), c = ap(m, (o.x || 0) + o.w / 2, (o.y || 0) + o.h / 2), sx = hypot(m[0], m[1]), sy = hypot(m[2], m[3]), det = m[0] * m[3] - m[1] * m[2]; s = o.kind === "text" ? host.freshText({ ...o, size: o.size * kk }) : host.freshImage(o); if (!s) continue; s.w = o.w * sx * (o.kind === "text" ? 1.04 : 1); s.h = o.h * sy; s.x = c[0] - s.w / 2; s.y = c[1] - s.h / 2; s.rot = ((atan2(m[1], m[0]) * 180 / PI) % 360 + 360) % 360; if (det < 0 && o.kind === "image") s.flipV = true; }
      if (G) host.setGroup(s, G); out.push(s); }
    return out;
  }
  const openSVG = (text, at) => { const l = placeSVG(text, at); if (!l.length) return l; host.push(); for (const s of l) host.add(s); host.select(l); host.done(); say(`${l.length} object${l.length > 1 ? "s" : ""}, each one can be edited`); return l; };
  const swapSVG = (s, text) => { const l = placeSVG(text, { w: s.w, h: s.h, m: frameOf(s) }); if (!l.length) return l; host.push(); host.replace([s], l, s); host.select(l); host.done(); say(`${l.length} object${l.length > 1 ? "s" : ""}, each one can be edited`); return l; };

  const run = (name, ...a) => { const f = cmd[name]; if (!f) throw new Error("no command " + name); return f(...a); };
  const openScene = (S, at) => { const l = placeScene(S, at); if (!l.length) return l; host.push(); for (const s of l) host.add(s); host.select(at?.loose ? [] : l); host.done(); return l; };
  return { V, openScene, placeScene, use, run, refresh, reset() { nt.moved = false; refresh(); }, paint, closeDlg, get tool() { return tool; }, get dialog() { return dlg?.el || null; }, tools: Object.fromEntries(Object.entries(T0).map(([k, t]) => [k, { name: t.name, key: t.key, icon: t.icon, hint: t.hint }])), opt, openSVG, swapSVG, geo, raw, drawn, setGeo, made, moveBy, can, mix, commands: Object.keys(cmd), _: { pt, pen, sb, cn, gr, ms, nt } };
}

/* ================= the part of the panel for shapes ================= */
const icon2 = (a, b) => `<svg viewBox="0 0 24 24" stroke-width="1.4" stroke-linejoin="round">${a}${b || ""}</svg>`, inkOn = 'fill="currentColor" fill-opacity=".85" stroke="none"', inkOff = 'fill="none" stroke="currentColor" stroke-dasharray="2 2"', Q1 = "M3 3h12v12H3z", Q2 = "M9 9h12v12H9z";
const PF = [["Join", icon2(`<path d="M3 3h12v6h6v12H9v-6H3z" ${inkOn}/>`), ["combine", "union"], "All become one shape"], ["Cut out", icon2(`<path d="M3 3h12v6H9v6H3z" ${inkOn}/>`, `<path d="${Q2}" ${inkOff}/>`), ["combine", "subtract"], "The upper shapes are cut out of the lowest"], ["Common", icon2(`<path d="M9 9h6v6H9z" ${inkOn}/>`, `<path d="${Q1}${Q2}" ${inkOff}/>`), ["combine", "intersect"], "Only what they have in common"], ["Without", icon2(`<path d="M3 3h12v6H9v6H3zM15 9h6v12H9v-6h6z" ${inkOn}/>`), ["combine", "exclude"], "Everything but the common part"], ["Divide", icon2(`<path d="M3 3h12v5H8v7H3z" ${inkOn}/><path d="M16 10h5v11H10v-5h6z" ${inkOn}/><path d="M10 10h4v4h-4z" ${inkOn}/>`), ["split", "divide"], "Every area becomes a shape"], ["Trim", icon2(`<path d="M3 3h12v4.6H7.6V15H3z" ${inkOn}/><path d="${Q2}" ${inkOn}/>`), ["split", "trim"], "What is hidden goes away"], ["Crop", icon2(`<path d="M9 9h6v6H9z" ${inkOn}/>`, `<path d="${Q2}" ${inkOff}/>`), ["split", "crop"], "Only what lies under the top shape"], ["Build", null, null, "Choose areas with the mouse (Shift M)"]];
export function shapePanel(D, list, extra = "") {
  const el = document.createElement("div"); el.className = "fcdPanel";
  el.innerHTML = (list.length > 1 ? `<h4>Combine shapes</h4><div class="fcdGrid">${PF.map((p, i) => `<button data-pf="${i}" title="${p[3]}">${p[1] || D.tools.builder.icon}${p[0]}</button>`).join("")}</div>` : "") + `<h4>Outline</h4><div class="fcdGrid">` + [["points", "Points"], ["corners", "Corners"], ["gradient", "Gradient"], ["width", "Width"]].filter(t => D.tools[t[0]] && !(D.without || []).includes(t[0])).map(([t, w]) => `<button data-tl="${t}" title="${D.tools[t].name}: ${D.tools[t].hint}">${D.tools[t].icon}${w}</button>`).join("") + `</div><div class="fcdGrid">` + [["offset", "Offset"], ["round", "Round"], ["distort", "Bend"], ["outline", "Line to shape"]].map(([t, w]) => `<button data-cm="${t}">${w}</button>`).join("") + "</div>" + (list.some(l => l.parts) ? `<div class="frow"><button class="stbtn" data-cm="apart" style="flex:1;justify-content:center">Take apart again</button></div>` : "") + extra;
  el.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.pf) { const p = PF[+b.dataset.pf]; p[2] ? D.run(...p[2]) : D.use("builder"); } else if (b.dataset.tl) D.use(b.dataset.tl); else if (b.dataset.cm) D.run(b.dataset.cm); });
  if (!document.getElementById("fcdPanelCss")) { const c = document.createElement("style"); c.id = "fcdPanelCss"; c.textContent = ".fcdGrid{display:grid;grid-template-columns:repeat(4,1fr);gap:5px;margin:6px 0}.fcdGrid button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:32px;padding:6px 2px 5px;border:1px solid var(--border);border-radius:8px;background:none;color:var(--ink-2);font:600 10px/1.15 Inter,system-ui,sans-serif;cursor:pointer}.fcdGrid button:hover{background:var(--accent-soft);color:var(--accent-2)}.fcdGrid svg{width:22px;height:22px}"; document.head.append(c); }
  return el;
}

/* ================= the buttons of the tools, with a small list beside them ================= */
export function mountTools(D, groups, words = {}) {
  const css = document.createElement("style"); css.textContent = `.fcdGroup{position:relative}.fcdGroup.more::after{content:"";position:absolute;right:4px;bottom:4px;border:3px solid transparent;border-right-color:currentColor;border-bottom-color:currentColor;opacity:.55}#fcdFly{position:fixed;z-index:60;display:none;flex-direction:column;gap:2px;padding:6px;border-radius:12px;background:var(--panel);color:var(--ink);border:1px solid var(--border);box-shadow:0 10px 34px rgba(23,26,33,.2)}#fcdFly.open{display:flex}#fcdFly button{display:flex;align-items:center;gap:9px;height:34px;padding:0 12px 0 9px;border:0;border-radius:8px;background:none;color:inherit;font:600 12.5px Inter,system-ui,sans-serif;cursor:pointer;text-align:left}#fcdFly button:hover{background:var(--accent-soft)}#fcdFly button.on{background:var(--accent-soft);color:var(--accent-2)}#fcdFly svg{width:18px;height:18px;flex:0 0 auto}#fcdFly kbd{margin-left:auto;padding-left:16px;font:500 11px Inter,system-ui,sans-serif;color:var(--ink-3)}`; document.head.append(css);
  const fly = document.createElement("div"), now = {}; fly.id = "fcdFly"; fly.setAttribute("role", "menu"); document.body.append(fly); const shut = () => fly.classList.remove("open");
  const open = (k, b) => { fly.dataset.k = k; fly.innerHTML = groups[k][1].map(t => `<button role="menuitem" data-t="${t}" class="${D.tool === t ? "on" : ""}">${D.tools[t].icon}<span>${D.tools[t].name}</span><kbd>${D.tools[t].key.replace("+", " ")}</kbd></button>`).join(""); fly.classList.add("open"); const r = b.getBoundingClientRect(); fly.style.left = r.right + 6 + "px"; fly.style.top = Math.max(6, Math.min(innerHeight - fly.offsetHeight - 6, r.top)) + "px"; };
  const tip = (k, b) => { const t = D.tools[now[k]]; b.title = `${t.name} (${t.key}): ${t.hint}`; b.setAttribute("aria-label", t.name); };
  for (const [k, [b, list]] of Object.entries(groups)) {
    now[k] = list[0]; b.dataset.group = k; b.classList.add("fcdGroup"); if (list.length > 1) { b.classList.add("more"); b.setAttribute("aria-haspopup", "menu"); } tip(k, b);
    b.onclick = () => { const on = list.includes(D.tool); if (list.length < 2) { D.use(on ? null : list[0]); return; } if (on && fly.classList.contains("open") && fly.dataset.k === k) { shut(); D.use(null); return; } if (!on) D.use(now[k]); open(k, b); };
    b.oncontextmenu = e => { e.preventDefault(); if (list.length > 1) open(k, b); };
  }
  fly.onclick = e => { const b = e.target.closest("[data-t]"); if (!b) return; if (D.tool !== b.dataset.t) D.use(b.dataset.t); shut(); };
  addEventListener("pointerdown", e => { if (!e.target.closest("#fcdFly,.fcdGroup")) shut(); }, true); addEventListener("keydown", e => { if (e.key === "Escape") shut(); });
  return { shut, show(t) { for (const [k, [b, list]] of Object.entries(groups)) { const on = list.includes(t); if (on) { now[k] = t; b.querySelector("svg").outerHTML = D.tools[t].icon; const w = b.querySelector(".rl"); if (w) w.textContent = words[t] || D.tools[t].name; tip(k, b); } b.classList.toggle("active", on); } } };
}

/* ================= a drawing from another program (SVG) as shapes that can be edited =================
   Gives a list, the lowest first: { kind: "path", paths, fill, fillA, grad, stroke, ... } | { kind: "text" } | { kind: "image" } */
export function readSVG(text) {
  const doc = new DOMParser().parseFromString(String(text), "image/svg+xml"), root = doc.documentElement; if (!root || root.tagName.toLowerCase() !== "svg" || doc.querySelector("parsererror")) throw new Error("This is not an SVG drawing");
  for (const e of [...root.querySelectorAll("script,foreignObject,iframe,animate,animateTransform,animateMotion,set,metadata,title,desc")]) e.remove(); for (const e of [root, ...root.querySelectorAll("*")]) for (const a of [...e.attributes]) if (/^on/i.test(a.name) || /javascript:/i.test(a.value)) e.removeAttribute(a.name);
  const href = e => e.getAttribute("href") || e.getAttributeNS("http://www.w3.org/1999/xlink", "href") || "", byId = id => { try { return root.querySelector("#" + CSS_escape(id)); } catch (x) { return null; } };
  for (let k = 0; k < 6; k++) { const U = [...root.querySelectorAll("use")].filter(u => !u.closest("defs")); if (!U.length || root.querySelectorAll("*").length > 60000) break; for (const u of U) { const t = byId(href(u).slice(1)); if (!t || t.contains(u)) { u.remove(); continue; } const g = doc.createElementNS("http://www.w3.org/2000/svg", "g"); for (const a of u.attributes) if (!["x", "y", "width", "height", "href", "xlink:href"].includes(a.name)) g.setAttribute(a.name, a.value); g.setAttribute("transform", (u.getAttribute("transform") || "") + ` translate(${parseFloat(u.getAttribute("x")) || 0} ${parseFloat(u.getAttribute("y")) || 0})`); if (t.tagName.toLowerCase() === "symbol") { const s = doc.createElementNS("http://www.w3.org/2000/svg", "svg"); for (const a of ["viewBox", "preserveAspectRatio"]) if (t.hasAttribute(a)) s.setAttribute(a, t.getAttribute(a)); for (const a of ["width", "height"]) if (u.hasAttribute(a)) s.setAttribute(a, u.getAttribute(a)); s.append(...[...t.childNodes].map(c => c.cloneNode(true))); g.append(s); } else { const c = t.cloneNode(true); c.removeAttribute("id"); g.append(c); } u.replaceWith(g); } }
  const box = document.createElement("div"); box.style.cssText = "position:fixed;left:-99999px;top:0;width:1px;height:1px;overflow:hidden;visibility:visible"; const shadow = box.attachShadow({ mode: "open" }); shadow.append(document.importNode(root, true)); document.body.append(box); const out = [];
  try {
    const svg = shadow.firstElementChild, vb = svg.viewBox?.baseVal, W = parseFloat(svg.getAttribute("width")), H = parseFloat(svg.getAttribute("height")), pc = v => /%\s*$/.test(svg.getAttribute(v) || ""); const w = W > 0 && !pc("width") ? svg.width.baseVal.value : vb?.width || 300, h = H > 0 && !pc("height") ? svg.height.baseVal.value : vb?.height || 150; svg.setAttribute("width", w); svg.setAttribute("height", h); svg.style.cssText = `width:${w}px;height:${h}px;display:block`;
    const base = svg.getScreenCTM(), corner = vb && vb.width ? [vb.x, vb.y] : [0, 0], o0 = { x: 0, y: 0 }; const R = svg.getBoundingClientRect(); o0.x = R.left; o0.y = R.top; const q = id => shadow.querySelector("#" + CSS_escape(id)), url = v => /url\(["']?#([^"')]+)/.exec(v || "")?.[1];
    const M = e => { const m = e.getScreenCTM(); return [m.a, m.b, m.c, m.d, m.e - o0.x, m.f - o0.y]; }, N = (e, k, d = 0) => { const v = e.getAttribute(k); if (v == null || v === "") return d; return /%/.test(v) ? parseFloat(v) / 100 : parseFloat(v); }, col = v => { const m = /rgba?\(([^)]+)\)/.exec(v || ""); if (!m) return null; const p = m[1].split(/[\s,/]+/).map(parseFloat); return { c: "#" + p.slice(0, 3).map(x => Math.round(x).toString(16).padStart(2, "0")).join(""), a: p[3] ?? 1 }; };
    const shape = e => { const g = elementsOf(e.outerHTML.replace(/\stransform=("[^"]*"|'[^']*')/i, "")); return g.flatMap(x => x.paths); };
    const gradient = (id, paths, m) => { let e = q(id); if (!e) return null; const kind = e.tagName.toLowerCase();
      if (kind === "pattern" && e.hasAttribute("data-fc")) try { const g = JSON.parse(e.getAttribute("data-fc")), b = V.box(paths), P = mul(m, [b.w || 1, 0, 0, b.h || 1, b.x, b.y]), good = s => /^#[0-9a-f]{3,8}$/i.test(s.color), ok = Number.isFinite; const al = s => ok(s.a) ? { a: Math.max(0, Math.min(1, s.a)) } : {}; if (g.type === "points") { const pts = g.pts.filter(p => good(p) && ok(p.x) && ok(p.y)).slice(0, 40).map(p => ({ x: p.x, y: p.y, color: p.color, k: ok(p.k) ? p.k : 1, ...al(p) })); return pts.length ? { type: "points", pts, stops: [{ color: pts[0].color, pos: 0 }, { color: pts[last_(pts) === pts[0] ? 0 : pts.length - 1].color, pos: 100 }], page: P } : null; } if (g.type === "conic" && g.m.length === 6 && g.m.every(ok)) { const st = g.stops.filter(s => good(s) && ok(s.pos)).map(s => ({ color: s.color, pos: s.pos, ...al(s) })); return st.length > 1 ? { type: "conic", stops: st, page: mul(P, g.m) } : null; } } catch (x) { return null; }
      if (!/^(linear|radial)gradient$/.test(kind)) return null; const chain = [e]; for (let k = 0; k < 8 && href(last_(chain)); k++) { const n = q(href(last_(chain)).slice(1)); if (!n || chain.includes(n)) break; chain.push(n); } const get = (k, d) => { for (const c of chain) if (c.hasAttribute(k)) return N(c, k); return d; }, raw_ = k => chain.find(c => c.hasAttribute(k))?.getAttribute(k), stops = [...(chain.find(c => c.querySelector("stop")) || e).querySelectorAll("stop")].map(s => { const y = getComputedStyle(s), c = col(y.stopColor) || { c: "#000000", a: 1 }, a = c.a * (parseFloat(y.stopOpacity) || (y.stopOpacity === "0" ? 0 : 1)), off = s.getAttribute("offset") || "0"; return { color: c.c, pos: Math.max(0, Math.min(100, (parseFloat(off) || 0) * (/%/.test(off) ? 1 : 100))), ...(a < 1 ? { a } : {}) }; }); if (!stops.length) return null; if (stops.length === 1) stops.push({ ...stops[0], pos: 100 }); for (let i = 1; i < stops.length; i++) stops[i].pos = Math.max(stops[i].pos, stops[i - 1].pos);
      const user = raw_("gradientUnits") === "userSpaceOnUse"; let g; if (kind[0] === "l") { const x1 = get("x1", 0), y1 = get("y1", 0), x2 = get("x2", user ? w : 1), y2 = get("y2", 0); g = [x2 - x1, y2 - y1, -(y2 - y1), x2 - x1, x1, y1]; } else { const r = get("r", user ? w / 2 : .5); g = [r, 0, 0, r, get("cx", user ? w / 2 : .5), get("cy", user ? h / 2 : .5)]; }
      const own = chain.find(c => c.hasAttribute("gradientTransform")), t = own?.gradientTransform?.baseVal?.consolidate?.()?.matrix; if (t) g = mul([t.a, t.b, t.c, t.d, t.e, t.f], g); if (!user) { const b = V.box(paths); if (!b) return null; g = mul([b.w || 1, 0, 0, b.h || 1, b.x, b.y], g); } return { type: kind[0] === "l" ? "linear" : "radial", stops, page: mul(m, g) }; };
    const clips = e => { const L = []; for (let p = e; p && p !== svg.parentNode; p = p.parentNode) { if (!p.getScreenCTM) continue; const id = url(getComputedStyle(p).clipPath) || url(p.getAttribute?.("clip-path")); const c = id && q(id); if (!c || c.tagName !== "clipPath") continue; let m = M(p); if (c.getAttribute("clipPathUnits") === "objectBoundingBox") { const b = p.getBBox(); m = mul(m, [b.width, 0, 0, b.height, b.x, b.y]); } const S = [...c.querySelectorAll("path,rect,circle,ellipse,polygon")].map(k => { let t = m; for (const z of [c, k.parentNode !== c ? k.parentNode : null, k]) { const b = z?.transform?.baseVal?.consolidate?.()?.matrix; if (b) t = mul(t, [b.a, b.b, b.c, b.d, b.e, b.f]); } return { paths: V.transform(shape(k), t), rule: k.getAttribute("clip-rule") === "evenodd" ? "evenodd" : "nonzero" }; }).filter(k => k.paths.length); L.push(S.length > 1 ? V.combine(S, "union") : S.length ? V.simplifyRule(S[0].paths, S[0].rule) : []); } return L; };
    for (const e of svg.querySelectorAll("path,rect,circle,ellipse,polygon,polyline,line,text,image")) {
      if (e.closest("defs,clipPath,mask,pattern,marker,symbol")) continue; const y = getComputedStyle(e); if (y.display === "none" || y.visibility === "hidden") continue; let op = 1, gone = false; for (let p = e; p && p !== shadow; p = p.parentNode) { if (!p.style) continue; const c = getComputedStyle(p); if (c.display === "none") gone = true; op *= parseFloat(c.opacity) || (c.opacity === "0" ? 0 : 1); } if (gone || op <= 0) continue; const m = M(e), k = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1, tag = e.tagName.toLowerCase();
      if (tag === "image") { const w_ = e.width.baseVal.value, h_ = e.height.baseVal.value, u = href(e); if (u && w_ && h_ && /^data:image\//i.test(u)) out.push({ kind: "image", href: u, m, w: w_, h: h_, opacity: op }); continue; }
      if (tag === "text") { const f = col(y.fill) || { c: "#000000", a: 1 }; const tp = e.querySelector("textPath"), line = tp && q(href(tp).slice(1)); if (line && line.tagName.toLowerCase() === "path") { const w1 = tp.textContent.replace(/\s+/g, " ").trim(), cs = V.transform(shape(line), m).slice(0, 1), c = getComputedStyle(tp), so = tp.getAttribute("startOffset") || "0", len = line.getTotalLength() || 1, at = /%/.test(so) ? parseFloat(so) : (parseFloat(so) || 0) / len * 100, tf = col(c.fill) || f; if (w1 && cs.length) { out.push({ kind: "text", text: w1, along: cs, at: Math.max(0, Math.min(100, at || 0)), dy: (parseFloat(tp.querySelector("tspan")?.getAttribute("dy") || e.getAttribute("dy")) || 0) * k, size: parseFloat(c.fontSize) * k, font: c.fontFamily, weight: +c.fontWeight || 400, italic: c.fontStyle !== "normal", color: tf.c, opacity: op * tf.a, anchor: c.textAnchor }); continue; } }
      const spans = [...e.querySelectorAll("tspan")].filter(t => t.hasAttribute("x") || t.hasAttribute("y") || t.hasAttribute("dy")), L = spans.length ? spans : [e]; for (const t of L) { const words = t.textContent.replace(/\s+/g, " ").trim(); if (!words) continue; let b; try { const n = t.getNumberOfChars(); let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9; for (let i = 0; i < n; i++) { const r = t.getExtentOfChar(i); if (!r.width) continue; x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.width); y2 = Math.max(y2, r.y + r.height); } b = x2 > x1 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null; } catch (x) { } if (!b) { const r = t.getBBox(); b = { x: r.x, y: r.y, w: r.width, h: r.height }; } const c = getComputedStyle(t), tf = col(c.fill) || f; out.push({ kind: "text", text: words, m, ...b, size: parseFloat(c.fontSize) * k, scale: k, font: c.fontFamily, weight: +c.fontWeight || 400, italic: c.fontStyle !== "normal", color: tf.c, opacity: op * tf.a, anchor: c.textAnchor }); } continue; }
      let paths = shape(e); if (!paths.length) continue; const page = V.transform(paths, m), gid = url(y.fill), grad = gid ? gradient(gid, paths, m) : null, f = tag === "line" ? null : col(y.fill), sid = url(y.stroke), sg = sid ? gradient(sid, paths, m) : null, s = col(y.stroke), sw = parseFloat(y.strokeWidth) || 0, o = { kind: "path", paths: page, rule: y.fillRule, opacity: op, fill: grad || !f || f.a === 0 ? null : f.c, fillA: (f?.a ?? 1) * (parseFloat(y.fillOpacity) || (y.fillOpacity === "0" ? 0 : 1)), grad, stroke: (s && s.a !== 0) || sg ? s?.c || "#000000" : null, strokeGrad: sg, strokeA: (s?.a ?? 1) * (parseFloat(y.strokeOpacity) || (y.strokeOpacity === "0" ? 0 : 1)), width: sw * k, cap: y.strokeLinecap, join: y.strokeLinejoin, miter: parseFloat(y.strokeMiterlimit) || 4, dash: y.strokeDasharray && y.strokeDasharray !== "none" ? y.strokeDasharray.split(/[\s,]+/).map(v => parseFloat(v) * k) : null, name: e.id || "" };
      if (gid && !grad) o.fill = "#9AA3B5"; if (!o.width || o.strokeA <= 0) o.stroke = null; if (o.fillA <= 0) { o.fill = null; o.grad = null; } if (!o.fill && !o.grad && !o.stroke) continue;
      if ((o.fill || o.grad) && o.rule !== "evenodd") { const cs = page.map(c => c.closed ? c : { ...c, closed: false }); if (cs.length > 1 || cs[0].segs.length > 4) { const t = V.simplifyRule(cs.map(c => ({ ...c, closed: true })), "nonzero"); const plain = Math.abs(Math.abs(V.area(t)) - Math.abs(cs.reduce((a, c, i) => a + V.area([c]), 0))) < 1e-3 * (Math.abs(V.area(t)) + 1); if (!plain || cs.length > 1) { if (o.stroke && !plain) { out.push({ ...o, paths: t, stroke: null }); o.fill = o.grad = null; } else o.paths = t.length ? t : cs; } } }
      const C = clips(e); if (C.length) { if (o.stroke) { const a = V.outline(o.paths, { width: o.width, cap: o.cap, join: o.join, miter: o.miter, dash: o.dash }); const L = [a, ...C].reduce((p, c) => V.combine([{ paths: p }, { paths: c }], "intersect")); const line = L.length ? { ...o, paths: L, fill: o.stroke, fillA: o.strokeA, grad: o.strokeGrad, stroke: null } : null; if (o.fill || o.grad) { const F = C.reduce((p, c) => V.combine([{ paths: p }, { paths: c }], "intersect"), o.paths); if (F.length) out.push({ ...o, paths: F, stroke: null }); } if (line) out.push(line); continue; } o.paths = C.reduce((p, c) => V.combine([{ paths: p }, { paths: c }], "intersect"), o.paths); if (!o.paths.length) continue; }
      if (o.paths.some(c => c.segs.length)) out.push(o); if (out.length > 20000) break;
    }
    return { items: out, w, h };
  } finally { box.remove(); }
}
const last_ = a => a[a.length - 1], CSS_escape = v => window.CSS.escape(v);

window.FCDraw = { createDraw, readSVG, mountTools, gradM, frameOf, mul, inv, ap };
