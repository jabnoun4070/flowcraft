/* Pro's online search, ported from Poster's multi-source engine (B3.5).
 *
 * Pro had a hardcoded call to api.iconify.design; Poster had FCIcons, a
 * provider registry with partial-failure reporting. The port makes Pro drive
 * the same engine, so this file tests the PAGE side — the parts that are new:
 * source selection, the keyed-provider gate, tile markup, stale-run handling,
 * and the downscale re-encode.
 *
 * The engine itself is covered by icons.test.mjs and is not re-tested here.
 *
 * Run against a different build with:  FC_PRO=../old/flowcraft-pro.html node …
 * — used to confirm every assertion below fails on the pre-port page.
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const at = async (n, fn) => { try { await fn(); console.log("PASS", n); p++; }
                              catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const PRO_PATH = process.env.FC_PRO || "../flowcraft-pro.html";
const pro = readFileSync(new URL(PRO_PATH, import.meta.url), "utf8");

/* ---- the real FCIcons registry, so the chips reflect what actually ships ---- */
const win = {};
new Function("window", readFileSync(new URL("../flowcraft-icons.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const FCIcons = win.FCIcons;

/* ---- lift the online-search block out of the page and run it -------------
   One contiguous region rather than function-by-function: these share module
   state (olState, olKeysOpen, the run counter) and lifting them apart would
   test copies that cannot see each other's writes. Sliced to NAMED landmarks
   at both ends — slicing to the next closing brace lands mid-function, which
   has already reported working code as missing once in this project. */
function region(from, to){
  const i = pro.indexOf(from), j = pro.indexOf(to, i);
  if (i < 0) throw new Error(`landmark not found: ${from}`);
  if (j < 0) throw new Error(`end landmark not found: ${to}`);
  return pro.slice(i, j);
}

function makeSandbox(store){
  const escXml = (pro.match(/const escXml = t => String\(t\)[\s\S]*?;\n/) || [])[0];
  a(escXml, "escXml not found in the page");
  const body = region("let olState = ", "function sanitizeSvgText");
  const localStorage = {
    _d: store || {},
    getItem(k){ return k in this._d ? this._d[k] : null; },
    setItem(k, v){ this._d[k] = String(v); },
  };
  const calls = { build: 0, search: [] };
  const $ = () => ({ value: "" });
  const buildLibrary = () => { calls.build++; };
  const stubIcons = {
    PROVIDERS: FCIcons.PROVIDERS, ORDER: FCIcons.ORDER, list: FCIcons.list,
    searchAll: (q, opts) => { calls.search.push({ q, opts }); return Promise.resolve({ results: [], status: [] }); },
  };
  const api = new Function("FCIcons", "localStorage", "$", "buildLibrary",
    escXml + "\n" + body + "\nreturn { iconPrefs, saveIconPrefs, onlineSectionHTML, olTileHTML, olCredit,"
    + " olStatusNote, runOnlineSearch, escXml,"
    + " setState: v => { olState = v; }, getState: () => olState,"
    + " setKeysOpen: v => { olKeysOpen = v; } };")
    (stubIcons, localStorage, $, buildLibrary);
  return { api, calls, localStorage, stubIcons };
}

/* ---------------- source chips ---------------- */

t("every shipped provider gets a chip", () => {
  const { api } = makeSandbox();
  const html = api.onlineSectionHTML("cat");
  for (const pv of FCIcons.list())
    a(html.includes(`data-olsrc="${pv.id}"`), `${pv.id} has no chip — it would be unreachable`);
});

t("the three keyless providers are on by default", () => {
  const { api } = makeSandbox();
  const html = api.onlineSectionHTML("cat");
  for (const id of ["iconify", "openverse", "wikimedia"]){
    const chip = html.match(new RegExp(`<button class="([^"]*)" data-olsrc="${id}"`));
    a(chip, `no chip markup for ${id}`);
    a(/\bon\b/.test(chip[1]), `${id} is not on by default — a fresh install would search nothing but Iconify`);
  }
});

t("a keyed provider with no key renders locked and NOT on", () => {
  // pixabay is SELECTED here on purpose. With the default source set it isn't,
  // so `on` is false whether or not the code consults the key — the fixture
  // would pass against a build that ignores the lock entirely.
  const { api } = makeSandbox({ "flowcraft-icon-sources":
    JSON.stringify({ sources: ["iconify", "pixabay"], keys: {} }) });
  const html = api.onlineSectionHTML("cat");
  const chip = html.match(/<button class="([^"]*)" data-olsrc="pixabay"/);
  a(chip, "no pixabay chip");
  a(/locked/.test(chip[1]), "pixabay isn't marked locked without a key");
  a(!/\bon\b/.test(chip[1]), "pixabay reads as ON while it cannot possibly return anything");
});

t("supplying a key unlocks the chip", () => {
  const { api } = makeSandbox({ "flowcraft-icon-sources":
    JSON.stringify({ sources: ["iconify", "pixabay"], keys: { pixabay: "abc" } }) });
  const chip = api.onlineSectionHTML("cat").match(/<button class="([^"]*)" data-olsrc="pixabay"/);
  a(!/locked/.test(chip[1]), "still locked with a key present");
  a(/\bon\b/.test(chip[1]), "keyed and selected, but not shown as on");
});

t("key fields appear only when the Keys panel is open, and are not plain text", () => {
  const { api } = makeSandbox();
  a(!/data-olkey=/.test(api.onlineSectionHTML("cat")), "key inputs render while the panel is closed");
  api.setKeysOpen(true);
  const html = api.onlineSectionHTML("cat");
  for (const pv of FCIcons.list().filter(x => x.needsKey))
    a(html.includes(`data-olkey="${pv.id}"`), `${pv.id} has no key field, so its chip can never unlock`);
  a(!/data-olkey="iconify"/.test(html), "a keyless provider was given a key field");
  a(/<input type="password"/.test(html), "keys render as readable plain text");
});

t("prefs live under the key Poster already uses", () => {
  const { api, localStorage } = makeSandbox();
  api.saveIconPrefs({ sources: ["iconify"], keys: {} });
  a(localStorage.getItem("flowcraft-icon-sources"),
    "Pro writes its sources somewhere else — configuring them twice per browser");
});

t("corrupt stored prefs fall back rather than throwing", () => {
  const { api } = makeSandbox({ "flowcraft-icon-sources": "{not json" });
  const pr = api.iconPrefs();
  a(pr.sources.length >= 3 && pr.keys && typeof pr.keys === "object", "no usable fallback");
});

/* ---------------- result tiles ---------------- */

const svgResult = { src:"iconify", id:"mdi:home", kind:"svg", full:"mdi:home",
  thumb:"https://api.iconify.design/mdi/home.svg", title:"home", author:"mdi", license:"Apache 2.0" };
const rasterResult = { src:"openverse", id:"ov1", kind:"raster", full:"https://x/full.jpg",
  thumb:"https://x/t.jpg", title:"Red car", author:"Jo", license:"CC BY-SA 4.0" };

t("a vector result stays a vector and a raster result does not", () => {
  const { api } = makeSandbox();
  const s = api.olTileHTML(svgResult), r = api.olTileHTML(rasterResult);
  a(/data-online="mdi:home"/.test(s), "vector tile lost its icon id");
  a(!/data-onlineimg/.test(s), "a vector result was marked as a raster image");
  a(/data-onlineimg="https:\/\/x\/full\.jpg"/.test(r), "raster tile has no image URL");
  a(!/data-online="/.test(r), "a raster result would be fetched down the icon path");
});

t("the licence and the author ride along with a raster tile", () => {
  const { api } = makeSandbox();
  const r = api.olTileHTML(rasterResult);
  // openly licensed is not unencumbered: attribution has to survive the click
  a(/data-olcredit="[^"]*Jo[^"]*"/.test(r), "author dropped");
  a(/data-olcredit="[^"]*CC BY-SA 4\.0[^"]*"/.test(r), "licence dropped");
  a(/title="[^"]*CC BY-SA 4\.0/.test(r), "licence isn't visible before you click");
});

t("a title carrying a quote cannot break out of the attribute", () => {
  const { api } = makeSandbox();
  // Titles come back from a third party's API. This one closes the attribute
  // and opens an event handler.
  // The assertion is a ROUND TRIP, not a grep: `onerror=` still appears as
  // literal text inside the escaped value, and grepping for it would fail on
  // correct output. What matters is where the attribute ENDS — if escaping
  // failed, [^"]* stops at the injected quote and the value comes back short.
  const title = `x" onerror="alert(1)`;
  const url = `https://x/a.jpg?q="onload="alert(1)`;
  const html = api.olTileHTML(Object.assign({}, rasterResult, { title, full: url }));
  const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'")
                      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  const got = html.match(/data-oltitle="([^"]*)"/);
  a(got, "no title attribute at all");
  a(unesc(got[1]) === title, `attribute terminated early: ${JSON.stringify(got[1])}`);
  const gotUrl = html.match(/data-onlineimg="([^"]*)"/);
  a(gotUrl && unesc(gotUrl[1]) === url, `URL attribute terminated early: ${gotUrl && gotUrl[1]}`);
  // and the element's attribute list is exactly what we meant to emit —
  // tokenised the way a parser reads it, since a regex over the whole tag
  // cannot tell an escaped `onerror=` inside a value from a real one
  const tag = html.match(/^<div([^]*?)>/)[1];
  const names = [];
  let rest = tag, m;
  while ((m = /^\s+([\w:-]+)="([^"]*)"/.exec(rest))){ names.push(m[1]); rest = rest.slice(m[0].length); }
  a(rest.trim() === "", `unparsed junk left in the tag: ${JSON.stringify(rest)}`);
  a(names.join(",") === "class,title,data-onlineimg,data-oltitle,data-olcredit",
    `unexpected attributes: ${names.join(",")}`);
});

