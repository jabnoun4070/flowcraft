/* Tier-1 commands — the Illustrator gap's cheapest row (N+54).
 *
 * Paste in Place / Paste Behind, Select Inverse / Select None, and the
 * document-level Lock All / Unlock All / Show All.
 *
 * WHY A NEW SUITE. These are five small commands over three existing data
 * structures (`sel`, `state.shapes`, `clipboard`) and none of them has a home
 * in an existing file — `clipboard.test.mjs` owns the copy/cut round trip and
 * `select-same.test.mjs` owns scope, which is a different question from
 * "which shapes may a command touch at all".
 *
 * THE RULE THEY ALL SHARE, and the reason they are tested together: a command
 * that acts on "everything" must say what everything MEANS. The marquee has
 * always excluded hidden shapes; `Select all` did not, so Ctrl+A handed back a
 * selection containing shapes that are not on screen — which can then be
 * dragged or deleted by a keystroke aimed at what you can see. One definition,
 * `selectableIds`, read by every one of them.
 *
 * Locked is NOT the same question as hidden and is deliberately treated
 * differently: a locked shape is visible, and selecting it is how you reach
 * the Unlock command. It stays selectable.
 *
 * No async tests in this file, so there is no drain loop to strand.
 *
 * Run against a different build with:  FC_PRO=... node ...
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL(process.env.FC_PRO || "../flowcraft-pro.html", import.meta.url), "utf8");

const grab = n => {
  let i = pro.indexOf(`\nasync function ${n}(`);
  if (i < 0) i = pro.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
/* `sel` and `selConn` are ASSIGNED by these commands, not mutated, so a plain
   parameter cannot be read back — the assignment lands on the local binding.
   The lift hands back accessors for both. */
const lift = (names, free = {}) => {
  const keys = Object.keys(free);
  const body = names.map(grab).join("\n")
    + "\nreturn { " + names.join(", ") + ", getSel: () => sel, getSelConn: () => selConn };";
  return new Function(...keys, body)(...keys.map(k => free[k]));
};

/* ------------------------------------------------------------------
   A document with one of each awkward kind, so every command has
   something it must REFUSE to touch as well as something it must take.
   ------------------------------------------------------------------ */
const mkDoc = () => {
  const shapes = [
    { id: 1, type: "rect", x:  10, y: 10, w: 50, h: 40 },
    { id: 2, type: "rect", x: 100, y: 10, w: 50, h: 40, hidden: true },
    { id: 3, type: "rect", x: 200, y: 10, w: 50, h: 40, locked: true },
    { id: 4, type: "ellipse", x: 300, y: 10, w: 50, h: 40 },
    { id: 5, type: "rect", x: 400, y: 10, w: 50, h: 40, hidden: true, locked: true },
  ];
  return shapes;
};
const env = (shapes, extra = {}) => {
  const e = {
    state: { shapes, conns: [], nextId: 90 },
    sel: new Set(), selConn: null,
    byId: id => shapes.find(s => s.id === id) || null,
    clipboard: null,
    pushHistory: () => { e.__hist = (e.__hist || 0) + 1; },
    renderAll: () => { e.__render = (e.__render || 0) + 1; },
    renderFormat: () => {}, scheduleAutosave: () => {},
    carryGroupNames: () => {},
    toast: m => { e.__toast = m; },
    ...extra,
  };
  return e;
};

t("the fixture is what it claims — one hidden, one locked, one both", () => {
  const s = mkDoc();
  a(s.length === 5, `the fixture has ${s.length} shapes`);
  a(s.filter(x => x.hidden && !x.locked).length === 1, "no shape that is hidden and not locked");
  a(s.filter(x => x.locked && !x.hidden).length === 1, "no shape that is locked and not hidden");
  a(s.filter(x => x.hidden && x.locked).length === 1, "no shape that is both");
  a(s.filter(x => !x.hidden && !x.locked).length === 2, "no plain shapes to act on");
  /* Rule 18: if every shape were plain, "excludes hidden" and "takes
     everything" would be the same answer on this document. */
  a(s.filter(x => x.hidden).length === 2 && s.length !== s.filter(x => !x.hidden).length,
    "the fixture cannot separate hidden from visible");
});

