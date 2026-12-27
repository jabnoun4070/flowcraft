/* Wave 1 — the shortcut and input bugs, all reported from a browser session.

   Each fix here had a located cause before a line was changed; each test below
   was watched failing against the original file. The Ctrl+D half lives in
   modifier-paths.test.mjs, next to the other keydown-branch work.

   The clipboard tests run the REAL copySel and the real paste handler, lifted
   out of the page, against a fake clipboard event. Asserting that the source
   contains a `clipParse` call would prove the call exists, not that it wins
   over the image branch — and "the image branch wins" was the entire bug. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const grab = n => {
  const i = pro.indexOf(`function ${n}(`);
  a(i > 0, `${n} not found`);
  let d = 0, j = i;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const grabConst = re => { const m = re.exec(pro); a(m, `not found: ${re}`); return m[0]; };

/* Lift the paste listener body. It is a window.addEventListener("paste", …)
   arrow, so take the callback and wrap it. */
function grabPasteHandler() {
  const key = 'window.addEventListener("paste", e => {';
  const i = pro.indexOf(key);
  a(i > 0, "paste handler not found");
  const start = i + key.length - 1;              // at the opening brace
  let d = 0, j = start;
  while (true) { if (pro[j] === "{") d++; else if (pro[j] === "}") { d--; if (!d) break; } j++; }
  return `function onPaste(e)${pro.slice(start, j + 1)}`;
}

/* A scope with just enough of the page to run copy and paste, around a
   STATEFUL fake OS clipboard.

   The statefulness is the point, and the first version of this file got it
   wrong. With a stateless fake, the "stale screenshot" test passed against the
   ORIGINAL code — because removing copySel's write simply left the paste event
   empty, so it fell through to the in-page clipboard and pasted the right
   thing for entirely the wrong reason. Ground rule 8, caught by running it.

   A real OS clipboard holds ONE thing: a screenshot puts an image there, and a
   later text write replaces it. Modelling that is what makes the test able to
   fail. */
function osClipboard() {
  const os = { text: "", image: false };
  return {
    os,
    screenshot() { os.image = true; os.text = ""; },
    writeText(txt) { os.text = txt; os.image = false; return Promise.resolve(); },
    /* What the browser would hand a paste listener, given the OS state. */
    event() {
      const e = {
        clipboardData: {
          getData: () => os.text,
          items: os.image ? [{ type: "image/png", getAsFile: () => ({}) }] : [],
        },
        preventDefault() { e._prevented = true; },
      };
      return e;
    },
  };
}

function scope() {
  const log = { toasts: [], images: 0, pasted: 0 };
  const os = osClipboard();
  const sc = {
    sel: new Set([1]),
    clipboard: null,
    state: { shapes: [{ id: 1, x: 10, y: 10, w: 50, h: 50, type: "rect", text: "A" }], conns: [], nextId: 9 },
    byId(id) { return this.state.shapes.find(s => s.id === id); },
    toast: m => log.toasts.push(m),
    pasteClip() { log.pasted++; },
    editorActive: null,
    importImageFile() { log.images++; },
    toWorld: () => ({ x: 0, y: 0 }),
    svg: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }) },
    document: { activeElement: { tagName: "BODY", isContentEditable: false } },
    navigator: { clipboard: { writeText: txt => os.writeText(txt) } },
    window: {},
    Promise,
    JSON, Array, String, Object, Math, Number,
  };
  const src = [
    grabConst(/const FC_CLIP_TAG = [^\n]*\n/),
    grabConst(/const FC_CLIP_MAX = [^\n]*\n/),
    grab("clipPayload"), grab("clipParse"), grab("copySel"), grabPasteHandler(),
    "return { copySel, onPaste, clipParse, clipPayload };",
  ].join("\n");
  const api = new Function("scope", `with(scope){ ${src} }`)(sc);
  return { api, sc, log, os };
}

/* ------------------------------------------------------------------ */

t("copying inside Pro also writes to the system clipboard", () => {
  const { api, os } = scope();
  api.copySel();
  a(os.os.text.startsWith("FlowCraftPro/clip-v1:"), `clipboard holds: ${os.os.text.slice(0, 30) || "(nothing)"}`);
  a(os.os.image === false, "the text write should have displaced the image");
});

