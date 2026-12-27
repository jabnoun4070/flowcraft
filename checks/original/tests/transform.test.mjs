/* Transform Again (Ctrl/Cmd+D). The module shipped complete but was never
   imported by anything — it sat orphaned in the repo. These tests cover the
   adapter contract as well as the module, because a wired-up module with a
   mismatched adapter fails silently. */
import { readFileSync } from "node:fs";
import { FCTransform } from "../flowcraft-transform.js";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

/* A fake tool that records what the module asks it to do. */
function makeTool(){
  const shapes = new Map([[1, { id:1, x:0, y:0, w:10, h:10 }]]);
  let nextId = 2, selection = new Set([1]);
  const log = [];
  return {
    shapes, log, get selection(){ return selection; },
    adapter: {
      hasSelection: () => selection.size > 0,
      selection: () => [...selection],
      select: (ids) => { selection = new Set(ids); },
      duplicate: () => {
        const made = [];
        for (const id of [...selection]){
          const src = shapes.get(id);
          const c = { ...src, id: nextId++ };
          shapes.set(c.id, c); made.push(c.id);
        }
        selection = new Set(made);
        log.push("duplicate");
        return made;
      },
      move: (ids, dx, dy) => {
        for (const id of ids){ const s = shapes.get(id); if (s){ s.x += dx; s.y += dy; } }
        log.push(`move ${dx},${dy}`);
      },
      bounds: (ids) => {
        let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
        for (const id of ids){ const s = shapes.get(id); if(!s) continue;
          x1=Math.min(x1,s.x); y1=Math.min(y1,s.y); x2=Math.max(x2,s.x+s.w); y2=Math.max(y2,s.y+s.h); }
        return Number.isFinite(x1) ? {x:x1,y:y1,w:x2-x1,h:y2-y1} : null;
      },
      mirror: (ids, axis, cx, cy) => { log.push(`mirror ${axis}`); },
      pushHistory: () => log.push("history"),
      commit: () => log.push("commit"),
    }
  };
}

t("again() does nothing before anything is recorded", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.clear();
  FCTransform.again();
  a(tool.log.length === 0, `should be inert, did: ${tool.log.join(", ")}`);
});

t("records a move and repeats it exactly", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.clear();
  FCTransform.record(30, 0, false);
  FCTransform.again();
  a(tool.log.includes("move 30,0"), `expected the same delta, did: ${tool.log.join(", ")}`);
});

t("repeating a copy also copies", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.clear();
  FCTransform.record(20, 0, true);          // an Alt+drag
  FCTransform.again();
  a(tool.log.includes("duplicate"), `should duplicate, did: ${tool.log.join(", ")}`);
  a(tool.log.indexOf("duplicate") < tool.log.indexOf("move 20,0"), "duplicate must precede the move");
});

t("a negligible move is not recorded", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.clear();
  FCTransform.record(0.001, 0, false);
  FCTransform.again();
  a(tool.log.length === 0, "sub-pixel jitter should not become a repeat");
});

t("step and repeat produces N evenly spaced copies", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.stepRepeat({ count:3, dx:25, dy:0 });
  const xs = [...tool.shapes.values()].map(s => s.x).sort((p,q)=>p-q);
  // "Copies" means copies: the original plus 3 more.
  a(tool.shapes.size === 4, `1 original + 3 copies, got ${tool.shapes.size}`);
  a(xs.join(",") === "0,25,50,75", `expected 0,25,50,75 got ${xs.join(",")}`);
});

t("the dialog's Copies field means copies", () => {
  // Reported from a browser: "Copies: 3" put FIVE circles on the canvas. The
  // dialog passed `count: n + 1` "for the original", but stepRepeat's count is
  // already copies-not-counting-the-original — so 3 became 4 copies, 5 shapes.
  // Read what the dialog actually passes and run it, rather than trusting the
  // label: the two halves each looked right on their own.
  const src = read("flowcraft-transform.js");
  const call = src.match(/#srN"\)\.value \|\| 1;[\s\S]*?this\.stepRepeat\(\{[\s\S]*?count: ([^,]+),/);
  a(call, "couldn't find what the dialog passes as count");
  const typed = 3;
  const passed = new Function("n", `return (${call[1]});`)(typed);

  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.stepRepeat({ count: passed, dx:25, dy:0 });
  a(tool.shapes.size === typed + 1,
    `typing Copies=${typed} put ${tool.shapes.size} shapes on the canvas, expected ${typed + 1}`);
});

t("step and repeat is one undo step", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.stepRepeat({ count:4, dx:10, dy:10 });
  const pushes = tool.log.filter(x => x === "history").length;
  a(pushes === 1, `should push history once, pushed ${pushes}`);
});