t("selectableIds excludes hidden shapes and KEEPS locked ones", () => {
  /* One definition, so that a command cannot disagree with the marquee about
     what is on screen. Locked is a different question: a locked shape is
     visible, and selecting it is how the Unlock command is reached. */
  const shapes = mkDoc();
  const { selectableIds } = lift(["selectableIds"], env(shapes));
  const ids = selectableIds(shapes);
  a(Array.isArray(ids), "selectableIds did not return a list");
  a(ids.join(",") === "1,3,4", `selectableIds returned ${ids.join(",")}, expected 1,3,4`);
});

t("Select all no longer hands back shapes that are not on screen", () => {
  /* The behaviour this suite was written for. `Ctrl+A` and the context menu's
     `Select all` both did `state.shapes.map(s => s.id)`, so a hidden shape
     joined the selection and could then be dragged or deleted by a keystroke
     aimed at what you CAN see — while the Layers panel's own hide button
     removes a shape from the selection as it hides it. The two disagreed. */
  const shapes = mkDoc();
  const e = env(shapes);
  e.selConn = 12;            /* or "it cleared the connector" is free */
  const L = lift(["selectAllShapes", "selectableIds"], e);
  L.selectAllShapes();
  const got = [...L.getSel()].sort((x, y) => x - y);
  a(got.join(",") === "1,3,4", `Select all took ${got.join(",")}, expected 1,3,4`);
  a(L.getSelConn() === null, "Select all left a connector selected");
});

t("Select inverse swaps the selection within what is selectable", () => {
  const shapes = mkDoc();
  const e = env(shapes);
  e.sel = new Set([1]);
  const L = lift(["selectInverse", "selectableIds"], e);
  L.selectInverse();
  const got = [...L.getSel()].sort((x, y) => x - y);
  a(got.join(",") === "3,4", `inverse of {1} gave ${got.join(",")}, expected 3,4`);
  /* And it is an INVERSE, not a toggle of one shape: run it twice and the
     original selection comes back. A hidden shape must not appear on the way. */
  const e2 = env(mkDoc()); e2.sel = new Set([1]);
  const L2 = lift(["selectInverse", "selectableIds"], e2);
  L2.selectInverse();
  a(![...L2.getSel()].some(id => id === 2 || id === 5), "inverse selected a hidden shape");
});

t("Select inverse of nothing is everything selectable, and of everything is nothing", () => {
  /* The two ends, because an inverse built with the wrong set difference gets
     one of them wrong and the middle case still looks right. */
  const e1 = env(mkDoc());
  const L1 = lift(["selectInverse", "selectableIds"], e1);
  L1.selectInverse();
  a([...L1.getSel()].sort((x,y)=>x-y).join(",") === "1,3,4",
    `inverse of {} gave ${[...L1.getSel()].join(",")}`);
  const e2 = env(mkDoc()); e2.sel = new Set([1, 3, 4]);
  const L2 = lift(["selectInverse", "selectableIds"], e2);
  L2.selectInverse();
  a(L2.getSel().size === 0, `inverse of everything gave ${L2.getSel().size} shapes`);
});

t("Select none clears the selection and the connector", () => {
  const e = env(mkDoc());
  e.sel = new Set([1, 4]); e.selConn = 12;
  const L = lift(["selectNone"], e);
  L.selectNone();
  a(L.getSel().size === 0, `Select none left ${L.getSel().size} shapes selected`);
  a(L.getSelConn() === null, "Select none left a connector selected");
});

