/* Regression tests for searched icons vanishing when sent to Poster or saved
   as a custom shape (24 July fix).

   Root cause: a searched icon is an <image href="data:image/svg+xml,…">, and
   Poster's SVG sanitiser strips svg+xml data URLs (they can carry script) — so
   only the bounding box came through. Fix: inline the icon's real elements in
   the exported markup, via imageMarkup()/svgFromDataUrl() in Pro. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro    = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

/* ---- minimal DOMParser + atob so the real helpers run under Node ---- */
class Node2 {
  constructor(name, attrs, inner){ this.nodeName = name; this._attrs = attrs; this._inner = inner; }
  get attributes(){ return Object.entries(this._attrs).map(([name, value]) => ({ name, value })); }
  getAttribute(k){ return (k in this._attrs) ? this._attrs[k] : null; }
  removeAttribute(k){ delete this._attrs[k]; }
  querySelectorAll(){ return []; }         // test inputs carry no script/foreignObject
  get innerHTML(){ return this._inner; }
}
class Doc2 { constructor(root){ this.documentElement = root; } querySelector(){ return null; } }
globalThis.DOMParser = class {
  parseFromString(txt){
    const m = /^<svg([^>]*)>([\s\S]*)<\/svg>$/i.exec(txt.trim());
    if (!m) return new Doc2(null);
    const attrs = {};
    for (const at of m[1].matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[at[1]] = at[2];
    return new Doc2(new Node2("svg", attrs, m[2]));
  }
};
globalThis.atob = s => Buffer.from(s, "base64").toString("binary");

/* N+44: `imageMarkup` gained a fourth parameter, the map of remote images
   inlined for a PNG export, and this regex pinned the signature exactly — so
   it matched nothing and the file crashed on `[0]` of null before a single
   assertion ran. Widened to the NAME, which is what it is really after. */
const src = (pro.match(/function imageMarkup\([^)]*\)\{[\s\S]*?\n\}/)[0]) + "\n"
          + (pro.match(/function svgFromDataUrl\(href\)\{[\s\S]*?\n\}/)[0]);
const { imageMarkup, svgFromDataUrl } =
  new Function(src + "; return { imageMarkup, svgFromDataUrl };")();

const ICON = `<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z" fill="none" stroke="#4A5160"/></svg>`;
const svgHref = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(ICON);

/* ---- Poster's real allowlist, to prove the output survives sanitising ---- */
const OK_TAGS = new Set(eval(poster.match(/const SVG_OK_TAGS = new Set\((\[[\s\S]*?\])\)/)[1]));
const OK_ATTR = new RegExp(poster.match(/const SVG_OK_ATTR = (\/\^.*?\$\/)/)[1].slice(1, -1));
const survives = markup => {
  const tags  = [...markup.matchAll(/<([a-z]+)/g)].map(m => m[1]);
  const attrs = [...markup.matchAll(/([a-zA-Z:-]+)="/g)].map(m => m[1].toLowerCase());
  return tags.every(t => OK_TAGS.has(t)) && [...new Set(attrs)].every(x => OK_ATTR.test(x));
};

/* ---- tests ---- */

t("an SVG-data-URL icon is inlined, not left as <image href>", () => {
  const out = imageMarkup(svgHref, 96, 96);
  a(!/svg\+xml/.test(out), "svg+xml href still present — Poster would strip it");
  a(/<path d="M4 4h16v16H4z"/.test(out), "icon geometry not inlined: " + out);
});

t("the inlined icon keeps a viewBox so it scales into the box", () => {
  const out = imageMarkup(svgHref, 96, 96);
  a(/viewBox="0 0 24 24"/.test(out), "viewBox lost: " + out);
  a(/width="96"/.test(out) && /height="96"/.test(out), "target size lost");
});

t("the inlined markup survives Poster's sanitiser", () => {
  a(survives(imageMarkup(svgHref, 96, 96)), "sanitiser would strip part of the inlined icon");
  // And prove the OLD form would NOT have survived (guards the diagnosis).
  a(!survives(`<image href="${svgHref}" width="96" height="96"/>`),
    "expected the old <image svg+xml> form to be stripped");
});

t("raster PNG/JPEG images still use <image> (they're inert and allowed)", () => {
  const png = imageMarkup("data:image/png;base64,iVBORw0KGgo=", 40, 40);
  a(/<image[^>]*data:image\/png/.test(png), "PNG should stay an <image>: " + png);
});

t("base64-encoded SVG data URLs are decoded and inlined too", () => {
  const b64 = "data:image/svg+xml;base64," + Buffer.from(ICON).toString("base64");
  const out = imageMarkup(b64, 50, 50);
  a(/<path d="M4 4h16v16H4z"/.test(out), "base64 SVG not inlined: " + out);
});

t("svgFromDataUrl returns null for non-SVG hrefs", () => {
  a(svgFromDataUrl("data:image/png;base64,AAAA") === null, "PNG should not be treated as SVG");
  a(svgFromDataUrl("https://example.com/x.svg") === null, "remote URL should not be inlined");
});

t("shapeMarkup routes images through imageMarkup", () => {
  /* Scoped to the BRANCH, not to the first 400 bytes of the function. The byte
     window broke the day a comment was added above it, which told us nothing
     about images — a positional assertion fails for positional reasons. */
  const i = pro.indexOf("function shapeMarkup(s, forExport=false)");
  a(i > 0, "shapeMarkup not found");
  const j = pro.indexOf('if (s.type === "image"){', i);
  const k = pro.indexOf("} else if", j);
  a(j > i && k > j, "the image branch is no longer the first branch of shapeMarkup");
  /* N+44: the call gained a fourth argument (the inlined-image map). Anchored
     on the first three, which are the ones this assertion is about — the
     branch routing the shape's own href and box through imageMarkup. */
  a(/imageMarkup\(s\.href, s\.w, s\.h[,)]/.test(pro.slice(j, k)), "image branch no longer inlines");
});

t("a single searched icon is routed to the markup-based save", () => {
  const i = pro.indexOf("async function saveCustomShape(s)");
  const body = pro.slice(i, i + 900);
  a(/if \(s\.type === "image"\) return saveCustomShapeGroup\(\)/.test(body),
    "image shapes still hit the geometry path and store nothing");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
