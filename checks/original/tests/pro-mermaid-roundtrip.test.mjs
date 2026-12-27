/* Pro's Mermaid export and import, run as ONE LAP.
 *
 * Rule 109: this is a coverage suite for `copyMermaid` and a bug-fix suite for
 * `parseMermaid`, so it is both kinds at once and says which is which per
 * assertion. Nothing in the estate referenced either function before this file
 * — 170 suites, zero mentions — so every assertion below is new cover.
 *
 * Rule 133: the evidence here is a LAP, not a text match. The document goes out
 * through the shipped exporter and comes back through the shipped importer, and
 * the assertion is on what came back. Text-matching the emitted Mermaid is what
 * missed this for the life of the feature: the export is well-formed on every
 * case below, and six of them still did not survive re-import.
 *
 * Reds when this file was written, all BEHAVIOUR (the functions exist and are
 * wired; they disagree with each other):
 *   - a label containing `]`, `}` or `)` came back truncated at the bracket
 *     with a stray `"` attached, and the rest of the statement was dropped
 *   - a label containing `;` came back as TWO nodes, the first labelled `n1`
 *   - a label containing `%%` came back labelled `n1`
 *   - an edge label containing `|` came back truncated
 *   - an edge label containing `;` lost the edge entirely
 *
 * `parseMermaid` cannot be lifted by the repo's usual brace-counting `grab`:
 * its NODE_RE contains `\{\{([^}]*)\}\}` and the counter stops inside the
 * regex. See _lift.mjs (rule 164).
 */
import { readFileSync } from "node:fs";
import { grabFn, grabBand } from "./_lift.mjs";

const PRO = process.env.FC_PRO || new URL("../flowcraft-pro.html", import.meta.url);
const pro = readFileSync(PRO, "utf8");

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

/* The whole Mermaid-import band: the four quote-aware helpers and
   parseMermaid itself. Lifting the band rather than one function keeps the
   harness honest — if a helper moves out from under parseMermaid the lift
   fails loudly instead of testing a stale copy. */
const parseMermaid = new Function(
  grabBand(pro, "const MMD_BRACKETS =", "function insertMermaid(") +
  "\nreturn parseMermaid;")();
/* copyMermaid ends by putting the text on the clipboard; with no
   navigator.clipboard it takes the console branch, which is how the text is
   recovered here without stubbing a clipboard. */
const makeCopy = new Function("state", "toast", "navigator", "window", "console",
  grabFn(pro, "copyMermaid") + "\nreturn copyMermaid;");
const exportOf = state => {
  let code = null;
  makeCopy(state, () => {}, {}, {}, { log: c => { code = c; } })();
  return code;
};

const node = (id, type, text) => ({ id, type, text });
const link = (from, to, o = {}) => ({ from: { shapeId: from }, to: { shapeId: to },
  label: o.label || "", dash: o.dash || "solid", endArrow: o.endArrow || "triangle" });
const lap = state => parseMermaid(exportOf(state));
const oneNode = (type, text) => {
  const back = lap({ shapes: [node(1, type, text)], conns: [] });
  return { n: [...back.nodes.values()], skipped: back.skipped, edges: back.edges };
};

/* ---------- the shape vocabulary, out and back ---------- */

t("every shape type Pro exports comes back as the same type", () => {
  const want = [["rounded", "rounded"], ["rect", "rect"], ["diamond", "diamond"],
                ["cylinder", "cylinder"], ["hexagon", "hexagon"], ["pill", "pill"],
                ["parallelogram", "parallelogram"], ["circle", "circle"]];
  for (const [type, expect] of want) {
    const r = oneNode(type, "Step");
    a(r.n.length === 1, `${type}: ${r.n.length} nodes came back`);
    a(r.n[0].t === expect, `${type} came back as ${r.n[0].t}`);
    a(r.n[0].label === "Step", `${type} label: ${JSON.stringify(r.n[0].label)}`);
  }
});

t("the lossy type mappings are the documented ones", () => {
  // note -> rounded and ellipse/connector -> circle are deliberate: Mermaid has
  // no bracket for them. Pinned so a change is a decision, not a drift.
  a(oneNode("note", "n").n[0].t === "rounded", "note should land as rounded");
  a(oneNode("ellipse", "n").n[0].t === "circle", "ellipse should land as circle");
  a(oneNode("connector", "n").n[0].t === "circle", "connector should land as circle");
  a(oneNode("text", "n").n[0].t === "rect", "a text shape should land as rect");
});

t("images, charts and frames are not exported as nodes", () => {
  const back = lap({ shapes: [node(1, "rect", "A"), node(2, "image", "pic"),
                              node(3, "chart", "c"), node(4, "frame", "f")], conns: [] });
  a(back.nodes.size === 1, `${back.nodes.size} nodes came back, expected 1`);
});

/* ---------- edges ---------- */

t("edge style and direction survive the lap", () => {
  const back = lap({ shapes: [node(1, "rect", "A"), node(2, "rect", "B"), node(3, "rect", "C")],
    conns: [link(1, 2, { label: "then" }),
            link(2, 3, { label: "yes", dash: "dashed" }),
            link(3, 1, { endArrow: "none" })] });
  const e = back.edges;
  a(e.length === 3, `${e.length} edges came back`);
  a(e[0].label === "then" && e[0].arrow === true && e[0].dash === false, "plain arrow edge");
  a(e[1].label === "yes" && e[1].dash === true, "dashed labelled edge");
  a(e[2].arrow === false, "an arrowless link came back with an arrowhead");
  a(back.skipped === 0, `${back.skipped} statements were skipped`);
});

t("a link to a shape that is not exported is dropped, not dangled", () => {
  const back = lap({ shapes: [node(1, "rect", "A"), node(2, "image", "pic")],
    conns: [link(1, 2)] });
  a(back.edges.length === 0, "an edge to an image node came back");
});