t("guards against a missing selection", () => {
  const tool = makeTool();
  const empty = { ...tool.adapter, hasSelection: () => false };
  FCTransform.init(empty);
  FCTransform.clear();
  FCTransform.record(10, 0, false);
  FCTransform.again();
  FCTransform.stepRepeat({ count:3, dx:10, dy:0 });
  a(true, "no throw with an empty selection");
});

/* ---- the adapter Pro supplies must satisfy that contract ---- */

t("Pro registers an adapter with every method the module calls", () => {
  const ui = read("flowcraft-cloud-ui-pro.js");
  a(ui.includes("FCTransform.init("), "Pro never initialises the module");
  for (const fn of ["hasSelection","duplicate","move","pushHistory","commit"])
    a(new RegExp(fn + "\\s*:").test(ui), `Pro's adapter is missing ${fn}()`);
});

t("Pro exposes the globals its adapter reaches for", () => {
  const pro = read("flowcraft-pro.html");
  // `sel` is a top-level let, so it needs an accessor, not a copy.
  a(pro.includes('defineProperty(window, "sel"'), "sel is not exposed live");
  for (const g of ["byId","duplicateSel","pushHistory"])
    a(pro.includes(`window.${g} =`), `window.${g} is not exposed — adapter would fail silently`);
});

t("palette entries call methods that exist", () => {
  const ui = read("flowcraft-cloud-ui-pro.js");
  const mod = read("flowcraft-transform.js");
  for (const m of [...ui.matchAll(/FCTransform\.(\w+)\(/g)].map(x => x[1]))
    a(new RegExp("^\\s*" + m + "\\(", "m").test(mod), `FCTransform.${m}() does not exist`);
});

t("the module is actually imported somewhere", () => {
  const ui = read("flowcraft-cloud-ui-pro.js");
  a(/import .*flowcraft-transform\.js/.test(ui), "module is orphaned again");
});


t("step and repeat builds a grid with rows", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.stepRepeat({ count:2, dx:30, dy:0, rows:2, rowGap:40 });
  const pts = [...tool.shapes.values()].map(s => `${s.x},${s.y}`).sort();
  // original at 0,0 + 2 copies across + a second row
  a(tool.shapes.size >= 4, `expected a grid, got ${tool.shapes.size} items`);
  a(pts.some(p => p.endsWith(",40")), `no second row: ${pts.join(" | ")}`);
});

t("no copy lands on top of the original", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.stepRepeat({ count:3, dx:20, dy:0 });
  const pts = [...tool.shapes.values()].map(s => `${s.x},${s.y}`);
  a(new Set(pts).size === pts.length, `overlapping copies: ${pts.join(" | ")}`);
});

t("offsets do not compound across copies", () => {
  const tool = makeTool();
  FCTransform.init(tool.adapter);
  FCTransform.stepRepeat({ count:4, dx:10, dy:0 });
  const xs = [...tool.shapes.values()].map(s => s.x).sort((p,q)=>p-q);
  const gaps = xs.slice(1).map((v,i) => v - xs[i]);
  a(gaps.every(g => Math.abs(g - 10) < 0.001),
    `spacing should be even, got ${xs.join(",")} (gaps ${gaps.join(",")})`);
});


/* ---- the wiring inside Pro's canvas ---- */

t("Pro records drag deltas using the real item fields", () => {
  const pro = read("flowcraft-pro.html");
  a(pro.includes("FCTransform.record("), "Pro never records a move");
  // items entries are { s, x, y } — using x0/y0 would silently yield NaN.
  a(pro.includes("it.s.x - it.x"), "delta uses the wrong field name");
  a(!/it\.x0|it\.y0/.test(pro), "references x0/y0, which do not exist on move items");
});

t("alt-drag is flagged so a repeat also copies", () => {
  const pro = read("flowcraft-pro.html");
  a(pro.includes("altCopy:true"), "alt-drag never sets altCopy");
  a(pro.includes("d.altCopy"), "altCopy is set but never read");
});

t("recorded deltas are guarded against NaN", () => {
  const pro = read("flowcraft-pro.html");
  const i = pro.indexOf("FCTransform.record(");
  const around = pro.slice(Math.max(0, i - 260), i + 60);
  a(around.includes("Number.isFinite"), "a NaN delta would poison every later Ctrl+D");
});

console.log(`\n${pass} passed, ${fail} failed`);