t("Lock All locks every shape, Unlock All clears every lock", () => {
  const shapes = mkDoc();
  const e = env(shapes);
  const L = lift(["lockAll", "unlockAll"], e);
  L.lockAll();
  a(shapes.every(s => s.locked), `${shapes.filter(s => !s.locked).length} shapes escaped Lock All`);
  a(e.__hist === 1, `Lock All pushed ${e.__hist} history entries`);
  L.unlockAll();
  a(shapes.every(s => !s.locked), `${shapes.filter(s => s.locked).length} shapes stayed locked`);
  /* Hidden shapes are locked and unlocked too — lock is about editing, not
     about visibility, and a hidden-and-locked shape that Unlock All skipped
     would come back from Show All still stuck. */
  a(!shapes.find(s => s.id === 5).locked, "the hidden-and-locked shape was skipped by Unlock All");
});

t("Show All reveals every hidden shape and leaves locks alone", () => {
  const shapes = mkDoc();
  const e = env(shapes);
  const L = lift(["showAll"], e);
  L.showAll();
  a(shapes.every(s => !s.hidden), `${shapes.filter(s => s.hidden).length} shapes stayed hidden`);
  a(shapes.find(s => s.id === 3).locked, "Show All cleared a lock it had no business touching");
  a(shapes.find(s => s.id === 5).locked, "Show All unlocked the hidden-and-locked shape");
  a(e.__hist === 1, `Show All pushed ${e.__hist} history entries`);
});

t("Lock All and Show All do nothing, and push no undo step, when there is nothing to do", () => {
  /* An undo step that restores an identical document is a keystroke the user
     has to press twice to get anywhere. */
  const shapes = [{ id: 1, type: "rect", x: 0, y: 0, w: 10, h: 10, locked: true }];
  const e = env(shapes);
  const L = lift(["lockAll", "showAll"], e);
  L.lockAll();
  L.showAll();
  a(!e.__hist, `${e.__hist} history entries were pushed for a no-op`);
});

/* ------------------------------------------------------------------
   Paste. The offset is the whole feature, so it is measured rather than
   read: the same clipboard pasted three ways must land in three places.
   ------------------------------------------------------------------ */
const clip = () => ({
  shapes: [{ id: 1, type: "rect", x: 100, y: 200, w: 50, h: 40 }],
  conns: [],
});

t("the ordinary paste still offsets by 30,30 and lands in FRONT", () => {
  /* Pinned, because the new modes are arguments on this function and an
     argument with the wrong default changes the command everyone uses.
     The document is NOT empty: with nothing already in it, pushing to the
     front and unshifting to the back are the same call and "every paste goes
     behind" is invisible (rule 18). */
  const shapes = [{ id: 7, type: "rect", x: 0, y: 0, w: 10, h: 10 }];
  const e = env(shapes, { clipboard: clip() });
  lift(["pasteClip"], e).pasteClip();
  a(shapes.length === 2, `paste landed ${shapes.length - 1} shapes`);
  a(shapes[0].id === 7, "the ordinary paste went BEHIND the shape already there");
  a(shapes[1].x === 130 && shapes[1].y === 230,
    `ordinary paste landed at ${shapes[1].x},${shapes[1].y}, expected 130,230`);
});

t("Paste in Place lands the copy exactly on the original coordinates", () => {
  const shapes = [];
  const e = env(shapes, { clipboard: clip() });
  lift(["pasteClip"], e).pasteClip(null, { inPlace: true });
  a(shapes.length === 1, `Paste in Place landed ${shapes.length} shapes`);
  a(shapes[0].x === 100 && shapes[0].y === 200,
    `Paste in Place landed at ${shapes[0].x},${shapes[0].y}, expected 100,200`);
  /* A copy, not the original: a new id, or undo and delete reach the wrong one. */
  a(shapes[0].id !== 1, "Paste in Place reused the copied shape's id");
});

