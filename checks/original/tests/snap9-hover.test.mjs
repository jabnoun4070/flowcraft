/* The nine snap handles, and the hover that keeps them on screen.
 *
 * Reported from a browser: "I hovered on the left side of a shape to draw
 * another and expected the new shape's left edge to sit on the left handle,
 * growing symmetrically top and bottom. Instead its TOP-LEFT corner landed
 * there." The anchor system that does exactly what was expected is already in
 * the build — `SNAP9`, `snap9Point`, `snap9Box`, and a `drawNew` drag branch
 * that uses them, where the `w` handle means "x anchored to the min edge, y
 * anchored to the CENTRE", which is symmetric growth top and bottom.
 *
 * None of it could ever run. The handles are rendered only while
 * `hoverShapeId != null`, and `hoverShapeId` came from
 * `e.target.closest(".shape")` — but a handle is a <circle> in #overlay, not
 * inside .shape, and it carries `data-s9`/`data-s9id`, neither of which is the
 * `port` or `edge` that the fallback looks for. So moving the pointer ONTO a
 * handle set hoverShapeId to null, which removed the handles, which is why the
 * press never landed on one and every draw fell through to the plain
 * corner-anchored box.
 *
 * The nine handles were unreachable, not wrong.
 */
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
const M = new Function([grab("hoverTargetId"), grab("snap9Axis"), grab("snap9Point"),
  "return { hoverTargetId, snap9Axis, snap9Point };"].join("\n"))();

/* Fake elements. `closest` returns the ancestor only when one was given, which
   is what the real DOM does and what the handles do NOT have. */
const el = (dataset, shapeAncestor) => ({
  dataset, closest: sel => (sel === ".shape" ? shapeAncestor : null),
});
const shapeG = id => ({ dataset: { id: String(id) } });

t("hovering the shape itself reports that shape", () => {
  a(M.hoverTargetId(el({}, shapeG(7))) === 7, "a press on the shape body lost its id");
});

t("hovering a port or an edge still reports its shape", () => {
  // These already worked and are the reason the fallback exists at all.
  a(M.hoverTargetId(el({ port: "n", id: "4" })) === 4, "a port lost its shape");
  a(M.hoverTargetId(el({ edge: "1", id: "5" })) === 5, "an edge lost its shape");
});

t("hovering empty canvas reports nothing", () => {
  // The control. If this ever returns an id, every assertion above is trivial.
  a(M.hoverTargetId(el({})) === null, "empty canvas claimed a shape");
});

t("hovering a snap handle keeps its own shape hovered", () => {
  /* The bug. A handle is not inside `.shape` and carries neither `port` nor
     `edge`, so it read as empty canvas — which cleared `hoverShapeId`, which
     removed the nine handles the moment the pointer reached one. */
  a(M.hoverTargetId(el({ s9: "w", s9id: "9" })) === 9,
    "moving onto a snap handle drops the hover, so the handles vanish before they can be pressed");
});

t("the west handle anchors x to the min edge and y to the centre", () => {
  /* What the reporter expected, and what the anchor system already encodes:
     the left edge sits on the handle and the shape grows equally up and down.
     Asserted here so the reachability fix above is tied to the behaviour it
     makes reachable, rather than to a hover flag on its own. */
  a(M.snap9Axis("w", "x") === -1, "the west handle did not anchor x to the min edge");
  a(M.snap9Axis("w", "y") === 0, "the west handle did not anchor y to the centre");
  const pt = M.snap9Point({ w: 200, h: 100 }, "w");
  a(pt.x === 0 && pt.y === 50, `the west handle sits at ${JSON.stringify(pt)}, expected the left edge midpoint`);
  // And the centre handle, which is the "grow from the centre" case.
  a(M.snap9Axis("c", "x") === 0 && M.snap9Axis("c", "y") === 0, "the centre handle is not centred");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
