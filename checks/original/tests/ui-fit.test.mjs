/* Two reported UI faults:

   1. After a knife cut, the new shapes still showed corner widgets on the
      canvas while the format panel offered no corner controls. The widgets
      were meaningless — shapePath() has no "path" case, so asking it for
      corner points fell through to a bounding rectangle.

   2. The top toolbar clipped its right-hand buttons on a narrow window with
      no way to reach them. Horizontal scrolling only kicked in below 1024px. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const PRO = read("flowcraft-pro.html");

/* ---- corner widgets vs the format panel ---- */

t("one shared definition of which types have corners", () => {
  a(PRO.includes("const CORNERABLE_TYPES"), "no shared list");
  a(PRO.includes("function shapeHasCorners"), "no shared predicate");
  // the panel must use it rather than its own copy
  a(PRO.includes("shapes.some(shapeHasCorners)"),
    "the format panel keeps a separate list — the two can drift apart");
});

t("path shapes get no corner widgets", () => {
  /* Was pinned to `if (!shapeHasCorners(sh)) return ""` in cornerWidgetMarkup.
     That early-out was deleted in N+65 — measured across every type shapePath
     can build, there is none where it says false while cornerPointsOf returns
     three or more points, so it could never be the guard that stopped a widget
     and its sabotage always survived (rule 42). This assertion went red saying
     "does not skip non-cornerable shapes" while the behaviour was unchanged,
     which is rule 40 exactly: derive the condition, do not pin its old text.

     What is left is the structure that carries the property: the markup builds
     from `cornerWidgetSlots` and nothing else, and the slots come from
     `cornerSubs` (which drops contours with no eligible anchor) filtered by
     `pathCornerOK`. The BEHAVIOUR — a line, an ellipse, a picture and a
     two-anchor path all getting zero widgets — is measured over a fixture
     table in corner-tool-refusal.test.mjs; this file reads source only. */
  const i = PRO.indexOf("function cornerWidgetMarkup");
  const body = PRO.slice(i, PRO.indexOf("\nfunction ", i + 1));   // bounded on the next function, not a count
  a(/for \(const \{ spi, i, pts \} of cornerWidgetSlots\(sh\)\)/.test(body),
    "cornerWidgetMarkup no longer builds from the shared slot list");
  const j = PRO.indexOf("function cornerWidgetSlots");
  const slots = PRO.slice(j, PRO.indexOf("\nfunction ", j + 1));
  a(/cornerSubs\(sh\)/.test(slots) && /pathCornerOK\(sp, i\)/.test(slots),
    "the slot list stopped filtering by contour and by anchor eligibility");
});

t("cornerPointsOf never invents a bounding rectangle", () => {
  const i = PRO.indexOf("function cornerPointsOf");
  const body = PRO.slice(i, i + 700);
  a(body.includes("return [];"),
    "still falls back to a rect for unknown types — widgets would appear on paths");
  a(body.includes('["rect","rounded","note0"].includes'),
    "the rect fallback is not restricted to rect-like types");
});

t("converting to a path clears stale corner data", () => {
  /* Bounded by the FUNCTION, not by a character count. This used to slice a
     fixed 900 chars and went red the moment a comment was added above the
     deletes — the assertion had nothing to do with comment length. */
  const i = PRO.indexOf("function toEditablePath");
  let d = 0, j = i;
  while (true) { if (PRO[j] === "{") d++; else if (PRO[j] === "}") { d--; if (!d) break; } j++; }
  const body = PRO.slice(i, j + 1);
  for (const k of ["corner", "corners", "cr"])
    a(new RegExp(`delete ps\\.${k}\\b`).test(body),
      `toEditablePath leaves ps.${k} behind — it would reappear on conversion back`);
});

t("knife output carries no corner properties", () => {
  const i = PRO.indexOf("function ringsToPathShape");
  const body = PRO.slice(i, i + 800);
  const copied = (body.match(/for \(const k of \[([^\]]*)\]/) || [])[1] || "";
  for (const k of ["corner", "corners", "cr"])
    a(!copied.includes(`"${k}"`), `knife copies ${k} onto a path shape`);
});

/* ---- toolbar overflow ---- */

const TOOLS = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
               "flowcraft-schema.html","flowcraft-data.html"];

t("the top bar scrolls at every width, not only on tablets", () => {
  for (const f of TOOLS){
    const s = read(f);
    const m = s.match(/#topbar\s*\{[^}]*\}/);
    a(m, `${f}: no #topbar rule`);
    a(/overflow-x:\s*auto/.test(m[0]),
      `${f}: #topbar does not scroll — right-hand buttons are unreachable when narrow`);
    a(/flex-wrap:\s*nowrap/.test(m[0]), `${f}: buttons would wrap and change the bar height`);
  }
});

t("toolbar children cannot be squeezed to nothing", () => {
  for (const f of TOOLS){
    const s = read(f);
    a(/#topbar\s*>\s*\*\s*\{[^}]*flex-shrink:\s*0/.test(s) ||
      /#topbar\s+\.tbtn[^{]*\{[^}]*flex:\s*0 0 auto/.test(s),
      `${f}: toolbar children may shrink instead of scrolling`);
  }
});

t("markup stayed balanced after the layout change", () => {
  for (const f of TOOLS){
    const s = read(f);
    a(s.split("<div").length === s.split("</div>").length,
      `${f}: unbalanced <div> tags`);
  }
});

console.log(`\n${pass} passed, ${fail} failed`);
