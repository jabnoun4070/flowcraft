/* Custom shapes saved from a group came back as empty frames.

   Reported as "ctrl+S save to .json too custom shapes are empty frames", and it
   turned out to have nothing to do with saving. saveCustomShape() routes ANY
   multi-shape selection to saveCustomShapeGroup(), which stores pre-rendered
   markup as `svg` plus a `vb` viewBox — and NOTHING read those two fields.
   Both readers went looking for `subpaths`:

     customThumb()   -> pathD({subpaths: undefined}) -> "M0,0" -> blank tile
     the insert path -> { t:"path", subpaths: undefined } -> makeShape stores []
                     -> pathD -> "M0,0" -> an empty frame on the canvas

   So group custom shapes have never worked, in the gallery or on the canvas,
   which is why the answer to "when do they go empty?" was "both". A save/reload
   cycle was never involved; JSON.stringify(doc) was carrying the fields
   faithfully the whole time, to readers that ignored them.

   Every assertion here was watched failing against the previous build. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = name => {
  const i = pro.indexOf(`function ${name}(`);
  a(i > 0, `${name} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};

/* Built lazily and per-test. Eagerly at module scope, a missing function throws
   before the runner starts and the file reports "0 failed" having asserted
   nothing — which is exactly how the first sabotage run against the previous
   build came back clean and told me nothing. */
let API = null;
const lift = () => API || (API = (() => {
  const scope = { KAPPA: 0.5522847498, state: { nextId: 1 } };
  return new Function("sc", `with(sc){
    ${grab("segCtrls")} ${grab("cornerSeg")} ${grab("cornerSegAt")} ${grab("cornerSegLen")} ${grab("cornerSegParamAt")} ${grab("cornerSegTangent")} ${grab("cornerJoinCubic")} ${grab("cornerTangents")} ${grab("pathCornerCut")} ${grab("cornerSubSeg")} ${grab("cornerSplitAt")} const CORNER_SAMPLES = 48;
    ${grab("pathFillet")} ${grab("pathCornerOK")}
    ${grab("cornersAt")}
    ${grab("cornerFocusSub")}
    ${grab("cornerFocusList")}
    ${grab("pathCornerSub")}
    ${grab("pathD")} ${grab("cleanGroupMarkup")} ${grab("customThumb")}
    ${grab("makeShape")} ${grab("toEditablePath")} ${grab("nonPathType")}
    return { pathD, cleanGroupMarkup, customThumb, makeShape, toEditablePath }; }`)(scope);
})());
const api = new Proxy({}, { get: (_, k) => (...args) => lift()[k](...args) });

/* What saveCustomShapeGroup actually writes. */
const groupEntry = {
  id: "abc", n: "My group", w: 200, h: 120,
  svg: '<g class="shape" data-id="7" transform="translate(4,4)"><rect width="60" height="40" fill="#f00"/></g>',
  vb: "0 0 200 120", nShapes: 2, nConns: 1,
};
/* What the single-shape save writes, for contrast. */
const pathEntry = {
  id: "def", n: "One shape", w: 50, h: 50, fill: "#0f0", stroke: "none",
  subpaths: [{ closed: true, pts: [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }] }],
};

t("CONTROL: reading subpaths off a group entry yields the empty path", () => {
  // The old behaviour, pinned. Both readers did exactly this.
  a(api.pathD({ w: 200, h: 120, subpaths: groupEntry.subpaths }) === "M0,0",
    "a group entry has subpaths after all, so this bug is misdiagnosed");
});

t("the gallery thumbnail draws the stored markup", () => {
  const html = api.customThumb(groupEntry);
  a(!/M0,0/.test(html), "the thumbnail is still the empty-path fallback");
  a(/viewBox="0 0 200 120"/.test(html), "the stored viewBox is not used");
  a(/<rect width="60"/.test(html), "the stored markup is not drawn");
});

t("single-shape custom shapes still draw from subpaths", () => {
  const html = api.customThumb(pathEntry);
  a(/<path d="M/.test(html) && !/M0,0/.test(html), "the geometry route regressed");
  a(!/viewBox="0 0 50 50"/.test(html), "it took the group branch by mistake");
});

t("captured markup is stripped of identity before it is redrawn", () => {
  /* The markup came out of shapeMarkup in another document and still names
     shapes that exist there. Left in, e.target.closest(".shape") finds an inner
     element and hit-testing reads a data-id belonging to something else. */
  const out = api.cleanGroupMarkup(groupEntry.svg);
  a(!/data-id=/.test(out), "data-id survived into the canvas");
  a(!/class="shape"/.test(out), 'class="shape" survived into the canvas');
  a(/transform="translate\(4,4\)"/.test(out), "stripping ate the geometry too");
});

t("a placed group custom shape carries its markup, not empty geometry", () => {
  const s = api.makeShape({ t: "svggroup", svg: groupEntry.svg, vb: groupEntry.vb, w: 200, h: 120 }, 100, 60);
  a(s.type === "svggroup", `type is ${s.type}`);
  a(s.svg === groupEntry.svg, "the markup was dropped");
  a(s.vb === "0 0 200 120", "the viewBox was dropped");
  a(!(s.subpaths || []).length, "it still built empty subpaths");
});

t("a placed group shape survives a save and reload unchanged", () => {
  // The reported trigger. Both fields are plain strings, so the round trip is
  // lossless — it always was; the loss was at the reader.
  const s = api.makeShape({ t: "svggroup", svg: groupEntry.svg, vb: groupEntry.vb, w: 200, h: 120 }, 100, 60);
  const back = JSON.parse(JSON.stringify({ shapes: [s] })).shapes[0];
  a(back.svg === s.svg && back.vb === s.vb, "the markup did not survive JSON");
  a(back.type === "svggroup", "the type did not survive JSON");
});

t("the renderer has a branch for it, drawing scaled and un-clickable", () => {
  const i = pro.indexOf('s.type === "svggroup"');
  a(i > 0, "shapeMarkup has no svggroup branch — it would fall through to a bare box");
  const seg = pro.slice(i, i + 700);
  a(/viewBox="\$\{s\.vb\}"/.test(seg), "the stored viewBox is not applied");
  a(/pointer-events:none/.test(seg), "the nested markup can still swallow hit tests");
  a(/cleanGroupMarkup\(s\.svg\)/.test(seg), "the markup is drawn without stripping identity");
});

t("it is not offered to the anchor tools", () => {
  a(api.toEditablePath({ type: "svggroup", w: 10, h: 10 }) === null,
    "toEditablePath will try to convert pre-rendered markup to anchors");
});

console.log(`\n${p} passed, ${f} failed`);
if (f) process.exit(1);