t("escXml escapes quotes, not just angle brackets", () => {
  const { api } = makeSandbox();
  a(api.escXml(`a"b`).includes("&quot;"), 'a double quote passes through escXml unescaped');
  a(api.escXml("<b>").includes("&lt;"), "angle brackets regressed");
});

/* ---------------- partial failure reporting ---------------- */

t("a failed source is named, with its reason", () => {
  const { api } = makeSandbox();
  const note = api.olStatusNote([svgResult], [
    { id:"iconify", ok:true, count:1 },
    { id:"openverse", ok:false, reason:"unreachable", count:0 }]);
  a(/Openverse/.test(note), "the source that failed isn't named");
  a(/unreachable/.test(note), "the reason isn't given");
});

t("an empty-but-healthy source is distinguished from a broken one", () => {
  const { api } = makeSandbox();
  const note = api.olStatusNote([svgResult], [
    { id:"iconify", ok:true, count:1 },
    { id:"wikimedia", ok:true, count:0 }]);
  a(/Wikimedia/.test(note), "silent about the source that returned nothing");
  a(!/unreachable|HTTP/.test(note), "an empty result was reported as a failure");
});

t("no results at all says so", () => {
  const { api } = makeSandbox();
  a(/Nothing found/i.test(api.olStatusNote([], [{ id:"iconify", ok:true, count:0 }])),
    "an empty panel with no explanation");
});

