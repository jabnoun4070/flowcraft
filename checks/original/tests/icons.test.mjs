/* Multi-source asset search.
 *
 * There is no network in CI, so every provider is exercised against a recorded
 * response shape through an injected fetch. That covers the parts that actually
 * break in practice — query building, response parsing, partial failure — and
 * leaves only "does the endpoint still return this shape" to real use. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const at = async (n, fn) => { try { await fn(); console.log("PASS", n); p++; }
                              catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const win = {};
new Function("window", readFileSync(new URL("../flowcraft-icons.js", import.meta.url), "utf8")
  .replace('typeof window !== "undefined" ? window : globalThis', "window"))(win);
const I = win.FCIcons;

/* recorded response shapes */
const FIXTURES = {
  iconify: { icons: ["mdi:home", "ph:house-bold", "lucide:home"] },
  openverse: { results: [
    { id: "ov1", title: "Red car", url: "https://x/full.jpg", thumbnail: "https://x/t.jpg",
      creator: "Jo", license: "by-sa", license_version: "4.0", foreign_landing_url: "https://x/p" }] },
  wikimedia: { query: { pages: { "42": {
    pageid: 42, title: "File:Map of Tunisia.svg",
    imageinfo: [{ url: "https://up/full.svg", thumburl: "https://up/thumb.png",
      descriptionurl: "https://commons/File:Map",
      extmetadata: { Artist: { value: "<a href='#'>Someone</a>" }, LicenseShortName: { value: "CC BY-SA 3.0" } } }] } } } },
  pixabay: { hits: [{ id: 7, tags: "cat, pet", user: "Ann", previewURL: "https://p/s.jpg",
    webformatURL: "https://p/m.jpg", largeImageURL: "https://p/l.jpg", pageURL: "https://p/page" }] },
  pexels: { photos: [{ id: 9, alt: "Beach", photographer: "Sam", url: "https://px/9",
    src: { tiny: "https://px/t.jpg", medium: "https://px/m.jpg", large: "https://px/l.jpg" } }] },
  unsplash: { results: [{ id: "u1", alt_description: "Forest", user: { name: "Lee" },
    urls: { thumb: "https://un/t", small: "https://un/s", regular: "https://un/r" }, links: { html: "https://un/p" } }] },
  icons8: { icons: [{ id: "i1", commonName: "home", url: "https://i8/home.png", svg: "https://i8/home.svg" }] },
};
const fakeFetch = (spy = []) => (url, init) => {
  spy.push({ url, init });
  const id = I.ORDER.find(k => {
    const host = { iconify: "api.iconify.design", openverse: "api.openverse.org",
                   wikimedia: "commons.wikimedia.org", pixabay: "pixabay.com/api",
                   pexels: "api.pexels.com", unsplash: "api.unsplash.com", icons8: "api.icons8.com" }[k];
    return url.includes(host);
  });
  return Promise.resolve({ ok: true, status: 200, json: async () => FIXTURES[id] });
};

/* ---------- registry ---------- */

t("three providers work with no API key at all", () => {
  const free = I.list().filter(x => !x.needsKey).map(x => x.id);
  a(free.includes("iconify") && free.includes("openverse") && free.includes("wikimedia"),
    `unexpected keyless set: ${free.join(",")}`);
});

t("every provider declares what it is and where it comes from", () => {
  for (const prov of I.list()) {
    a(prov.label && prov.home && prov.note, `${prov.id} is missing its description`);
    a(typeof prov.request === "function" && typeof prov.parse === "function", `${prov.id} isn't a full provider`);
  }
});

/* ---------- parsing ---------- */

t("Iconify results stay VECTOR so they're still recolourable", () => {
  const r = I.PROVIDERS.iconify.parse(FIXTURES.iconify);
  a(r.length === 3, `expected 3, got ${r.length}`);
  a(r.every(x => x.kind === "svg"), "icons came back as raster");
  a(r[0].full === "mdi:home" && r[0].author === "mdi", "prefix:name not split");
  a(r[0].thumb.includes("api.iconify.design/mdi/home.svg"), "thumbnail URL is wrong");
});

