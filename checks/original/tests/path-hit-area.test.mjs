/* Clicking empty space inside a diagonal path's frame selected it.
 *
 * REPORTED: "a diagonal path's selection box covers a rectangle it does not
 * fill". The cause is in `shapeMarkup`, not in any picking code — every shape
 * carries an invisible `<rect>` spanning its whole AXIS-ALIGNED frame plus a
 * 4px grab pad, and that rect is what the pointer lands on. For a rectangle it
 * is the shape; for a diagonal path it is up to half the frame of dead air.
 *
 * The fix gives PATH shapes a hit area built from `pathD(s)` — the same string
 * the body is drawn from, not a second construction of the same outline (rule
 * 61) — filled transparent so the interior still picks, and stroked
 * transparent at 2*HIT_PAD so the grab tolerance around the outline is exactly
 * what the rect's pad used to be. Everything else keeps the rect: this is
 * scoped to paths because that is what was reported, and an ellipse's bbox
 * corners are the same defect waiting in a different function.
 *
 * The measure here is not "what does the markup say" but "would this point be
 * picked": the emitted hit element is read back and evaluated as geometry, so
 * a rect and a path are compared on the same terms and the fixture can vary
 * which answer is right.
 *
 * Run against a different build with:  FC_PRO=… node …
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  const i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const lift = (names, free) => {
  const keys = Object.keys(free);
  return new Function(...keys, names.map(grab).join("\n") + "\nreturn {" + names.join(",") + "};")
    (...keys.map(k => free[k]));
};

/* A DIAGONAL outline (rule 13) with awkward, non-round vertices (rule 12).
   Lower-left triangle of a 200x200 frame, so the frame's top-right half is
   air the shape does not fill — which is exactly the reported complaint.
   `pathD` is STUBBED to this: the claim under test is that the hit area is
   built from the body's own `d`, and lifting the real pathD would drag in the
   corner-treatment tree without making that claim any sharper. */
const TRI = [[3.7, 6.1], [193.3, 191.7], [6.9, 189.4]];
const D_TRI = `M${TRI[0][0]} ${TRI[0][1]}L${TRI[1][0]} ${TRI[1][1]}L${TRI[2][0]} ${TRI[2][1]}Z`;

const FREE = {
  exportImgMap: null, brushMarkup: () => "", eqBody: () => "", tableMarkup: () => "",
  chartMarkup: () => "", mlMarkup: () => "", letterFxBody: () => "", cleanGroupMarkup: s => s,
  widthProfileD: () => "", pathD: s => (s.subpaths || []).length ? D_TRI : "",
  fxFill: () => "#8FBCBB", fxStroke: () => "#3B4252",
  shapePath: () => '<rect width="200" height="200"/>',
  fxFilterAttr: () => "", textMarkup: () => "", dcol: c => c, dashArr: () => "0",
  escXml: s => s, truncToWidth: s => s, fontFam: () => "sans-serif", ICONS: {},
  svgFromDataUrl: () => null, contiguousGroups: () => new Set(), exportGroupIds: () => new Map(),
  /* Read from the source rather than stubbed empty: an empty STROKE_ALIGNS
     makes `strokeAlignOf` answer "center" for every shape, which is a stub
     that quietly disagrees with the page (rule 43). */
  STROKE_CAPS: [], STROKE_JOINS: [],
  STROKE_ALIGNS: JSON.parse((/const STROKE_ALIGNS\s*=\s*(\[[^\]]*\])/.exec(pro) || [0, "[]"])[1].replace(/'/g, '"')),
};
const R = () => lift(["shapeMarkup", "shapeTransform", "strokeStyleAttrs",
                      "strokeAlignOf", "closedOutlineShape", "hasBrush"], FREE);

/* The pad is read from the source, never restated (rule 24) — the rect's pad
   and the path stroke's half-width agreeing is the whole point of the parity
   assertion below, and an inlined copy here would hide a change in the page. */
const PAD = (() => {
  const m = /const HIT_PAD = ([0-9.]+);/.exec(pro);
  return m ? +m[1] : 4;                       // 4 is what the rect has always used
})();

const shape = (over = {}) => ({ id: 7, type: "path", x: 500, y: 300, w: 200, h: 200, rot: 0,
  fill: "#8FBCBB", stroke: "none", strokeW: 0, dash: "solid", opacity: 1, radius: 0, text: "",
  subpaths: [{ closed: true, pts: [{x:0,y:0},{x:1,y:1},{x:0,y:1}] }], ...over });

/* ---- read the emitted hit element back as GEOMETRY ---- */
/* The hit element is the first child of the .shape group, before the body. */
function hitEl(markup){
  const i = markup.indexOf(">") + 1;                       // past the opening <g …>
  const m = /^<(rect|path)\b[^>]*\/>/.exec(markup.slice(i));
  return m ? m[0] : null;
}
const attr = (el, k) => { const m = new RegExp(`${k}="([^"]*)"`).exec(el); return m ? m[1] : null; };
const polyOf = d => (d.match(/-?[0-9.]+/g) || []).reduce((acc, v, i, arr) =>
  (i % 2 ? acc : (acc.push([+v, +arr[i+1]]), acc)), []);
const inPoly = (pt, r) => { let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++){
    const A = r[i], B = r[j];
    if ((A[1] > pt[1]) !== (B[1] > pt[1]) &&
        pt[0] < (B[0]-A[0])*(pt[1]-A[1])/(B[1]-A[1]) + A[0]) c = !c;
  } return c; };