t("THE BUG: a screenshot taken earlier no longer beats a fresh internal copy", () => {
  // Exactly the reported sequence: screenshot something, then copy inside Pro,
  // then paste. Before the fix, copySel never touched the system clipboard, so
  // the screenshot was still there and the image branch matched — every time,
  // for the rest of the session.
  const { api, os, log } = scope();
  os.screenshot();
  api.copySel();
  api.onPaste(os.event());
  a(log.pasted === 1, "the shapes copied two seconds ago were not pasted");
  a(log.images === 0, "the older screenshot was imported instead");
});

t("a genuinely newer screenshot still wins", () => {
  // The fix must not invert the bug: copy first, screenshot second, and the
  // screenshot is what should land.
  const { api, os, log } = scope();
  api.copySel();
  os.screenshot();
  api.onPaste(os.event());
  a(log.images === 1, "the newer screenshot should have been imported");
  a(log.pasted === 0, "it pasted the older internal copy over a newer screenshot");
});

t("a FlowCraft payload from another tab pastes without an internal copy", () => {
  const A = scope(), B = scope();
  A.api.copySel();
  a(B.sc.clipboard === null, "fixture: tab B has copied nothing");
  B.api.onPaste({ clipboardData: { getData: () => A.os.os.text, items: [] }, preventDefault(){} });
  a(B.log.pasted === 1, "a payload from another tab did not paste");
});

t("ordinary text on the clipboard is not mistaken for a payload", () => {
  const { api, os, log } = scope();
  os.writeText("just some words I copied from a web page");
  api.onPaste(os.event());
  a(log.pasted === 0, "plain text was treated as a shape payload");
});

t("a corrupt or truncated payload is ignored rather than throwing", () => {
  const { api } = scope();
  a(api.clipParse("FlowCraftPro/clip-v1:{not json") === null, "bad JSON should give null");
  a(api.clipParse("FlowCraftPro/clip-v1:{}") === null, "a payload with no shapes should give null");
  a(api.clipParse("") === null, "empty should give null");
});

t("an oversized selection stays local instead of pushing megabytes to the clipboard", () => {
  const { api, sc, os } = scope();
  sc.state.shapes[0].href = "data:image/png;base64," + "A".repeat(1000000);
  api.copySel();
  a(os.os.text === "", "a huge payload was pushed to the system clipboard");
  a(sc.clipboard && sc.clipboard.shapes.length === 1, "the in-page copy should still work");
});

/* ------------------------------------------------------------------
   Ctrl+S — one key, one action
   ------------------------------------------------------------------ */