t("a malformed Iconify id is dropped, not turned into a broken tile", () => {
  a(I.PROVIDERS.iconify.parse({ icons: ["nocolon", "mdi:ok"] }).length === 1, "bad id wasn't dropped");
});

t("Openverse carries its licence and attribution through", () => {
  const [r] = I.PROVIDERS.openverse.parse(FIXTURES.openverse);
  a(r.kind === "raster" && r.thumb === "https://x/t.jpg", "thumb wrong");
  a(r.license === "BY-SA 4.0", `licence not normalised: ${r.license}`);
  a(r.author === "Jo" && r.link === "https://x/p", "attribution lost");
});

t("Wikimedia's HTML-wrapped metadata is stripped to plain text", () => {
  const [r] = I.PROVIDERS.wikimedia.parse(FIXTURES.wikimedia);
  a(r.author === "Someone", `markup not stripped: ${JSON.stringify(r.author)}`);
  a(r.title === "Map of Tunisia.svg", `File: prefix not removed: ${r.title}`);
  a(r.license === "CC BY-SA 3.0", "licence lost");
});

t("every keyed provider parses its own response shape", () => {
  for (const id of ["pixabay", "pexels", "unsplash", "icons8"]) {
    const r = I.PROVIDERS[id].parse(FIXTURES[id]);
    a(r.length === 1, `${id} parsed ${r.length} results`);
    a(r[0].thumb && r[0].full, `${id} produced no usable image`);
    a(r[0].license, `${id} dropped its licence`);
  }
});

t("no parser throws on an empty or unexpected payload", () => {
  for (const prov of I.list())
    for (const junk of [null, {}, { icons: null }, { results: "nope" }, { query: {} }, []])
      a(Array.isArray(prov.parse(junk)), `${prov.id} didn't return an array for ${JSON.stringify(junk)}`);
});

/* ---------- query building ---------- */

t("queries are URL-encoded and carry the key the right way", () => {
  a(I.PROVIDERS.iconify.request("home & garden", 24).url.includes("home%20%26%20garden"), "query not encoded");
  a(I.PROVIDERS.pixabay.request("cat", 10, "K E Y").url.includes("key=K%20E%20Y"), "pixabay key not encoded");
  const px = I.PROVIDERS.pexels.request("cat", 10, "SECRET");
  a(px.headers && px.headers.Authorization === "SECRET", "pexels key must go in a header, not the URL");
  a(!px.url.includes("SECRET"), "pexels key leaked into the URL");
  a(I.PROVIDERS.wikimedia.request("tunisia", 10).url.includes("origin=*"), "wikimedia needs origin=* for CORS");
});

/* ---------- merging and failure ---------- */

await at("results are interleaved so every source shows on the first screen", async () => {
  const { results } = await I.searchAll("home", { sources: ["iconify", "openverse", "wikimedia"], fetchImpl: fakeFetch() });
  a(results.length === 5, `expected 5 merged results, got ${results.length}`);
  a(results[0].src === "iconify" && results[1].src === "openverse" && results[2].src === "wikimedia",
    `not round-robined: ${results.map(r => r.src).join(",")}`);
});

await at("one dead source doesn't take the search down", async () => {
  const half = (url) => url.includes("openverse")
    ? Promise.reject(new Error("network"))
    : fakeFetch()(url);
  const { results, status } = await I.searchAll("home", { sources: ["iconify", "openverse"], fetchImpl: half });
  a(results.length === 3, "the healthy source lost its results");
  const ov = status.find(s => s.id === "openverse");
  a(ov && !ov.ok && ov.reason === "unreachable", "the dead source isn't reported");
  a(status.find(s => s.id === "iconify").ok, "the healthy source is marked failed");
});

await at("an HTTP error is reported with its status, not swallowed", async () => {
  const bad = () => Promise.resolve({ ok: false, status: 429, json: async () => ({}) });
  const { status } = await I.searchAll("x", { sources: ["iconify"], fetchImpl: bad });
  a(status[0].reason === "HTTP 429", `wrong reason: ${status[0].reason}`);
});