/* ---------------- running a search ---------------- */

await at("a selected source with no key is never queried", async () => {
  const { api, calls } = makeSandbox({ "flowcraft-icon-sources":
    JSON.stringify({ sources: ["iconify", "pixabay"], keys: {} }) });
  await api.runOnlineSearch("cat");
  a(calls.search.length === 1, "search didn't run");
  const sent = calls.search[0].opts.sources;
  a(sent.includes("iconify"), "the usable source was dropped too");
  a(!sent.includes("pixabay"),
    "a keyless keyed source was sent anyway — it comes back as a failure the user never caused");
});

await at("no usable sources explains itself instead of searching", async () => {
  const { api, calls } = makeSandbox({ "flowcraft-icon-sources":
    JSON.stringify({ sources: ["pixabay"], keys: {} }) });
  await api.runOnlineSearch("cat");
  a(calls.search.length === 0, "queried the network with nothing to query");
  a(/No sources/i.test(api.getState().note), "no explanation shown");
  a(api.getState().status === "done", "left spinning on a search that never started");
});

await at("a one-character query does not reach the network", async () => {
  const { api, calls } = makeSandbox();
  await api.runOnlineSearch("c");
  a(calls.search.length === 0, "searched on a single character");
});

await at("a stale search cannot overwrite a newer one", async () => {
  const { api, calls, stubIcons } = makeSandbox();
  let releaseFirst;
  const first = new Promise(r => { releaseFirst = () => r({ results: [svgResult], status: [] }); });
  let n = 0;
  stubIcons.searchAll = () => (++n === 1 ? first : Promise.resolve({ results: [rasterResult], status: [] }));
  const slow = api.runOnlineSearch("cat");       // in flight
  await api.runOnlineSearch("dog");              // overtakes it
  releaseFirst();
  await slow;
  a(api.getState().q === "dog", `stale query won: ${api.getState().q}`);
  a(api.getState().results[0] && api.getState().results[0].src === "openverse",
    "the slow first search overwrote the newer results");
});