/* ---------- labels: the six that did not survive ---------- */

const survives = (label, type = "rect") => {
  const r = oneNode(type, label);
  a(r.n.length === 1, `${JSON.stringify(label)}: ${r.n.length} nodes came back`);
  a(r.skipped === 0, `${JSON.stringify(label)}: ${r.skipped} statements skipped`);
  a(r.n[0].label === label, `${JSON.stringify(label)} came back as ${JSON.stringify(r.n[0].label)}`);
};

t("a plain label survives", () => survives("Ship it"));

t("a label containing a closing bracket survives", () => survives("step [2]"));

t("a label containing braces survives inside a diamond", () => survives("cost > {x}?", "diamond"));

t("a label containing parentheses survives inside a rounded box", () => survives("retry (twice)", "rounded"));

t("a label containing a semicolon survives", () => survives("Wait; then go"));

t("a label containing a percent comment marker survives", () => survives("100%% done"));

t("a double quote is downgraded to a single quote, both ways", () => {
  const r = oneNode("rect", 'say "hi"');
  a(r.n[0].label === "say 'hi'", `came back as ${JSON.stringify(r.n[0].label)}`);
});

t("a multi-line label survives as a multi-line label", () => survives("line one\nline two"));

t("arrow syntax inside a label is not read as an edge", () => {
  const r = oneNode("rect", "A --> B");
  a(r.n.length === 1 && r.edges.length === 0, "the label was parsed as a link");
  a(r.n[0].label === "A --> B", `came back as ${JSON.stringify(r.n[0].label)}`);
});

t("an edge label containing a pipe survives", () => {
  const back = lap({ shapes: [node(1, "rect", "A"), node(2, "rect", "B")],
    conns: [link(1, 2, { label: "a|b" })] });
  a(back.edges.length === 1, `${back.edges.length} edges came back`);
  a(back.edges[0].label === "a|b", `label came back as ${JSON.stringify(back.edges[0].label)}`);
});

t("an edge label containing a semicolon keeps its edge", () => {
  const back = lap({ shapes: [node(1, "rect", "A"), node(2, "rect", "B")],
    conns: [link(1, 2, { label: "semi;colon" })] });
  a(back.edges.length === 1, `${back.edges.length} edges came back — the link was lost`);
  a(back.edges[0].label === "semi;colon", `label came back as ${JSON.stringify(back.edges[0].label)}`);
});

/* An empty label coming back as the node id is DELIBERATE, not a defect
   (rule 27): a node with no text is unlabelled in Mermaid and `addNode` falls
   back to the id so the box is not blank on re-import. Pinned so the fix above
   is not read as licence to change it. */
t("an empty label deliberately comes back as the node id", () => {
  const r = oneNode("rect", "");
  a(r.n.length === 1 && r.n[0].label === "n1", `came back as ${JSON.stringify(r.n[0].label)}`);
});

/* ---------- the other emitter's output is still readable ---------- */

t("Mermaid written by the share palette also imports", () => {
  // flowcraft-share.js emits `flowchart TD` and plain rectangles from
  // window.FC_GRAPH. It is a second emitter for the same menu phrase; Pro's
  // importer has to read both (see PRO-AUDIT.md).
  const back = parseMermaid('flowchart TD\n    Start["Start"]\n    End["End"]\n    Start -->|go| End');
  a(back.nodes.size === 2, `${back.nodes.size} nodes`);
  a(back.edges.length === 1 && back.edges[0].label === "go", "edge lost");
});

/* Rule 126: each of these separates the shipped importer from a plausible
   wrong one that the round-trip fixtures above cannot tell apart, because the
   exporter never emits the shape in question — but a person pasting Mermaid
   from somewhere else does. */

t("two statements on one line are split on the semicolon OUTSIDE the quotes", () => {
  const back = parseMermaid('graph TD\n  n1["A"]; n2["B"]');
  a(back.nodes.size === 2, `${back.nodes.size} nodes came back from a two-statement line`);
  a(back.skipped === 0, `${back.skipped} skipped`);
});

t("a quoted label whose brackets do not match is refused, not half-read", () => {
  const back = parseMermaid('graph TD\n  n1("A"]');
  const n = [...back.nodes.values()];
  a(back.skipped === 1, `a malformed node was accepted: skipped=${back.skipped}`);
  a(!n.length || n[0].t === "rect", `it was read as a ${n[0] && n[0].t}`);
});

t("the longest bracket wins, so a circle whose label has a paren in it stays a circle", () => {
  const back = parseMermaid('graph TD\n  n1(("a)b"))');
  const n = [...back.nodes.values()];
  a(n.length === 1 && n[0].t === "circle", `came back as ${n.length} node(s), first ${n[0] && n[0].t}`);
  a(n[0].label === "a)b", `label came back as ${JSON.stringify(n[0].label)}`);
});

t("the direction header is read, and an unknown one leaves the default alone", () => {
  a(parseMermaid('graph LR\n  n1["A"]').dir === "LR", "LR was not read");
  a(parseMermaid('flowchart BT\n  n1["A"]').dir === "BT", "BT was not read");
  a(parseMermaid('graph TD\n  n1["A"]').dir === "TD", "TD is not the default");
  a(parseMermaid('graph\n  n1["A"]').dir === "TD", "a headerless graph did not default to TD");
});

t("comments and unsupported statements are counted, not silently dropped", () => {
  const back = parseMermaid('graph TD\n%% a comment line\n  n1["A"]\n  subgraph one\n  end\n  n1 --> n2');
  a(back.nodes.size === 2, `${back.nodes.size} nodes`);
  a(back.skipped >= 2, `skipped counted ${back.skipped}, expected the subgraph and its end`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
