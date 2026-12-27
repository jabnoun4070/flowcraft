/* A selected shape is not highlighted in the Layers panel — N+65.
 *
 * NOT DIAGNOSED WHEN REPORTED. Measured before anything was touched, and the
 * mechanism turned out to be innocent: `renderLayers` DOES set `sel`, on both
 * of its paths. Run against the build as shipped, with a fake host:
 *
 *   render with sel={2}        -> rows: lrow | lrow.sel | lrow
 *   change sel to {1}, no call -> rows: lrow | lrow.sel | lrow      (stale)
 *   change sel to {1}, call it -> rows: lrow | lrow | lrow.sel      (correct)
 *
 * So it is the FIRST candidate — the panel goes stale — and not the second,
 * the wrong row being classed. `renderLayers` runs from `renderAll` and from
 * two handlers inside the panel itself, and NOTHING else calls it.
 *
 * WHICH PATH IS DIFFERENT: an audit of all 75 lines in the page that mutate
 * `sel`, each matched to the first render call within twenty lines of it.
 * Every one of them reaches `renderAll` — except the pointerdown branch that
 * selects a shape you clicked, which ends `renderOverlay(); renderFormat();
 * return;`, and the text editor's open, which ends `renderOverlay();`. Those
 * two are the whole fault. A marquee ends in `renderAll()`, which is why an
 * earlier screenshot showed a row tinted correctly: that selection had not
 * come from a click.
 *
 * THE SWATCHES ARE A SEPARATE CAUSE, and there are two of them, measured on
 * one document:
 *
 *   GROUP row   -> no `.lswatch` element at all — a triangle and a count
 *   shape       -> `background:#…` when it has a fill or a stroke
 *   shape       -> `background:transparent` when it has NEITHER
 *
 * `.lswatch` carries `border:1px solid var(--line)`, so the third case draws
 * an EMPTY OUTLINED SQUARE, not a missing swatch. Nothing here is a selection
 * problem and nothing here is one line of CSS.
 *
 * WHICH ASSERTIONS ARE RED BEFORE THE FIX
 *   behaviour ...... the audit: two sites change the selection and repaint
 *                    everything except the panel
 *   green guards ... the re-class path, the rebuild path, and the swatch
 *                    measurement above, which is pinned so a later change to
 *                    `layerSwatch` cannot quietly turn a colour off
 *
 * No async tests, so there is no drain loop to strand.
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
const constOf = name => (pro.match(new RegExp(`const ${name} = [^;]+;`)) || [""])[0];

/* A host just real enough: it parses its own innerHTML into row objects with a
   working classList, which is what the re-class path writes to. */
class Host {
  constructor(){ this.set(""); }
  set(html){
    this._html = html;
    this.children = (html.match(/<div class="lrow[^"]*"[^>]*>/g) || []).map(tag => {
      const el = { cls: new Set(/class="([^"]*)"/.exec(tag)[1].split(/\s+/).filter(Boolean)) };
      el.classList = { toggle: (c, on) => { if (on) el.cls.add(c); else el.cls.delete(c); },
                       contains: c => el.cls.has(c) };
      return el;
    });
  }
  get innerHTML(){ return this._html; }
  set innerHTML(v){ this.set(v); }
}

function panel(){
  const host = new Host();
  const sc = {
    state: { shapes: [], groupParent: {}, groupOpen: {}, groupNames: {} },
    sel: new Set(),
    $: q => q === "#layersList" ? host : null,
    escXml: s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"),
    layerLabel: s => s.name || s.type,
    groupNameOf: g => sc.state.groupNames[g] || null,
    groupNames: () => sc.state.groupNames,
  };
  const src = [grab("layerRows"), grab("layerRowsSig"), grab("renderLayers"), grab("layerSwatch"),
               grab("groupIsOpen"), grab("groupOpenMap"), grab("groupMemberShapes"),
               grab("groupDescendants"), constOf("GROUP_MAX_DEPTH")].join("\n")
    + "\nlet layersSig = null;\nreturn { renderLayers, layerSwatch };";
  const api = new Function("sc", `with(sc){ ${src} }`)(sc);
  return { api, sc, host };
}
const classes = host => host.children.map(c => [...c.cls].join("."));
const S = (id, type, extra) => Object.assign(
  { id, type, x: 0, y: 0, w: 10, h: 10, fill: "#e11", stroke: "#000" }, extra || {});

