/* Radial repeat — Alt+drag the rotation handle, or the panel.

   Asked for as: draw a line, spin it, get spokes. The geometry is arithmetic,
   so it's checked as arithmetic: where each copy's centre lands, and how far
   it has turned. The classic bug in every array tool is the off-by-one between
   a full circle (divide by the count) and a partial fan (divide by count-1),
   and it's invisible unless you measure the last copy. */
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
  while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
  return pro.slice(i, j + 1);
};
const place = new Function(grab("radialPlacements") + "\nreturn radialPlacements;")();
const near = (v, want, tol, m) => a(Math.abs(v - want) < (tol ?? 1e-6), `${m}: got ${v}, expected ${want}`);

t("a line spun about its own middle gives evenly spaced spokes", () => {
  // The reported case: 4 copies at 45° through a shared centre — which reads
  // as eight rays, because a line is symmetric.
  const c = { x:100, y:100 };
  const out = place(c, c, { count:8, sweep:360 });
  a(out.length === 7, `8 copies means 7 NEW ones, got ${out.length}`);
  out.forEach((pl, i) => {
    near(pl.deg, 45*(i+1), 1e-9, `copy ${i+1} is at the wrong angle`);
    near(pl.x, 100, 1e-9, `copy ${i+1} drifted off the pivot in x`);
    near(pl.y, 100, 1e-9, `copy ${i+1} drifted off the pivot in y`);
  });
  // A line is symmetric, so a 45° step reads as eight rays even though half
  // the copies lie along the other half. That IS what the picture shows; the
  // Sweep control is there for anyone who wants only the distinct halves.
  const quarters = place(c, c, { count:4, sweep:360 });
  near(quarters[0].deg, 90, 1e-9, "a count of 4 should step by 90°");
});

t("a full circle divides by the count, so the last copy doesn't land on the first", () => {
  const c = { x:0, y:0 };
  const out = place(c, c, { count:12, sweep:360 });
  a(out.length === 11, `expected 11 new copies, got ${out.length}`);
  near(out[out.length-1].deg, 330, 1e-9, "the last copy sits on top of the original");
  for (let i = 1; i < out.length; i++) near(out[i].deg - out[i-1].deg, 30, 1e-9, "uneven spacing");
});

t("a partial sweep divides by count-1, so the fan actually reaches its angle", () => {
  // 5 copies over 90° must be 0,22.5,45,67.5,90 — not 0..72, which is what
  // reusing the full-circle step gives you.
  const c = { x:0, y:0 };
  const out = place(c, c, { count:5, sweep:90 });
  near(out[out.length-1].deg, 90, 1e-9, "the fan stops short of the sweep");
  near(out[0].deg, 22.5, 1e-9, "the first step is wrong");
});

t("an offset pivot swings the copies out into petals", () => {
  // pivot 100 below the shape's centre: every copy sits on the circle of
  // radius 100 about that pivot, and a quarter turn puts one at 3 o'clock.
  const c = { x:0, y:0 }, pivot = { x:0, y:100 };
  const out = place(c, pivot, { count:4, sweep:360 });
  for (const pl of out) near(Math.hypot(pl.x - pivot.x, pl.y - pivot.y), 100, 1e-9, "a copy left the circle");
  near(out[0].deg, 90, 1e-9, "wrong first angle");
  // y grows downward here, so a positive angle turns clockwise on screen: a
  // shape directly above the pivot swings to its RIGHT.
  near(out[0].x, 100, 1e-9, "a quarter turn didn't put the copy beside the pivot");
  near(out[0].y, 100, 1e-9, "a quarter turn moved it off the pivot's row");
  near(out[1].x, 0, 1e-9, "the half turn is wrong in x");
  near(out[1].y, 200, 1e-9, "the half turn should put the copy opposite the original");
});

t("taper and fade run to their end value on the last copy", () => {
  const c = { x:0, y:0 };
  const out = place(c, c, { count:5, sweep:360, scale:0.2, fade:0.5 });
  near(out[out.length-1].scale, 0.2, 1e-9, "the taper doesn't reach its end value");
  near(out[out.length-1].fade, 0.5, 1e-9, "the fade doesn't reach its end value");
  for (let i = 1; i < out.length; i++){
    a(out[i].scale < out[i-1].scale, "the taper isn't monotonic");
    a(out[i].fade  < out[i-1].fade,  "the fade isn't monotonic");
  }
  const flat = place(c, c, { count:5, sweep:360 });
  for (const pl of flat){ near(pl.scale, 1, 1e-9, "an untapered copy changed size"); near(pl.fade, 1, 1e-9, "an unfaded copy changed opacity"); }
});

t("the count is clamped rather than trusted", () => {
  const c = { x:0, y:0 };
  a(place(c, c, { count:1 }).length === 1, "a count of 1 should still make the minimum of 2");
  a(place(c, c, { count:5000 }).length === 71, "a huge count wasn't clamped to 72");
  a(place(c, c, { count:8.6, sweep:360 }).length === 8, "a fractional count wasn't rounded");
});

