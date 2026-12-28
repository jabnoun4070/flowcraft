/* FlowCraft Gradient: what a plain SVG gradient cannot say.
 *
 *   stops [{ color, pos 0..100, a 0..1 }]   a colour may be see-through
 *   m     [a b c d e f]                     the frame it runs in, in parts of the shape's box
 *   type  "conic"                           colours that go around a point
 *   type  "points", pts [{ x, y, color }]   colours placed freely, mixed in between
 *
 * Older drawings have none of these and are drawn by the pages as before. */
(function (root) {
  "use strict";
  const hex = c => { const m = /^#?([0-9a-f]{3,8})$/i.exec(String(c || "").trim()); if (!m) return [0, 0, 0]; let h = m[1]; if (h.length < 6) h = [...h].map(x => x + x).join(""); return [0, 2, 4].map(i => parseInt(h.substr(i, 2), 16)); };
  const two = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0"), str = c => "#" + c.map(two).join("");
  const alpha = s => s.a == null ? 1 : Math.max(0, Math.min(1, +s.a || 0));
  const css = s => alpha(s) >= 1 ? s.color : `rgba(${hex(s.color).join(",")},${alpha(s)})`;
  const lin = v => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4, gam = v => 255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
  const lab = c => { const [r, g, b] = c.map(lin), l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), s = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b); return [.2104542553 * l + .793617785 * m - .0040720468 * s, 1.9779984951 * l - 2.428592205 * m + .4505937099 * s, .0259040371 * l + .7827717662 * m - .808675766 * s]; };
  const rgb = ([L, a, b]) => { const l = (L + .3963377774 * a + .2158037573 * b) ** 3, m = (L - .1055613458 * a - .0638541728 * b) ** 3, s = (L - .0894841775 * a - 1.291485548 * b) ** 3; return [4.0767416621 * l - 3.3077115913 * m + .2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * s, -.0041960863 * l - .7034186147 * m + 1.707614701 * s].map(gam); };
  const special = g => !!g && (Array.isArray(g.m) || g.type === "conic" || g.type === "points" || (g.stops || []).some(s => s && s.a != null && s.a < 1));
  function at(S, p) { if (p <= S[0].pos) return [hex(S[0].color), alpha(S[0])]; for (let i = 1; i < S.length; i++) if (p <= S[i].pos) { const a = S[i - 1], b = S[i], t = (p - a.pos) / (b.pos - a.pos || 1), u = hex(a.color), v = hex(b.color); return [u.map((c, k) => c + (v[k] - c) * t), alpha(a) + (alpha(b) - alpha(a)) * t]; } const l = S[S.length - 1]; return [hex(l.color), alpha(l)]; }
  const F = v => String(Math.round(v * 1e5) / 1e5);
  const kept = new Map();
  /* the colour points as a small picture; stretched over the shape it stays soft */
  function field(pts) {
    const key = JSON.stringify(pts); let r = kept.get(key); if (r) return r; const N = 72, c = document.createElement("canvas"); c.width = c.height = N; const x = c.getContext("2d"), im = x.createImageData(N, N), P = pts.map(p => ({ x: p.x, y: p.y, c: lab(hex(p.color)), a: alpha(p), k: Math.max(.2, +p.k || 1) }));
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const u = (i + .5) / N, v = (j + .5) / N; let W = 0, L = 0, A = 0, B = 0, O = 0; for (const p of P) { const d = (u - p.x) ** 2 + (v - p.y) ** 2, w = p.k / (d * d + 2e-5 + d * .004); W += w; L += p.c[0] * w; A += p.c[1] * w; B += p.c[2] * w; O += p.a * w; } const q = rgb([L / W, A / W, B / W]), o = (j * N + i) * 4; im.data[o] = q[0]; im.data[o + 1] = q[1]; im.data[o + 2] = q[2]; im.data[o + 3] = 255 * O / W; }
    x.putImageData(im, 0, 0); r = c.toDataURL("image/png"); if (kept.size > 60) kept.clear(); kept.set(key, r); return r;
  }
  /* colours around a point, painted once, large enough to stay sharp */
  function around(S, M) {
    const key = JSON.stringify([S, M.map(F)]); let r = kept.get(key); if (r) return r; const N = 640, c = document.createElement("canvas"); c.width = c.height = N; const x = c.getContext("2d"), q = x.createConicGradient(0, 0, 0);
    for (const s of S) q.addColorStop(Math.max(0, Math.min(1, s.pos / 100)), css(s)); x.setTransform(M[0] * N, M[1] * N, M[2] * N, M[3] * N, M[4] * N, M[5] * N); x.fillStyle = q; x.fillRect(-60, -60, 120, 120); r = c.toDataURL("image/png"); if (kept.size > 60) kept.clear(); kept.set(key, r); return r;
  }
  /* these two are painted as a picture; the recipe goes along, so an exported drawing can be opened again */
  const tell = o => ` data-fc="${JSON.stringify(o).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`;
  function def(id, g, stops) {
    const S = (stops && stops.length > 1 ? stops : [{ color: "#3D6BFF", pos: 0 }, { color: "#ffffff", pos: 100 }]).slice().sort((a, b) => a.pos - b.pos), m = Array.isArray(g.m) && g.m.length === 6 && g.m.every(Number.isFinite) ? g.m : null, tf = m ? ` gradientTransform="matrix(${m.map(F).join(" ")})"` : "";
    const st = S.map(s => `<stop offset="${s.pos}%" stop-color="${s.color}"${alpha(s) < 1 ? ` stop-opacity="${alpha(s)}"` : ""}/>`).join("");
    if (g.type === "points") { const P = (g.pts || []).filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y)); if (P.length) return `<pattern id="${id}" width="1" height="1" patternContentUnits="objectBoundingBox"${tell({ type: "points", pts: P.map(p => ({ x: +F(p.x), y: +F(p.y), color: p.color, k: p.k ?? 1, ...(alpha(p) < 1 ? { a: alpha(p) } : {}) })) })}><image href="${field(P)}" x="-0.007" y="-0.007" width="1.014" height="1.014" preserveAspectRatio="none"/></pattern>`; }
    if (g.type === "conic") {
      const M = m || [1, 0, 0, 1, (g.cx ?? 50) / 100, (g.cy ?? 50) / 100], src = around(S, M);
      return `<pattern id="${id}" width="1" height="1" patternContentUnits="objectBoundingBox"${tell({ type: "conic", m: M.map(v => +F(v)), stops: S.map(s => ({ color: s.color, pos: s.pos, ...(alpha(s) < 1 ? { a: alpha(s) } : {}) })) })}><image href="${src}" width="1" height="1" preserveAspectRatio="none"/></pattern>`;
    }
    if (g.type === "radial") return m ? `<radialGradient id="${id}" gradientUnits="objectBoundingBox" cx="0" cy="0" r="1"${tf}>${st}</radialGradient>` : `<radialGradient id="${id}" cx="${g.cx ?? 50}%" cy="${g.cy ?? 50}%" r="75%">${st}</radialGradient>`;
    if (m) return `<linearGradient id="${id}" gradientUnits="objectBoundingBox" x1="0" y1="0" x2="1" y2="0"${tf}>${st}</linearGradient>`;
    const a = ((g.angle ?? 90) - 90) * Math.PI / 180, x = 50 * Math.cos(a), y = 50 * Math.sin(a); return `<linearGradient id="${id}" x1="${F(50 - x)}%" y1="${F(50 - y)}%" x2="${F(50 + x)}%" y2="${F(50 + y)}%">${st}</linearGradient>`;
  }
  /* for swatches and for places that only take CSS */
  function cssOf(g, stops) {
    const S = stops.map(s => `${css(s)} ${s.pos}%`).join(", "); if (g.type === "points" && g.pts?.length) return `url("${field(g.pts)}") center/100% 100%`;
    const m = g.m, ang = m ? (Math.atan2(m[1], m[0]) * 180 / Math.PI + 90 + 360) % 360 : null, at_ = m ? `${F(m[4] * 100)}% ${F(m[5] * 100)}%` : `${g.cx ?? 50}% ${g.cy ?? 50}%`;
    if (g.type === "conic") return `conic-gradient(from ${ang ?? 90}deg at ${at_}, ${S})`; if (g.type === "radial") return `radial-gradient(circle at ${at_}, ${S})`; return `linear-gradient(${ang ?? g.angle ?? 135}deg, ${S})`;
  }
  /* free colours to begin with, from the colours the gradient has */
  function points(g) { const S = (g.stops || []).length > 1 ? g.stops : [{ color: "#3D6BFF", pos: 0 }, { color: "#ffffff", pos: 100 }], a = S[0], b = S[S.length - 1], m = str(at(S.slice().sort((x, y) => x.pos - y.pos), 50)[0]); return [{ x: .16, y: .18, color: a.color }, { x: .84, y: .22, color: m }, { x: .8, y: .84, color: b.color }, { x: .2, y: .78, color: m }]; }
  /* the angle to show for a gradient that was drawn on the shape */
  const angle = g => Array.isArray(g.m) ? Math.round((Math.atan2(g.m[1], g.m[0]) * 180 / Math.PI + 90 + 360) % 360) : g.angle;
  root.FCGradient = { special, def, css: cssOf, alpha, field, points, angle };
})(typeof window !== "undefined" ? window : globalThis);