const distToPoly = (pt, r) => { let best = Infinity;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++){
    const A = r[i], B = r[j], vx = B[0]-A[0], vy = B[1]-A[1];
    const L = vx*vx + vy*vy;
    const u = L ? Math.max(0, Math.min(1, ((pt[0]-A[0])*vx + (pt[1]-A[1])*vy)/L)) : 0;
    best = Math.min(best, Math.hypot(pt[0]-(A[0]+u*vx), pt[1]-(A[1]+u*vy)));
  } return best; };

/* Would a pointer at this SHAPE-LOCAL point land on the hit element? */
function picks(el, pt){
  if (!el) return false;
  if (el.startsWith("<rect")){
    const x = +attr(el, "x"), y = +attr(el, "y");
    const w = +attr(el, "width"), h = +attr(el, "height");
    return pt[0] >= x && pt[0] <= x + w && pt[1] >= y && pt[1] <= y + h;
  }
  const poly = polyOf(attr(el, "d") || "");
  if (poly.length < 3) return false;
  const sw = +(attr(el, "stroke-width") || 0);
  const stroked = (attr(el, "stroke") || "none") !== "none";
  /* FILL IS NOT DECORATION HERE — it is what makes the interior pick at all.
     An earlier version of this reader ignored it and reported an unfilled hit
     path as covering its own interior, so the sweep's "the hit path is not
     filled" sabotage survived against a suite that could not see it. */
  const filled = (attr(el, "fill") || "none") !== "none";
  return (filled && inPoly(pt, poly)) || (stroked && distToPoly(pt, poly) <= sw/2);
}

/* ---- CANARY: the reader can tell the two rules apart (rules 22, 68) ---- */
t("CANARY: the pick reader answers rect and path differently on this fixture", () => {
  const rect = `<rect x="-${PAD}" y="-${PAD}" width="${200+2*PAD}" height="${200+2*PAD}" fill="transparent" stroke="none"/>`;
  const path = `<path d="${D_TRI}" fill="transparent" stroke="transparent" stroke-width="${2*PAD}"/>`;
  const corner = [170, 25];                       // top-right air, far from the outline
  const inside = [40, 150];                       // solidly inside the triangle
  a(picks(rect, corner) === true,  "the reader does not report the rect covering the corner");
  a(picks(path, corner) === false, "the reader thinks the path covers the corner");
  a(picks(rect, inside) && picks(path, inside), "the reader misses a point both rules cover");
  a(distToPoly(corner, TRI) > 3 * PAD,
    `the corner probe is only ${distToPoly(corner, TRI).toFixed(1)}px from the outline — inside the pad`);
});

/* ---- FIXTURE: the two rules disagree over a large part of the frame (72) ---- */
t("FIXTURE: rect and path disagree over a substantial area", () => {
  const rect = `<rect x="-${PAD}" y="-${PAD}" width="${200+2*PAD}" height="${200+2*PAD}" fill="transparent" stroke="none"/>`;
  const path = `<path d="${D_TRI}" fill="transparent" stroke="transparent" stroke-width="${2*PAD}"/>`;
  let differ = 0, total = 0;
  for (let gx = 0; gx <= 200; gx += 2) for (let gy = 0; gy <= 200; gy += 2){
    total++;
    if (picks(rect, [gx, gy]) !== picks(path, [gx, gy])) differ++;
  }
  a(differ / total > 0.35,
    `the two rules only disagree on ${(100*differ/total).toFixed(1)}% of the frame`);
});