/* ---- THE AUDIT. Generated, not hand-picked (rule 67): every line in the page
        that changes `sel`, matched to the first render call that follows it. */
const RENDER = /\brenderAll\(\)|\brenderLayers\(\)|\brenderOverlay\(\)|\bscheduleFullRender\(\)|\brenderFormat\(\)/g;
const MUTATES = /\bsel\s*=\s*new Set\(|\bsel\.clear\(\)|\bsel\.add\(|\bsel\.delete\(/;
const REFRESHES_PANEL = /\brenderAll\(\)|\brenderLayers\(\)|\brenderFullRender\(\)|\bscheduleFullRender\(\)/;

/* Depth-skipping, because a straight forward scan gets the wrong answer here
   and did: the click branch has an `if (e.altKey)` block ending in
   `renderAll(); return;` sitting BETWEEN the selection change and the render
   that branch actually reaches, so a naive "first render within twenty lines"
   reads the nested one and calls the site clean. Render calls found while
   inside a deeper block are skipped. */
const stripLit = l => l.replace(/`[^`]*`/g, "``").replace(/"[^"]*"/g, '""')
                       .replace(/'[^']*'/g, "''").replace(/\/\/.*$/, "");
function auditSelSites(src){
  const lines = src.split("\n");
  const out = [];
  for (let i = 0; i < lines.length; i++){
    if (!MUTATES.test(lines[i])) continue;
    if (/^\s*(\*|\/\/)/.test(lines[i])) continue;      // rule 29 — prose is not code
    let depth = 0, hit = null;
    for (let j = i; j < Math.min(i + 60, lines.length); j++){
      const m = depth <= 0 ? lines[j].match(RENDER) : null;
      if (m){ hit = { line: j + 1, calls: m.join(",") }; break; }
      for (const ch of stripLit(lines[j])){ if (ch === "{") depth++; else if (ch === "}") depth--; }
    }
    out.push({ line: i + 1, text: lines[i].trim(), hit });
  }
  return out;
}

t("CONTROL: the audit finds the selection sites at all, and most of them are fine", () => {
  const sites = auditSelSites(pro);
  a(sites.length > 60, `the audit found only ${sites.length} sites that change the selection`);
  const withRender = sites.filter(s => s.hit);
  a(withRender.length > 60,
    `only ${withRender.length} of ${sites.length} sites have a render in reach — the scan is not landing`);
  const good = sites.filter(s => s.hit && REFRESHES_PANEL.test(s.hit.calls));
  a(good.length > 60, `only ${good.length} of ${sites.length} sites refresh the panel — the audit is miscounting`);
  /* Polarity, said out loud: nearly every site SHOULD come back clean. An
     audit that flags most of them is measuring its own scan, not the page. */
  a(sites.length - good.length < 8,
    `${sites.length - good.length} sites flagged — that is the scan failing, not the page`);
});

t("no branch changes the selection and then repaints everything EXCEPT the panel", () => {
  /* The signature of the fault: a render happens, so the canvas and the format
     panel are up to date and it does not look like a missed repaint — but the
     one call that would re-class the rows is absent. */
  const bad = auditSelSites(pro).filter(s =>
    s.hit && !REFRESHES_PANEL.test(s.hit.calls));
  a(!bad.length, "the panel is left stale by:\n  " +
    bad.map(s => `line ${s.line}: ${s.text}  ->  line ${s.hit.line}: ${s.hit.calls}`).join("\n  "));
});

/* ---- GREEN guards: the mechanism itself, which was never broken ---------- */
t("GUARD: the re-class path follows the selection without rebuilding the rows", () => {
  const { api, sc, host } = panel();
  sc.state.shapes = [S(1, "rect"), S(2, "ellipse"), S(3, "path")];
  sc.sel = new Set([2]);
  api.renderLayers();
  const first = host.innerHTML;
  a(classes(host).join("|") === "lrow|lrow.sel|lrow",
    `the initial render classed ${classes(host).join("|")}`);
  sc.sel = new Set([1]);
  api.renderLayers();
  a(classes(host).join("|") === "lrow|lrow|lrow.sel",
    `after a selection change the rows read ${classes(host).join("|")}`);
  a(host.innerHTML === first, "the panel was rebuilt when only the selection had changed");
});

t("GUARD: the panel goes stale if nobody calls renderLayers — which is the fault", () => {
  /* The control for the audit above: without this, "the panel is stale" is a
     claim about a call site rather than a measured consequence. */
  const { api, sc, host } = panel();
  sc.state.shapes = [S(1, "rect"), S(2, "ellipse")];
  sc.sel = new Set([1]);
  api.renderLayers();
  const before = classes(host).join("|");
  sc.sel = new Set([2]);                                 // selection changes, no render
  a(classes(host).join("|") === before,
    "the rows re-classed themselves with no render — this guard is measuring nothing");
  api.renderLayers();
  a(classes(host).join("|") !== before, "renderLayers did not pick the change up");
});

t("GUARD: a rebuild classes the right row too, so both paths agree", () => {
  const { api, sc, host } = panel();
  sc.state.shapes = [S(1, "rect"), S(2, "ellipse"), S(3, "path")];
  sc.sel = new Set([3]);
  api.renderLayers();
  const reclassed = classes(host).join("|");
  sc.state.shapes[1].name = "renamed";                   // changes the signature
  api.renderLayers();
  a(classes(host).join("|") === reclassed,
    `the rebuild classed ${classes(host).join("|")} where the re-class gave ${reclassed}`);
  /* And the rebuild has to have actually happened. Without this the assertion
     above is satisfied by the FAST path — the classes are right either way —
     so dropping the signature check entirely survived its own sabotage while
     leaving every row label stale. */
  a(/renamed/.test(host.innerHTML),
    "the row label did not follow the rename — the fast path ran when the rows had changed");
});

/* ---- The swatch question, pinned as a measurement ------------------------ */
t("a row's swatch: a group has none, a painted shape has a colour, an unpainted one is transparent", () => {
  const { api, sc, host } = panel();
  sc.state.shapes = [
    S(1, "rect", { fill: "#e11", stroke: "#000" }),
    S(2, "path", { fill: "none", stroke: "#37f" }),     // stroke stands in for fill
    S(3, "path", { fill: "none", stroke: "none" }),     // neither
    S(4, "rect", { fill: "#ff0", stroke: "#000", grp: "gA" }),
    S(5, "rect", { fill: "#0ff", stroke: "#000", grp: "gA" }),
  ];
  api.renderLayers();
  const rows = host.innerHTML.split(/(?=<div class="lrow)/).filter(x => x.startsWith("<div"));
  const read = r => {
    const id = /data-lrow="(\d+)"/.exec(r);
    const sw = /<span class="lswatch" style="([^"]*)"/.exec(r);
    return [id ? "shape" + id[1] : "group", sw ? sw[1] : "NONE"];
  };
  const got = Object.fromEntries(rows.map(read));
  a(got.group === "NONE", `a group row grew a swatch: ${got.group}`);
  a(got.shape1 === "background:#e11", `a filled shape: ${got.shape1}`);
  a(got.shape2 === "background:#37f", `a stroke-only shape should show its stroke: ${got.shape2}`);
  a(got.shape3 === "background:transparent", `an unpainted shape: ${got.shape3}`);
  /* And the CSS that makes case three an outlined EMPTY square rather than a
     gap — which is what tells the two causes apart in a screenshot. */
  a(/\.lrow \.lswatch\{[^}]*border:1px solid/.test(pro.replace(/\s+/g, " ").replace(/ \{/g, "{")),
    "the swatch lost its border, so an unpainted row is now indistinguishable from a group row");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
