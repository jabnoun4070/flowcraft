/* ============================================================
 * flowcraft-colour.js — colours as people see them.
 *
 * Contrast by WCAG 2, distance and hue in OKLab (Björn Ottosson), and how a drawing looks to a
 * colour-blind reader (Machado, Oliveira and Fernandes 2009, severity 1) or on a grey printer.
 * No page and no state in here.
 * ============================================================ */
(function (root) {
"use strict";
const HEX = /^#[0-9a-f]{6}$/i;
const lin = v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4, gam = v => v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055;
const toLin = h => { const v = parseInt(h.slice(1), 16); return [v >> 16 & 255, v >> 8 & 255, v & 255].map(x => lin(x / 255)); };
const fromLin = c => "#" + c.map(v => Math.round(Math.max(0, Math.min(1, gam(Math.max(0, v)))) * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
const mul = (M, c) => M.map(r => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]);
const luminance = h => { const [r, g, b] = toLin(h); return .2126 * r + .7152 * g + .0722 * b; };
const contrast = (a, b) => { const x = luminance(a), y = luminance(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

const A = [[.4122214708, .5363325363, .0514459929], [.2119034982, .6806995451, .1073969566], [.0883024619, .2817188376, .6299787005]], B = [[.2104542553, .793617785, -.0040720468], [1.9779984951, -2.428592205, .4505937099], [.0259040371, .7827717662, -.808675766]];
const C = [[1, .3963377774, .2158037573], [1, -.1055613458, -.0638541728], [1, -.0894841775, -1.291485548]], D = [[4.0767416621, -3.3077115913, .2309699292], [-1.2684380046, 2.6097574011, -.3413193965], [-.0041960863, -.7034186147, 1.707614701]];
const lab = h => mul(B, mul(A, toLin(h)).map(Math.cbrt));
const lch = h => { const [l, a, b] = lab(h); return [l, Math.hypot(a, b), (Math.atan2(b, a) * 180 / Math.PI + 360) % 360]; };
/** From lightness, strength and hue. What a screen cannot show is made weaker, never another hue. */
function ofLch(l, c, h) { for (let k = 0; k < 24; k++) { const r = h * Math.PI / 180, v = mul(D, mul(C, [l, c * Math.cos(r), c * Math.sin(r)]).map(x => x ** 3)); if (v.every(x => x >= -.001 && x <= 1.001) || c < .002) return fromLin(v); c *= .92; } return fromLin([l ** 3, l ** 3, l ** 3]); }
const apart = (a, b) => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

const SEEN = {
  grey:   { name: "Grey, as on a black printer", m: [[.2126, .7152, .0722], [.2126, .7152, .0722], [.2126, .7152, .0722]] },
  deutan: { name: "Without green (deuteranopia)", m: [[.367322, .860646, -.227968], [.280085, .672501, .047413], [-.01182, .04294, .968881]] },
  protan: { name: "Without red (protanopia)", m: [[.152286, 1.052583, -.204868], [.114503, .786281, .099216], [-.003882, -.048116, 1.051998]] },
  tritan: { name: "Without blue (tritanopia)", m: [[1.255528, -.076749, -.178779], [-.078411, .930809, .147602], [.004733, .691367, .3039]] },
};
const seen = (h, how) => SEEN[how] ? fromLin(mul(SEEN[how].m, toLin(h))) : h;
/** The same as an SVG filter, for the whole drawing. Linear light, as the numbers were made for. */
const filter = how => `<feColorMatrix type="matrix" color-interpolation-filters="linearRGB" values="${SEEN[how].m.map(r => r.join(" ") + " 0 0").join(" ")} 0 0 0 1 0"/>`;

/** The nearest colour of the same hue that can be read on `back`. */
function readable(h, back, want = 4.5) {
  if (contrast(h, back) >= want) return h; const [l, c, hue] = lch(h), dark = luminance(back) > .18;
  for (let k = 1; k <= 40; k++) { const v = ofLch(dark ? l * (1 - k / 40) : l + (1 - l) * k / 40, dark ? c : c * (1 - k / 40), hue); if (contrast(v, back) >= want) return v; }
  return contrast("#111318", back) > contrast("#FFFFFF", back) ? "#111318" : "#FFFFFF";
}
/** New colours for a drawing. Colours of one hue stay a family: a pale tint stays pale. Greys, black and white stay. `used`: [{ color, count }] → Map(old, new). */
function restyle(used, list) {
  const fam = [], out = new Map();
  for (const u of [...used].sort((a, b) => b.count - a.count)) { const [l, c, h] = lch(u.color); if (c < (l > .85 ? .012 : .04)) continue;      // a pale tint has little colour and still is one; ink with a breath of blue is ink
    let f = fam.find(q => Math.min(Math.abs(q.h - h), 360 - Math.abs(q.h - h)) < 24); if (!f) fam.push(f = { h, n: 0, all: [] }); f.n += u.count * (c > .08 ? 2 : 1); f.all.push([u.color, l, c]); }
  fam.sort((a, b) => b.n - a.n).forEach((f, i) => { const [L, K, H] = lch(list[i % list.length]), top = f.all.reduce((a, b) => b[2] > a[2] ? b : a); for (const [old, l, c] of f.all) out.set(old.toLowerCase(), c > top[2] * .82 && Math.abs(l - top[1]) < .12 ? list[i % list.length].toUpperCase() : ofLch(l > .85 ? l : (l + L) / 2, Math.min(K * 1.1, K < .03 ? K : c * Math.min(1.25, K / Math.max(.06, top[2]))), H)); });
  return out;
}
root.FCColour = { HEX, contrast, luminance, lab, lch, ofLch, apart, SEEN, seen, filter, readable, restyle };
})(typeof window !== "undefined" ? window : globalThis);