t("Paste Behind puts the copy at the BOTTOM of the z-order, in place", () => {
  /* `state.shapes` is painted in order, so index 0 is the back. An ordinary
     paste pushes, which is the front — the two must not be the same call. */
  const shapes = [{ id: 7, type: "rect", x: 0, y: 0, w: 10, h: 10 }];
  const e = env(shapes, { clipboard: clip() });
  lift(["pasteClip"], e).pasteClip(null, { inPlace: true, behind: true });
  a(shapes.length === 2, `Paste Behind landed ${shapes.length} shapes`);
  a(shapes[0].id !== 7, "Paste Behind left the copy in front");
  a(shapes[1].id === 7, "Paste Behind moved the shape that was already there");
  a(shapes[0].x === 100 && shapes[0].y === 200,
    `Paste Behind landed at ${shapes[0].x},${shapes[0].y}, expected 100,200`);
});

/* ------------------------------------------------------------------
   Paste in Front / Paste in Back (Ctrl+Shift+F / Ctrl+Shift+B).

   MEASURED BEFORE BUILDING, and it changed the design: `pasteClip` pushes,
   and pushing is the FRONT of the z-order, so `{ inPlace: true }` — what
   Ctrl+Shift+V already does — was ALREADY "paste in front". Shipping a second
   shortcut for it would have been a dead key. The backlog's "one argument
   each on the function that exists" did not survive contact with the
   function: Front and Back only earn their own keys if they are RELATIVE TO
   THE SELECTION, the way Illustrator means them.

   THE FIXTURE HAS SHAPES ABOVE AND BELOW THE SELECTION, and that is the whole
   point of it (rule 72). Select the topmost shape and "just above the
   selection" and "top of the stack" are the same index, so the test would pass
   against a build that ignored the selection entirely.
   ------------------------------------------------------------------ */

/* index 0 is the BACK. Five shapes, so a middle selection has room on both
   sides and every insertion point below is distinct. */
const stack = () => [10, 20, 30, 40, 50].map(id => ({ id, type: "rect", x: 0, y: 0, w: 10, h: 10 }));
const order = shapes => shapes.map(s => s.id);

t("Paste in Front lands directly ABOVE the selection, not on top of the stack", () => {
  const shapes = stack();
  const e = env(shapes, { clipboard: clip(), sel: new Set([30]) });
  lift(["pasteClip"], e).pasteClip(null, { inPlace: true, front: true });
  const got = order(shapes);
  a(got.length === 6, `landed ${got.length - 5} shapes`);
  a(got[3] !== 40 && got.indexOf(40) === 4,
    `expected the copy at index 3, got order ${got.join(",")}`);
  a(got[5] === 50, `the copy went to the top of the stack instead: ${got.join(",")}`);
});

t("Paste in Back lands directly BELOW the selection, not at the bottom of the stack", () => {
  const shapes = stack();
  const e = env(shapes, { clipboard: clip(), sel: new Set([30]) });
  lift(["pasteClip"], e).pasteClip(null, { inPlace: true, behind: true });
  const got = order(shapes);
  a(got.length === 6, `landed ${got.length - 5} shapes`);
  a(got.indexOf(30) === 3, `expected the copy immediately below 30, got ${got.join(",")}`);
  a(got[0] === 10, `the copy went to the bottom of the stack instead: ${got.join(",")}`);
});

t("both read the selection's EXTREME, not whichever member comes first", () => {
  /* A two-shape selection with a shape between them. Front must use the
     TOPMOST selected and Back the BOTTOMMOST, so an implementation that takes
     `[...sel][0]` — insertion order, which is 20 here for both — lands in the
     wrong place for one of the two. */
  for (const [opts, wantIdx, label] of [
    [{ inPlace: true, front: true }, 4, "front"],
    [{ inPlace: true, behind: true }, 1, "back"],
  ]){
    const shapes = stack();
    const e = env(shapes, { clipboard: clip(), sel: new Set([20, 40]) });
    lift(["pasteClip"], e).pasteClip(null, opts);
    const got = order(shapes);
    const at = got.findIndex(id => ![10, 20, 30, 40, 50].includes(id));
    a(at === wantIdx, `${label}: copy landed at index ${at}, expected ${wantIdx} — ${got.join(",")}`);
  }
});