/* ---- THE BEHAVIOUR ---- */
t("empty space inside a diagonal path's frame does not pick it", () => {
  const el = hitEl(R().shapeMarkup(shape()));
  a(el, "no hit element was emitted at all");
  const corner = [170, 25];
  a(picks(el, corner) === false,
    `a click ${distToPoly(corner, TRI).toFixed(0)}px clear of the outline still picks the shape (hit is a ${el.slice(1,5)})`);
});

t("how much dead air the frame still picks", () => {
  const el = hitEl(R().shapeMarkup(shape()));
  let dead = 0, total = 0;
  for (let gx = 0; gx <= 200; gx += 2) for (let gy = 0; gy <= 200; gy += 2){
    total++;
    const off = !inPoly([gx, gy], TRI) && distToPoly([gx, gy], TRI) > PAD;
    if (off && picks(el, [gx, gy])) dead++;
  }
  a(dead === 0, `${dead} of ${total} points inside the frame pick a shape that is not there`);
});

/* GUARDS — green before and after. */
t("GUARD: the interior of the path still picks", () => {
  const el = hitEl(R().shapeMarkup(shape()));
  for (const pt of [[40, 150], [90, 160], [20, 120], [150, 175]])
    a(picks(el, pt) === true, `a click at ${pt} inside the shape does not pick it`);
});

t("GUARD: the grab pad around the outline is unchanged", () => {
  const el = hitEl(R().shapeMarkup(shape()));
  /* Just OUTSIDE the left edge, within the pad the rect used to give. */
  a(picks(el, [6.9 - PAD * 0.6, 120]) === true, "the grab tolerance around the outline is gone");
  a(picks(el, [6.9 - PAD * 3, 120]) === false, "the hit area reaches far beyond the old pad");
});

t("GUARD: a non-path shape keeps its frame rect", () => {
  const el = hitEl(R().shapeMarkup(shape({ type: "rect", subpaths: undefined })));
  a(el && el.startsWith("<rect"), `a rect's hit element is ${el && el.slice(0, 40)}`);
  a(picks(el, [170, 25]) === true, "a rect stopped picking inside its own frame");
});

t("GUARD: a path with no outline stays selectable", () => {
  const el = hitEl(R().shapeMarkup(shape({ subpaths: [] })));
  a(el, "a path with no subpaths emits no hit element and cannot be clicked");
  a(picks(el, [100, 100]) === true, "a path with no subpaths cannot be picked anywhere");
});

t("GUARD: an export carries no hit element", () => {
  const m = R().shapeMarkup(shape(), true);
  a(!/fill="transparent"/.test(m), "the export still carries a transparent hit area");
});

/* Rule 61: ONE builder for the outline. The hit area must use the body's own
   `d`, not a second construction — the stub returns a distinctive string, so a
   hit path built any other way cannot match it. */
t("the hit area's corners are rounded, not mitered", () => {
  /* The pick reader models the stroke as a round-capped band, so it cannot
     see a miter spike — at an acute corner a miter reaches sw/2/sin(theta/2)
     past the vertex, which on this triangle is many times the pad. Asserted
     on the markup because the geometry reader is honestly blind to it. */
  const el = hitEl(R().shapeMarkup(shape()));
  a(/stroke-linejoin="round"/.test(el), `the hit path's join is ${attr(el, "stroke-linejoin")}`);
  a(!/stroke-miterlimit/.test(el), "the hit path lets a miter spike past the pad");
});

t("the hit area is built from the body's own path data", () => {
  const el = hitEl(R().shapeMarkup(shape()));
  a(el && el.startsWith("<path"), "the hit element is not a path");
  a(attr(el, "d") === D_TRI, `the hit path's d is ${attr(el, "d")}, not the body's`);
});

/* The pad must be ONE number. Bounded to the lifted function (rule 32); the
   landmark is the hit element's own construction. */
t("the rect pad and the path stroke come from one constant", () => {
  const body = grab("shapeMarkup").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  a(/HIT_PAD/.test(body) || /const HIT_PAD/.test(pro), "the grab pad is still a bare literal");
  const el = hitEl(R().shapeMarkup(shape()));
  a(+attr(el, "stroke-width") === 2 * PAD,
    `the hit stroke is ${attr(el, "stroke-width")}, not 2 x the ${PAD}px pad`);
  a(PAD > 0 && PAD <= 12, `the pad reads as ${PAD}px, which is not a grab tolerance`);
});

console.log(`${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
