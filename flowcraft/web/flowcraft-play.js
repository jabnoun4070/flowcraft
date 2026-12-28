/* ============================================================
 * flowcraft-play.js — plays a drawing step by step
 *
 * One engine for the preview, the web page and the GIF. It knows nothing of
 * FlowCraft: it gets the parts of each page as SVG, and which of them are to
 * be seen at each step. A part that is on both sides of a step glides from its
 * old place, size and colour to the new one; a new part comes, an old one goes.
 *
 * This file is also written into the web pages that people save, so it may
 * import nothing.
 *
 * data = { w, h, x, y, bg, title, pages: [{ defs, parts: [[key, svg]] }],
 *          steps: [{ p: page, v: [keys], say, ms }], move: ms }
 * ============================================================ */
const NUM = /(-?\d*\.?\d+(?:e[-+]?\d+)?)/i, HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const NS = "http://www.w3.org/2000/svg";
const rgb = c => { let h = c.slice(1); if (h.length === 3) h = h.replace(/./g, "$&$&"); return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)); };
const soft = t => t <= 0 ? 0 : t >= 1 ? 1 : t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const group = svg => { const g = document.createElementNS(NS, "g"); g.innerHTML = svg; return g; };

/** The numbers and colours that differ between two drawings of one thing. Null when they are built differently. */
function slots(a, b, out = []) {
  if (a.tagName !== b.tagName || a.childNodes.length !== b.childNodes.length || a.attributes.length !== b.attributes.length) return null;
  for (const { name, value } of b.attributes) {
    const old = a.getAttribute(name); if (old === null) return null;
    if (old === value) continue;
    if (HEX.test(old) && HEX.test(value)) { const p = rgb(old), q = rgb(value); out.push(t => b.setAttribute(name, `rgb(${p.map((v, i) => Math.round(v + (q[i] - v) * t)).join(",")})`), () => b.setAttribute(name, value)); continue; }
    if (HEX.test(old) || HEX.test(value)) return null;
    const p = old.split(NUM), q = value.split(NUM);
    if (p.length !== q.length || p.some((v, i) => i % 2 === 0 && v !== q[i])) return null;
    const n = p.map((v, i) => i % 2 ? +v : v), m = q.map((v, i) => i % 2 ? +v : v);
    out.push(t => b.setAttribute(name, m.map((v, i) => i % 2 ? +(n[i] + (v - n[i]) * t).toFixed(3) : v).join("")), () => b.setAttribute(name, value));
  }
  for (let i = 0; i < b.childNodes.length; i++) {
    const x = a.childNodes[i], y = b.childNodes[i];
    if (x.nodeType !== y.nodeType) return null;
    if (y.nodeType === 3) { if (x.data !== y.data) return null; } else if (y.nodeType === 1 && !slots(x, y, out)) return null;
  }
  return out;
}

/** An arrow that takes another way: its line bends from the old way to the new one, its head stays on the end. */
function bend(a, b, room, run) {
  const la = a.querySelector(".conn-line"), lb = b.querySelector(".conn-line"); if (!la || !lb) return false;
  room.append(a, b); let A, B; const N = 48;
  try { const pts = l => { const L = l.getTotalLength(); if (!(L > 0)) throw 0; return Array.from({ length: N + 1 }, (_, i) => { const p = l.getPointAtLength(L * i / N); return [p.x, p.y]; }); }; A = pts(la); B = pts(lb); } catch { a.remove(); b.remove(); return false; }
  a.remove(); const d = lb.getAttribute("d"), rest = [...b.querySelectorAll(".conn:not(.conn-label) > *")].filter(e => e !== lb), words = b.querySelector(".conn-label"), half = N / 2;
  const near = e => { try { const r = e.getBBox(), c = [r.x + r.width / 2, r.y + r.height / 2], f = p => Math.hypot(p[0] - c[0], p[1] - c[1]); return f(B[0]) < f(B[N]) ? 0 : N; } catch { return N; } }, ends = rest.map(near), old = rest.map(e => e.getAttribute("transform") || "");
  const old_ = a.querySelector(".conn-label"), same = words && old_ && words.textContent === old_.textContent;
  run.push(t => {
    const P = B.map((q, i) => [A[i][0] + (q[0] - A[i][0]) * t, A[i][1] + (q[1] - A[i][1]) * t]);
    lb.setAttribute("d", "M" + P.map(p => p[0].toFixed(2) + "," + p[1].toFixed(2)).join(" L"));
    rest.forEach((e, i) => e.setAttribute("transform", `translate(${P[ends[i]][0] - B[ends[i]][0]} ${P[ends[i]][1] - B[ends[i]][1]}) ${old[i]}`));
    if (words) { words.setAttribute("transform", `translate(${P[half][0] - B[half][0]} ${P[half][1] - B[half][1]})`); words.setAttribute("opacity", same ? 1 : t); }
  }, () => { lb.setAttribute("d", d); rest.forEach((e, i) => old[i] ? e.setAttribute("transform", old[i]) : e.removeAttribute("transform")); if (words) { words.removeAttribute("transform"); words.removeAttribute("opacity"); } });
  return true;
}

