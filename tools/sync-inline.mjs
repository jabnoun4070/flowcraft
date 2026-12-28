#!/usr/bin/env node
/* Splice the standalone engine modules into flowcraft-poster.html verbatim.
 *
 * Poster must run from file:// with no <script src>, so the engines are inlined.
 * They used to be inlined FLATTENED (IIFE wrapper stripped), which put every
 * helper in the page's global scope — and `triangles`, `applyAffine` and
 * `affineFromTriangles` then collided with same-named helpers elsewhere in the
 * page. The later declaration won, so FCWarp.triangles was silently the puppet's
 * one-argument version and warpRender() threw "tris is not iterable" on every
 * call: the Mesh warp tool was completely dead.
 *
 * Inlining verbatim keeps each engine's IIFE scope, so that can't happen again.
 * Run:  node tools/sync-inline.mjs [--check]
 */
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = new URL("../flowcraft/web/", import.meta.url);
// which engines are inlined into which page
const TARGETS = [
  ["flowcraft-poster.html", [["FCRich", "flowcraft-rich.js"], ["FCGradient", "flowcraft-gradient.js"], ["FCWarp", "flowcraft-warp.js"], ["FCPuppet", "flowcraft-puppet.js"],
                             ["FCFx", "flowcraft-fx.js"], ["FCIcons", "flowcraft-icons.js"]]],
  ["flowcraft-pro.html",    [["FCRich", "flowcraft-rich.js"], ["FCGradient", "flowcraft-gradient.js"], ["FCRoute", "flowcraft-route.js"], ["FCChart", "flowcraft-chart.js"], ["FCColour", "flowcraft-colour.js"], ["FCDoctor", "flowcraft-doctor.js"], ["FCBool", "flowcraft-boolean.js"], ["FCBlend", "flowcraft-blend.js"],
                             ["FCVectorize", "flowcraft-vectorize.js"],
                             ["FCLetter", "flowcraft-letterpress.js"],
                             ["FCIcons", "flowcraft-icons.js"],
                             ["FCGrabCut", "flowcraft-grabcut.js"]]],
];
const check = process.argv.includes("--check");

export function blockFor(name, file, body) {
  return `/* ===== ${name} — inlined VERBATIM from ${file}. Do not edit here; run\n`
       + `   node tools/sync-inline.mjs after changing the module. The IIFE scope is\n`
       + `   deliberate: flattening it collides with same-named helpers on the page. ===== */\n`
       + body.replace(/\s+$/, "")
       + `\nconst ${name} = window.${name};\n/* ===== end ${name} ===== */`;
}

export function markers(name) {
  const legacyName = { FCWarp: "Warp", FCPuppet: "Puppet" }[name];
  return [new RegExp(`/\\* ===== ${name} — inlined VERBATIM[\\s\\S]*?/\\* ===== end ${name} ===== \\*/`),
          legacyName ? new RegExp(`/\\* ===== FlowCraft ${legacyName} \\(inlined; see [\\w.-]+\\) ===== \\*/[\\s\\S]*?\\nconst ${name} = \\{[^\\n]*\\};`) : /$^/];
}

let changed = false;
for (const [page, MODULES] of TARGETS) {
const TARGET = new URL(page, ROOT);
let html = readFileSync(TARGET, "utf8");
for (const [name, file] of MODULES) {
  const body = readFileSync(new URL(file, ROOT), "utf8");
  const block = blockFor(name, file, body);
  const [fresh, legacy] = markers(name);
  const re = fresh.test(html) ? fresh : legacy;
  if (!re.test(html)) { console.error(`!! no ${name} block found in ${page}`); process.exit(2); }
  const next = html.replace(re, () => block);
  if (next !== html) { changed = true; html = next; }
}
if (!check) writeFileSync(TARGET, html);
}
if (check) {
  console.log(changed ? "OUT OF SYNC — run: node tools/sync-inline.mjs" : "in sync");
  process.exit(changed ? 1 : 0);
}
console.log(changed ? "pages updated" : "already in sync");