t("Ctrl+S no longer both cloud-saves and downloads", () => {
  const cloud = readFileSync(new URL("../flowcraft-cloud-ui-pro.js", import.meta.url), "utf8");
  // The cloud module claims the unshifted key...
  a(/\(e\.ctrlKey\|\|e\.metaKey\) && !e\.shiftKey && !e\.altKey && e\.key\.toLowerCase\(\)==="s"/.test(cloud),
    "the cloud module still claims every Ctrl+S variant");
  // ...and announces itself, so the page's own branch can stand aside.
  a(/window\.fcCloudSave = saveNow/.test(cloud), "the cloud module does not announce itself");
  // The page downloads only on Shift, or when there is no cloud module at all.
  const src = pro.slice(pro.indexOf('else if (meta && e.key.toLowerCase()==="s")'), 0) ||
              pro.match(/else if \(meta && e\.key\.toLowerCase\(\)==="s"\)\{[\s\S]*?\n  \}/)[0];
  a(/if \(e\.shiftKey\)\{ saveJSONFile\(\)/.test(src), "Ctrl+Shift+S does not download");
  a(/else if \(!window\.fcCloudSave\)\{ saveJSONFile\(\)/.test(src),
    "a plain Ctrl+S still downloads even when the cloud module is present");
});


/* ------------------------------------------------------------------
   Group selection geometry
   ------------------------------------------------------------------ */

const geom = () => {
  const sc = { Math, Infinity, JSON, Array, Number };
  const src = [grab("shapeCorners"), grab("shapesBBox"),
               "return { shapeCorners, shapesBBox };"].join("\n");
  return new Function("scope", `with(scope){ ${src} }`)(sc);
};

t("an unrotated shape's box is just its box", () => {
  const { shapesBBox } = geom();
  const b = shapesBBox([{ x:10, y:20, w:30, h:40 }]);
  a(b.x===10 && b.y===20 && b.w===30 && b.h===40, `got ${JSON.stringify(b)}`);
});

t("THE BUG: a rotated member no longer hangs outside its own selection box", () => {
  // A 100x20 bar turned 90 degrees occupies a 20x100 column. The old min/max
  // over x, y, w, h reported the UNROTATED 100x20 — so the bar stuck out of the
  // box top and bottom, and the group scale anchored on a corner that wasn't
  // where it was drawn.
  const { shapesBBox } = geom();
  const bar = { x:0, y:0, w:100, h:20, rot:90 };
  const b = shapesBBox([bar]);
  // centre is (50,10); rotating 90 degrees gives a 20 wide, 100 tall box on it
  a(Math.abs(b.w - 20) < 1e-9, `width came out ${b.w}, expected 20`);
  a(Math.abs(b.h - 100) < 1e-9, `height came out ${b.h}, expected 100`);
  a(Math.abs(b.x - 40) < 1e-9, `x came out ${b.x}, expected 40`);
  a(Math.abs(b.y + 40) < 1e-9, `y came out ${b.y}, expected -40`);
});

t("CONTROL — the old arithmetic gets that case wrong", () => {
  // Without this, the test above would pass against a helper that ignored
  // rotation entirely for some other reason.
  const bar = { x:0, y:0, w:100, h:20, rot:90 };
  const oldW = Math.max(bar.x+bar.w) - Math.min(bar.x);
  a(Math.abs(oldW - 20) > 1, "the old min/max would have agreed, so this proves nothing");
});

t("a 45-degree square grows its box by root two", () => {
  const { shapesBBox } = geom();
  const b = shapesBBox([{ x:0, y:0, w:10, h:10, rot:45 }]);
  a(Math.abs(b.w - 10*Math.SQRT2) < 1e-9, `width ${b.w}`);
  a(Math.abs(b.h - 10*Math.SQRT2) < 1e-9, `height ${b.h}`);
});

t("the box of several shapes contains every one of their corners", () => {
  const { shapesBBox, shapeCorners } = geom();
  const list = [
    { x:0,   y:0,   w:40, h:40, rot:0   },
    { x:100, y:30,  w:60, h:20, rot:30  },
    { x:-20, y:-50, w:25, h:80, rot:200 },
  ];
  const b = shapesBBox(list);
  for (const s of list) for (const [x,y] of shapeCorners(s)){
    a(x >= b.x-1e-9 && x <= b.x+b.w+1e-9, `corner x ${x} outside [${b.x}, ${b.x+b.w}]`);
    a(y >= b.y-1e-9 && y <= b.y+b.h+1e-9, `corner y ${y} outside [${b.y}, ${b.y+b.h}]`);
  }
});

t("an empty list gives null rather than an infinite box", () => {
  const { shapesBBox } = geom();
  a(geom().shapesBBox([]) === null, "empty should be null");
});

t("group rotation is wired to the overlay handle and a drag branch", () => {
  // The arithmetic is exercised above; this pins that it is reachable at all.
  // The handle was gated out entirely by `sel.size === 1` before.
  a(/data-grot="1"/.test(pro), "no group rotate handle is drawn");
  a(/if \(t\.dataset\.grot\)\{/.test(pro), "nothing starts a group rotate drag");
  a(/d\.kind === "grotate"/.test(pro), "no pointermove branch handles it");
});

t("the group scale box and the drag that follows it agree on the anchor", () => {
  // They each computed their own bounds. If one is rotation-aware and the other
  // is not, the box you see and the corner that stays put are different points.
  const overlay = pro.slice(pro.indexOf("// Group scale box:"), pro.indexOf("if (selConn != null){"));
  const handler = pro.slice(pro.indexOf("if (t.dataset.gsc){"), pro.indexOf('if (t.dataset.h){'));
  a(/shapesBBox\(ss\)/.test(overlay), "the drawn box does not use shapesBBox");
  a(/shapesBBox\(ss\)/.test(handler), "the scale drag does not use shapesBBox");
});

t("bbox() shares the corner helper with the overlay", () => {
  const src = grab("bbox");
  a(/shapeCorners\(s\)/.test(src), "the exporter still has its own copy of the arithmetic");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