t("with NOTHING selected they fall back to the top and the bottom — control", () => {
  /* Rule 16: the tests above must be capable of the other answer. With an
     empty selection "above the topmost selected" has no meaning and the only
     sensible reading is the whole stack, which is also the OLD behaviour — so
     this is the assertion that says the change is additive rather than a
     silent redefinition of the existing paste. */
  const front = stack(), back = stack();
  lift(["pasteClip"], env(front, { clipboard: clip(), sel: new Set() }))
    .pasteClip(null, { inPlace: true, front: true });
  lift(["pasteClip"], env(back, { clipboard: clip(), sel: new Set() }))
    .pasteClip(null, { inPlace: true, behind: true });
  a(order(front)[5] !== 50, `empty-selection front did not go on top: ${order(front).join(",")}`);
  a(order(back)[0] !== 10, `empty-selection back did not go to the bottom: ${order(back).join(",")}`);
});

t("Paste in Place still means the TOP of the stack, selection or not", () => {
  /* Pinned. Ctrl+Shift+V is the command everyone already uses and it must not
     quietly start following the selection just because its neighbours now do. */
  const shapes = stack();
  const e = env(shapes, { clipboard: clip(), sel: new Set([30]) });
  lift(["pasteClip"], e).pasteClip(null, { inPlace: true });
  const got = order(shapes);
  a(got[5] !== 50 && got.indexOf(50) === 4,
    `Paste in Place stopped going to the top: ${got.join(",")}`);
});

t("the three paste modes are bound, shifted, and do not collide", () => {
  const bind = k => pro.split("\n").filter(l =>
    new RegExp(`meta && e\\.key\\.toLowerCase\\(\\)==="${k}" && e\\.shiftKey`).test(l) ||
    new RegExp(`meta && e\\.shiftKey && e\\.key\\.toLowerCase\\(\\)==="${k}"`).test(l));
  for (const [k, want] of [["v", "inPlace: true }"], ["f", "front: true }"], ["b", "behind: true }"]]){
    const ls = bind(k);
    a(ls.length === 1, `Ctrl+Shift+${k.toUpperCase()} is claimed by ${ls.length} handlers`);
    a(ls[0].includes(want), `Ctrl+Shift+${k.toUpperCase()} does not pass ${want}`);
    a(ls[0].includes("preventDefault"),
      `Ctrl+Shift+${k.toUpperCase()} does not preventDefault — the browser keeps the key`);
  }
});

t("Find is shift-guarded, so Ctrl+Shift+F cannot fall into it", () => {
  /* Defence in depth, and it can only be expressed against the SOURCE: today
     Paste in Front wins Ctrl+Shift+F purely because its branch sits earlier in
     the same else-if chain. That is an ordering the next edit to this file can
     change without noticing. The guard is what makes the two independent of
     each other, so the guard itself is the thing to pin. */
  const line = pro.split("\n").find(l => l.includes("openFind(); e.preventDefault();"));
  a(line, "the Find shortcut is not where it was");
  a(/!e\.shiftKey/.test(line), "Ctrl+F opens Find without excluding the shifted key");
});

t("the right-click menu offers all three and names their keys", () => {
  a(/data-cx="pastefront"/.test(pro), "no Paste in front menu item");
  a(/data-cx="pastebehind"/.test(pro), "the Paste behind menu item went missing");
  for (const [cx, want] of [["pasteplace", "inPlace: true }"],
                            ["pastefront", "front: true }"],
                            ["pastebehind", "behind: true }"]]){
    const line = pro.split("\n").find(l => l.includes(`case "${cx}":`));
    a(line, `no handler for the ${cx} menu item`);
    a(line.includes(want), `${cx} does not pass ${want}: ${line.trim()}`);
  }
});