t("the copies are grouped, scaled about their own centres, and cost one undo", () => {
  const body = grab("radialRepeat");
  a(/cp\.x = pl\.x - cp\.w\/2; cp\.y = pl\.y - cp\.h\/2;/.test(body),
    "a scaled copy isn't centred on its placement, so a taper would drift off the circle");
  a(/if \(o\.spin !== false\) cp\.rot =/.test(body), "the copies don't turn to follow the circle");
  a(/cp\.grp = gid/.test(body) && /s\.grp = gid/.test(body), "the result isn't one group");
  a(/if \(o\.history !== false\) pushHistory\(\);/.test(body), "the gesture would cost two undo steps");
});

t("Alt+drag on the rotation handle is what triggers it", () => {
  a(/radial:e\.altKey/.test(pro), "the rotate drag doesn't notice Alt");
  a(/d\.net = deg - d\.start;/.test(pro), "the dragged angle isn't kept as the spacing");
  const up = pro.match(/if \(d\.kind === "rotate" && d\.radial\)\{[\s\S]*?\n  \}/);
  a(up, "nothing commits the repeat when the drag ends");
  a(/d\.s\.rot = d\.start;/.test(up[0]), "the source shape keeps the rotation AND gets copies");
  a(/Math\.round\(360\/step\)/.test(up[0]), "the spacing doesn't become a count");
  a(/step < 5/.test(up[0]), "a twitch of the handle would make 72 copies");
  a(/history:false/.test(up[0]), "the gesture pushes history twice");
});

t("the panel is reachable for a single shape", () => {
  const two = pro.indexOf('if (combinable.length>=2){');
  const panel = pro.indexOf('<h4>Radial repeat</h4>');
  a(panel > 0, "there's no panel");
  a(panel < two, "the panel is inside the two-shape-only section, like the outline button was");
  a(/data-rad-go/.test(pro) && /radialRepeat\(shapes\)/.test(pro), "the button isn't wired");
});

t("the panel template renders, with a control for every setting", () => {
  // Run the template rather than grepping the source for it: a stray backtick
  // or a renamed field shows up here and nowhere else, since page-load only
  // executes the top level and never calls renderFormat.
  const block = pro.match(/\{\n    const ro = radialOpts;[\s\S]*?\n  \}/);
  a(block, "couldn't find the panel block");
  const render = new Function("radialOpts", `let html = ""; ${block[0]}\n return html;`);
  const html = render({ count:8, sweep:360, px:0, py:-40, spin:true, scale:0.5, fade:0.8 });
  for (const k of ["count","sweep","px","py","scale","fade","spin"])
    a(html.includes(`data-rad="${k}"`), `no control for ${k}`);
  a(html.includes('data-rad-go'), "no button to run it");
  a(html.includes('data-rad-reset'), "no reset button");
  a(html.includes('value="8"') && html.includes('value="-40"'), "the current settings aren't shown");
  a(html.includes("checked"), "the spin checkbox doesn't reflect the setting");
  a(!/undefined|\[object/.test(html), "an interpolation came out empty");
  a(/Alt\+drag/.test(html) && /Make/.test(html), "the panel doesn't say how to use it");
  a(html.includes("Make 8 copies"), "the button doesn't say what it will do");
  const off = render({ count:2, sweep:90, px:0, py:0, spin:false, scale:1, fade:1 });
  a(!off.includes("checked"), "the spin checkbox is always checked");
  a(off.includes("Make 2 copies"), "the button count doesn't follow the slider");
});

t("reset goes back to the documented defaults", () => {
  const defs = pro.match(/const RADIAL_DEFAULTS = Object\.freeze\((\{[^}]*\})\);/);
  a(defs, "there are no named defaults to reset to");
  const D = new Function(`return ${defs[1]};`)();
  a(D.count === 8 && D.sweep === 360 && D.px === 0 && D.py === 0, `defaults are ${JSON.stringify(D)}`);
  a(D.spin === true && D.scale === 1 && D.fade === 1, "the defaults taper or fade");
  a(/let radialOpts = \{ \.\.\.RADIAL_DEFAULTS \};/.test(pro), "the live settings don't start from the defaults");
  a(/radialOpts = \{ \.\.\.RADIAL_DEFAULTS \};\s*\n\s*renderFormat\(\);/.test(pro),
    "the reset button doesn't restore them and repaint");
  // A frozen default object shared by reference would be mutated by the first
  // slider drag, and "reset" would restore whatever you last set.
  a(/Object\.freeze/.test(defs[0]), "the defaults aren't frozen");
  const live = { ...D }; live.count = 40;
  a(D.count === 8, "editing the live settings reached through to the defaults");
});

t("the drag previews the copies instead of just rotating", () => {
  a(/if \(dragCtx && dragCtx\.kind === "rotate" && dragCtx\.radial\) m \+= radialPreviewMarkup\(dragCtx, hz\);/.test(pro),
    "nothing draws the preview");
  const prev = grab("radialPreviewMarkup");
  a(/m \+= shapeMarkup\(g\);/.test(prev), "the ghosts aren't the real shape, so the preview can lie");
  a(/shadow:false/.test(prev), "72 ghosts would each stack the shared shadow filter");
  a(/pointer-events="none"/.test(prev), "the ghosts would swallow the pointer mid-drag");
  a(/copies · every/.test(prev), "the preview doesn't say how many copies");
  a(/keep turning/.test(prev), "below the threshold it shows nothing and explains nothing");
  a(/d\.s\.rot = d\.radial \? d\.start :/.test(pro),
    "the source turns during a radial drag, showing an angle the release undoes");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