/* ---------------- downscaling a large original ---------------- */

await at("an oversized original is scaled to the cap, keeping its aspect ratio", async () => {
  const src = region("async function shrinkRaster", '$("#searchInput").addEventListener("keydown"');
  const shrink = new Function("document", "Image", src + "\nreturn shrinkRaster;")(
    { createElement: () => ({ width:0, height:0, getContext: () => ({ drawImage(){} }),
                              toDataURL: m => "data:" + m }) },
    class { set src(_v){ setTimeout(() => this.onload && this.onload(), 0); } });
  const out = await shrink("data:image/png;base64,x", { w:3200, h:1600 }, 1600, "image/png");
  a(out, "shrink returned nothing");
  a(out.w === 1600 && out.h === 800, `wrong size: ${out.w}x${out.h}`);
});

await at("a PNG is not re-encoded as JPEG — that would fill its alpha with black", async () => {
  const src = region("async function shrinkRaster", '$("#searchInput").addEventListener("keydown"');
  const mk = () => new Function("document", "Image", src + "\nreturn shrinkRaster;")(
    { createElement: () => ({ width:0, height:0, getContext: () => ({ drawImage(){} }),
                              toDataURL: m => "data:" + m }) },
    class { set src(_v){ setTimeout(() => this.onload && this.onload(), 0); } });
  return Promise.all([
    mk()("d", { w:3200, h:1600 }, 1600, "image/png").then(o => a(o.href === "data:image/png", `png became ${o.href}`)),
    mk()("d", { w:3200, h:1600 }, 1600, "image/webp").then(o => a(o.href === "data:image/png", `webp became ${o.href}`)),
    mk()("d", { w:3200, h:1600 }, 1600, "").then(o => a(o.href === "data:image/png", `unknown type became ${o.href}`)),
    mk()("d", { w:3200, h:1600 }, 1600, "image/jpeg").then(o => a(o.href === "data:image/jpeg", `jpeg became ${o.href}`)),
  ]);
});

/* ---------------- page wiring ---------------- */

t("the engine is inlined, so the search works from file://", () => {
  a(/===== FCIcons — inlined VERBATIM from flowcraft-icons\.js/.test(pro),
    "FCIcons isn't inlined into Pro — every search throws on a file:// build");
  a(/const FCIcons = window\.FCIcons;/.test(pro), "the inlined engine is never bound");
  const sync = readFileSync(new URL("../tools/sync-inline.mjs", import.meta.url), "utf8");
  const proBlock = sync.slice(sync.indexOf('"flowcraft-pro.html"'), sync.indexOf("];", sync.indexOf('"flowcraft-pro.html"')));
  a(/FCIcons/.test(proBlock), "sync-inline doesn't know about Pro's copy — it would silently go stale");
});

t("clicking a raster result inserts an image, not an icon", () => {
  a(/it\.dataset\.onlineimg.*insertOnlineImage/.test(pro), "raster results have no click path");
});

t("a raster result can't be dragged out as a default rectangle", () => {
  // defFromLibEl's fallback is CATALOG[0].items[0]; an online tile has no local
  // definition to hand the drop handler, so the drag has to be refused
  const drag = region('$("#library").addEventListener("dragstart"', "});");
  a(/dataset\.onlineimg/.test(drag) && /preventDefault/.test(drag),
    "dragging a photo out of the panel would drop whatever CATALOG[0] is");
});

t("remote images are inlined, not hot-linked", () => {
  const fn = region("async function insertOnlineImage", "\nconst OL_MAX_PX");
  a(/await fetch\(url, \{ mode:"cors" \}\)/.test(fn), "the image isn't fetched");
  a(/blobToDataURL\(blob\)/.test(fn), "the image isn't inlined — a remote <img> taints the export canvas");
  a(/image\/svg/.test(fn), "an SVG result would be rasterised, losing the vector");
});

t("both deployment configs allow every provider", () => {
  const headers = readFileSync(new URL("../_headers", import.meta.url), "utf8");
  const toml = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
  const one = headers.match(/Content-Security-Policy: (.*)/)[1].trim();
  const two = toml.match(/Content-Security-Policy = "(.*)"/)[1].trim();
  a(one === two, "_headers and netlify.toml ship different policies — the search works on one host and not the other");
  for (const host of ["api.openverse.org", "wikimedia.org", "pixabay.com", "api.pexels.com", "api.unsplash.com"])
    a(one.includes(host), `${host} missing from _headers`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