await at("a keyed provider with no key says so instead of failing silently", async () => {
  const spy = [];
  const { status } = await I.searchAll("cat", { sources: ["pixabay"], fetchImpl: fakeFetch(spy) });
  a(status[0].reason === "needs an API key", `wrong reason: ${status[0].reason}`);
  a(spy.length === 0, "it called the API without a key");
});

await at("a key that IS supplied gets used", async () => {
  const spy = [];
  const { results } = await I.searchAll("cat", { sources: ["pixabay"], keys: { pixabay: "abc" }, fetchImpl: fakeFetch(spy) });
  a(spy.length === 1 && spy[0].url.includes("key=abc"), "the key wasn't sent");
  a(results.length === 1 && results[0].src === "pixabay", "no results parsed");
});

await at("an empty query never touches the network", async () => {
  const spy = [];
  const { results } = await I.searchAll("   ", { sources: ["iconify"], fetchImpl: fakeFetch(spy) });
  a(results.length === 0 && spy.length === 0, "an empty search hit the API");
});

t("interleave drops duplicates within a source", () => {
  const dup = [{ src: "a", id: "1" }, { src: "a", id: "1" }, { src: "a", id: "2" }];
  a(I.interleave([dup]).length === 2, "duplicates weren't collapsed");
});

/* ---------- Poster wiring ---------- */

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

t("the search engine is inlined into Poster in its own scope", () => {
  const mod = readFileSync(new URL("../flowcraft-icons.js", import.meta.url), "utf8").replace(/\s+$/, "");
  a(poster.includes(mod), "flowcraft-poster.html has drifted — run: node tools/sync-inline.mjs");
  a(/const FCIcons = window\.FCIcons;/.test(poster), "FCIcons isn't bound");
});

t("search goes through the registry, not a hard-coded endpoint", () => {
  a(/FCIcons\.searchAll\(q, \{ sources:prefs\.sources, keys:prefs\.keys/.test(poster), "runIconSearch bypasses the registry");
  a(!/const res = await fetch\(`https:\/\/api\.iconify\.design\/search/.test(poster), "the old single-source search is still there");
});

t("a stale search can't overwrite a newer one", () => {
  a(/const run = \+\+_iconRun;/.test(poster) && /if \(run !== _iconRun\) return;/.test(poster),
    "slow results from an old query could clobber the new ones");
});

t("per-source failures are named in the UI", () => {
  a(/bad\.map\(x=>`\$\{FCIcons\.PROVIDERS\[x\.id\]\.label\}: \$\{x\.reason\}`\)/.test(poster),
    "a dead source isn't reported by name");
});

t("sources and keys are per-browser, never written into the poster", () => {
  a(/const ICON_PREFS = "flowcraft-icon-sources";/.test(poster), "no preference store");
  a(/localStorage\.setItem\(ICON_PREFS/.test(poster), "preferences aren't persisted");
  a(!/doc\.iconKeys|doc\.iconSources/.test(poster), "keys must not land in the document");
});

t("raster results become image layers, vectors stay vectors", () => {
  a(/if \(el\.dataset\.onlineimg\) return \{ type:"image"/.test(poster), "no raster spec");
  a(/data-onlineicon/.test(poster) && /type:"picon"/.test(poster), "vector path lost");
  a(/\[data-onlineimg\]/.test(poster), "raster tiles aren't in the palette selector");
});

t("remote images are inlined as data URLs, not hot-linked", () => {
  // a remote <img> taints the export canvas, and the poster breaks the day the
  // URL moves
  a(/const res = await fetch\(spec\.onlineImg, \{ mode:"cors" \}\);/.test(poster), "image isn't fetched");
  a(/readAsDataURL\(blob\)/.test(poster), "image isn't inlined");
  a(/Couldn't fetch that image — the source may block downloads/.test(poster), "no failure message");
});

t("the CSP allows every provider it ships with", () => {
  const csp = readFileSync(new URL("../netlify.toml", import.meta.url), "utf8");
  for (const host of ["api.openverse.org", "wikimedia.org", "pixabay.com", "api.pexels.com", "api.unsplash.com", "api.icons8.com"])
    a(csp.includes(host), `${host} missing from the CSP — the source would silently fail once deployed`);
  a(/img-src[^;]*openverse/.test(csp), "thumbnails would be blocked by img-src");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