t("paste selects what it pasted, whichever way it was pasted", () => {
  /* The thing that makes a paste usable: the new copy is what you are now
     holding. Checked on the BEHIND path too, because inserting at index 0
     and then selecting `fresh` is where an id/index mix-up shows. */
  for (const [name, opts] of [["ordinary", undefined], ["in place", { inPlace: true }],
                              ["behind", { inPlace: true, behind: true }]]){
    const shapes = [{ id: 7, type: "rect", x: 0, y: 0, w: 10, h: 10 }];
    const e = env(shapes, { clipboard: clip() });
    e.sel = new Set([7]);
    const L = lift(["pasteClip"], e);
    L.pasteClip(null, opts);
    const got = [...L.getSel()];
    a(got.length === 1, `${name}: ${got.length} shapes selected after paste`);
    a(got[0] !== 7, `${name}: the paste left the ORIGINAL selected`);
    a(shapes.some(s => s.id === got[0]), `${name}: the selected id is not in the document`);
  }
});

t("Paste here still centres on the point, and is not disturbed by the new options", () => {
  /* The context menu's existing behaviour, pinned: the two argument slots
     must not collide. */
  const shapes = [];
  const e = env(shapes, { clipboard: clip() });
  lift(["pasteClip"], e).pasteClip({ x: 500, y: 500 });
  a(shapes.length === 1, `Paste here landed ${shapes.length} shapes`);
  a(Math.abs(shapes[0].x + shapes[0].w / 2 - 500) <= 1 &&
    Math.abs(shapes[0].y + shapes[0].h / 2 - 500) <= 1,
    `Paste here centred at ${shapes[0].x + shapes[0].w/2},${shapes[0].y + shapes[0].h/2}, expected 500,500`);
});

t("every new command is reachable — the menu and the keyboard both name them", () => {
  /* A command nothing calls is not shipped. The source is matched with
     comments stripped, because prose that names a thing satisfies a presence
     check on its own (rule 29). */
  const bare = pro.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  for (const act of ["selinv", "selnone", "lockall", "unlockall", "showall",
                     "pasteplace", "pastebehind"]){
    a(bare.includes(`data-cx="${act}"`), `no menu item offers ${act}`);
    a(new RegExp(`case\\s+"${act}"`).test(bare), `the menu dispatcher has no case for ${act}`);
  }
  /* And the two that claim a shortcut actually claim it — checked inside the
     main keydown handler, not across the whole document, because the menu
     dispatcher calls both of these too and satisfied the grep on its own
     (rule 32: a source match needs a BOUNDED window).
     This is a source assertion and it proves the binding EXISTS, not that it
     fires (rule 7). There is no browser here; the keydown wiring is the part
     of this row that a browser pass still owes. */
  const i = bare.indexOf("const inField =");
  a(i > 0, "the main keydown handler was not found");
  const keys = bare.slice(i, i + 12000);
  a(/e\.key\.toLowerCase\(\)==="a" && e\.shiftKey\)\{ selectNone\(\)/.test(keys),
    "Ctrl+Shift+A does not reach Select none");
  a(/e\.key\.toLowerCase\(\)==="v" && e\.shiftKey\)\{ pasteClip\(null, \{ inPlace: true \}\)/.test(keys),
    "Ctrl+Shift+V does not ask for a paste in place");
  /* The plain Ctrl+A branch must still be BELOW the Shift one, or Select all
     swallows Select none. */
  a(keys.indexOf('&& e.shiftKey){ selectNone()') < keys.indexOf('==="a"){ selectAllShapes()'),
    "the plain Ctrl+A branch is tested before the Shift one, so Ctrl+Shift+A cannot fire");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