/** The drawing itself, without buttons. show(k, t): the way from step k-1 to step k, t from 0 to 1. */
export function scene(host, data) {
  const svg = document.createElementNS(NS, "svg"), at = i => data.steps[i], part = (p, key) => data.pages[p].map?.get(key);
  for (const p of data.pages) p.map = new Map(p.parts);
  svg.setAttribute("viewBox", `${data.x} ${data.y} ${data.w} ${data.h}`); svg.setAttribute("xmlns", NS); svg.setAttribute("width", data.w); svg.setAttribute("height", data.h);
  svg.innerHTML = `<defs></defs><rect x="${data.x}" y="${data.y}" width="${data.w}" height="${data.h}" fill="${data.bg}"/><g></g>`;
  host.append(svg);
  const defs = svg.children[0], room = svg.children[2]; let now = null, run = [];

  function plan(k) {
    const B = at(k), A = k > 0 ? at(k - 1) : null, sameLine = A && data.pages[A.p].line === data.pages[B.p].line;
    const old = new Set(A ? A.v : []), cur = new Set(B.v); run = [];
    defs.innerHTML = (A && A.p !== B.p ? data.pages[A.p].defs : "") + data.pages[B.p].defs;
    room.replaceChildren();
    const both = key => sameLine && old.has(key) && cur.has(key), box = g => { try { const b = g.getBBox(); return b.width + b.height ? b : null; } catch { return null; } };
    // what goes, below
    if (A) for (const [key, m] of data.pages[A.p].parts) if (old.has(key) && !both(key)) { const g = group(m); room.append(g); run.push(t => g.setAttribute("opacity", Math.max(0, 1 - 1.6 * t)), () => g.remove()); }
    for (const [key, m] of data.pages[B.p].parts) {
      if (!cur.has(key)) continue;
      if (both(key)) {
        const was = part(A.p, key);
        if (was === m) { room.append(group(m)); continue; }
        const a = group(was), b = group(m), s = slots(a, b);
        if (s) { room.append(b); run.push(...s); continue; }
        if (key[0] === "c" && bend(a, b, room, run)) continue;
        room.append(a, b);                                  // another form: one passes into the other on the way
        const p = box(a), q = box(b); if (!p || !q) { run.push(t => { a.setAttribute("opacity", 1 - t); b.setAttribute("opacity", t); }, () => { a.remove(); b.removeAttribute("opacity"); }); continue; }
        const c = r => [r.x + r.width / 2, r.y + r.height / 2], P = c(p), Q = c(q), put = (g, M, x, y, sx, sy) => g.setAttribute("transform", `translate(${x} ${y}) scale(${sx} ${sy}) translate(${-M[0]} ${-M[1]})`), near = (u, v) => u > 1 && v > 1 ? v / u : 1;
        run.push(t => { const x = P[0] + (Q[0] - P[0]) * t, y = P[1] + (Q[1] - P[1]) * t, w = near(p.width, q.width), h = near(p.height, q.height); put(a, P, x, y, 1 + (w - 1) * t, 1 + (h - 1) * t); put(b, Q, x, y, 1 / w + (1 - 1 / w) * t, 1 / h + (1 - 1 / h) * t); a.setAttribute("opacity", 1 - t); b.setAttribute("opacity", t); }, () => { a.remove(); b.removeAttribute("opacity"); b.removeAttribute("transform"); });
        continue;
      }
      const g = group(m); room.append(g);
      const line = key[0] === "c" && g.querySelector(".conn-line");
      if (line && !(+(line.getAttribute("stroke-dasharray") || "").split(/[ ,]/)[0] > 0)) {          // an arrow is drawn from its beginning
        let L = 0; try { L = line.getTotalLength(); } catch { /* not in the page */ }
        if (L > 1) { const rest = [...g.querySelectorAll(".conn > *")].filter(e => e !== line && !e.classList.contains("conn-hit")), was = line.getAttribute("stroke-dasharray");
          run.push(t => { line.setAttribute("stroke-dasharray", `${(L * t).toFixed(2)} ${(L + 9).toFixed(2)}`); line.setAttribute("opacity", t > 0 ? 1 : 0); for (const e of rest) e.setAttribute("opacity", t > .82 ? (t - .82) / .18 : 0); }, () => { was === null ? line.removeAttribute("stroke-dasharray") : line.setAttribute("stroke-dasharray", was); line.removeAttribute("opacity"); for (const e of rest) e.removeAttribute("opacity"); }); continue; }
      }
      const b = key[0] === "s" && k > 0 ? box(g) : null, cx = b ? b.x + b.width / 2 : 0, cy = b ? b.y + b.height / 2 : 0;
      run.push(t => { g.setAttribute("opacity", t); if (b) { const s = .9 + .1 * t; g.setAttribute("transform", `translate(${cx} ${cy}) scale(${s}) translate(${-cx} ${-cy})`); } }, () => { g.removeAttribute("opacity"); g.removeAttribute("transform"); });
    }
    now = { k, done: false };
  }
  return {
    svg, length: data.steps.length,
    show(k, t = 1) {
      if (!now || now.k !== k || now.done && t < 1) plan(k);
      if (now.done) return; const e = soft(t);
      if (t >= 1) { for (let i = 1; i < run.length; i += 2) run[i](); now.done = true; } else for (let i = 0; i < run.length; i += 2) run[i](e);
    }
  };
}

/** The drawing with its buttons. */
export function mount(host, data, o = {}) {
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const pic = el("div", "fcp-pic"), say = el("p", "fcp-say"), bar = el("div", "fcp-bar"), S = scene(pic, data), calm = matchMedia("(prefers-reduced-motion: reduce)");
  pic.setAttribute("role", "img"); say.setAttribute("aria-live", "polite"); host.append(pic, say, bar);
  const words = data.steps.some(s => s.say); say.hidden = !words;
  const but = (n, title, d, go) => { const b = el("button", "fcp-b"); b.type = "button"; b.title = title; b.setAttribute("aria-label", title); b.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="currentColor"><path d="${d}"/></svg>`; b.onclick = go; bar.append(b); return b; };
  let k = 0, timer = 0, frame = 0, on = false; const last = S.length - 1, PLAY = "M8 5v14l11-7z", STOP = "M7 5h4v14H7zM13 5h4v14h-4z";
  const label = () => { count.textContent = `${k + 1} / ${last + 1}`; dots.forEach((d, i) => d.setAttribute("aria-current", i === k ? "step" : "false")); prev.disabled = k === 0; next.disabled = k === last; say.textContent = data.steps[k].say || "\u00a0"; pic.setAttribute("aria-label", `${data.title || "Drawing"}, step ${k + 1} of ${last + 1}${data.steps[k].say ? ": " + data.steps[k].say : ""}`); o.onStep?.(k); };
  const still = () => { cancelAnimationFrame(frame); clearTimeout(timer); }, face = () => { const p = play.querySelector("path"); p.setAttribute("d", on ? STOP : PLAY); play.title = on ? "Pause" : "Play"; play.setAttribute("aria-label", play.title); };
  function go(n, move = true, then) {
    still(); n = Math.max(0, Math.min(last, n)); const glide = move && n === k + 1 && !calm.matches; k = n; label();
    if (!glide) { S.show(k, 1); return then?.(); }
    const t0 = performance.now(), tick = t => { const p = Math.min(1, (t - t0) / data.move); S.show(k, p); if (p < 1) frame = requestAnimationFrame(tick); else then?.(); }; S.show(k, 0); frame = requestAnimationFrame(tick);
  }
  const wait = () => { timer = setTimeout(() => { if (!on) return; if (k === last) { if (o.loop) { go(0, false, wait); return; } on = false; face(); return; } go(k + 1, true, wait); }, data.steps[k].ms); };
  const start = () => { if (on) { on = false; still(); S.show(k, 1); return face(); } on = true; face(); if (k === last) go(0, false, wait); else go(k + 1, true, wait); };
  const prev = but("prev", "One step back", "M6 5h2.4v14H6zM19 5v14l-9.500-7z", () => { on = false; face(); go(k - 1, false); }), play = but("play", "Play", PLAY, start), next = but("next", "Next step", "M15.600 5H18v14h-2.400zM5 5l9.500 7L5 19z", () => { on = false; face(); go(k + 1); });
  const line = el("div", "fcp-dots"), dots = data.steps.map((s, i) => { const b = el("button"); b.type = "button"; b.setAttribute("aria-label", `Step ${i + 1}`); b.title = s.say || `Step ${i + 1}`; b.onclick = () => { on = false; face(); go(i, i === k + 1); }; line.append(b); return b; }); bar.append(line);
  const count = el("span", "fcp-n"); bar.append(count);
  if (host.requestFullscreen && o.full !== false) but("full", "Whole screen", "M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z", () => document.fullscreenElement ? document.exitFullscreen() : host.requestFullscreen());
  const keys = e => { if (e.target.closest?.("input,textarea,select") || e.ctrlKey || e.metaKey || e.altKey) return; const f = { ArrowRight: () => next.click(), PageDown: () => next.click(), ArrowLeft: () => prev.click(), PageUp: () => prev.click(), Home: () => { on = false; face(); go(0, false); }, End: () => { on = false; face(); go(last, false); } }[e.key] || (e.key === " " && !e.target.closest?.("button") ? start : null); if (f) { e.preventDefault(); f(); } };
  (o.keys || document).addEventListener("keydown", keys);
  go(0, false); face();
  return { go, start, get step() { return k; }, end() { on = false; still(); (o.keys || document).removeEventListener("keydown", keys); host.replaceChildren(); } };
}

export const PLAY_CSS = `.fcp-pic{display:grid;place-items:center;min-height:0;flex:1 1 auto}.fcp-pic svg{display:block;width:100%;height:100%;max-height:100%}
.fcp-say{margin:0;padding:.55em 1em;text-align:center;font-size:1.15em;line-height:1.4;min-height:1.4em;box-sizing:content-box}
.fcp-bar{display:flex;align-items:center;gap:6px;justify-content:center;padding:6px 10px;flex:none}.fcp-b{width:42px;height:42px;display:grid;place-items:center;border:1px solid currentColor;border-radius:50%;background:transparent;color:inherit;cursor:pointer;opacity:.85;padding:0}.fcp-b:hover{opacity:1}.fcp-b:disabled{opacity:.3;cursor:default}
.fcp-dots{display:flex;flex-wrap:wrap;gap:0;justify-content:center;max-width:60%}.fcp-dots button{width:24px;height:28px;padding:0;border:0;background:transparent;cursor:pointer;display:grid;place-items:center;color:inherit}.fcp-dots button::before{content:"";width:9px;height:9px;border-radius:50%;background:currentColor;opacity:.3}.fcp-dots button[aria-current=step]::before{opacity:1;transform:scale(1.3)}
.fcp-n{font-variant-numeric:tabular-nums;min-width:3.6em;text-align:center;font-size:.9em}.fcp-b:focus-visible,.fcp-dots button:focus-visible{outline:3px solid #2F5BD8;outline-offset:2px}`;
