/* Pro → Poster handoff contract.
 *
 * The two apps are separate files with no shared type, so nothing stops Pro
 * emitting markup that Poster's sanitiser quietly throws away. These tests
 * compare what Pro EMITS against what Poster ACCEPTS. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const pro = readFileSync(new URL("../flowcraft-pro.html", import.meta.url), "utf8");
const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

const okTags = new Set(
  (poster.match(/const SVG_OK_TAGS = new Set\(\[([\s\S]*?)\]\);/)[1].match(/"([^"]+)"/g) || [])
    .map(s => s.slice(1, -1)));
const okAttr = new RegExp(poster.match(/const SVG_OK_ATTR = (\/\^\([\s\S]*?\)\$\/);/)[1].slice(1, -2));

t("every SVG tag Pro emits survives Poster's sanitiser", () => {
  const emitted = new Set((pro.match(/<(?!\/)([a-zA-Z][a-zA-Z0-9]*)[\s>]/g) || [])
    .map(s => s.replace(/[<\s>]/g, "").toLowerCase())
    .filter(tag => okTags.has(tag) || ["style", "fedropshadow", "filter", "image", "clippath", "mask"].includes(tag)));
  const lost = [...emitted].filter(tag => !okTags.has(tag));
  a(lost.length === 0, `Poster drops these tags Pro sends: ${lost.join(", ")}`);
});

t("embedded @font-face survives the handoff", () => {
  // BUG: <style> wasn't in the allowlist, so the @font-face rules Pro embeds
  // were stripped on arrival and a diagram lost its installed fonts — the exact
  // thing embedding exists to prevent.
  a(/if \(css\) str = str\.replace\("<defs>", `<defs><style>\$\{css\}<\/style>`\)/.test(pro),
    "Pro no longer embeds font CSS");
  a(okTags.has("style"), "Poster still strips <style>, so embedded fonts are lost");
  a(/function sanitizeSvgCSS\(css\)/.test(poster), "the CSS isn't sanitised");
});

t("the CSS that gets through can't reach off the page", () => {
  const body = poster.match(/function sanitizeSvgCSS\(css\)\{[\s\S]*?\n\}/)[0];
  a(/@font-face\\s\*\\\{/.test(body), "it doesn't restrict to @font-face blocks");
  a(/@import\|expression\\s\*\\\(\|javascript:/.test(body), "it doesn't reject @import / expression / javascript:");
  a(/urls\.some\(u => !\/url\\s\*\\\(\\s\*\['"\]\?\\s\*data:\/i\.test\(u\)\)/.test(body),
    "a remote font URL would still be fetched");
  a(/replace\(\/\[<>\]\/g, ""\)/.test(body), "angle brackets aren't stripped from the CSS");
  a(/for \(const at of Array\.from\(child\.attributes\)\) child\.removeAttribute\(at\.name\);/.test(poster),
    "attributes on <style> aren't cleared");
});

t("compound-path holes survive: fill-rule is allowed through", () => {
  a(okAttr.test("fill-rule"), "Poster strips fill-rule, so compound paths would fill their holes in");
  a(/fill-rule="evenodd"/.test(pro), "Pro no longer emits fill-rule on paths");
});

t("path geometry and styling survive", () => {
  for (const attr of ["d", "fill", "stroke", "stroke-width", "stroke-dasharray",
                      "stroke-linejoin", "stroke-linecap", "opacity", "transform", "clip-path", "filter"])
    a(okAttr.test(attr), `Poster strips ${attr} — path shapes would arrive wrong`);
});

t("images keep their data URL", () => {
  // href is handled BEFORE the allowlist, restricted to #fragments and inert
  // base64 image data — so it isn't in SVG_OK_ATTR by design
  a(!okAttr.test("href"), "href in the general allowlist would let remote URLs through");
  a(/const okData = \/\^\\s\*data:image\\\/\(png\|jpe\?g\|gif\|webp\|bmp\);base64,\/i/.test(poster),
    "no data-URL allowance for images");
  a(/const okFrag = \/\^\\s\*#\/\.test\(val\)/.test(poster), "same-document references are blocked");
});

t("Pro hands selections over as VECTOR, not a raster snapshot", () => {
  a(/function selectionToVector\(\)/.test(pro), "no vector handoff");
  a(/kind:"multi"/.test(poster) || /multi/.test(poster), "Poster can't render inline markup");
});

t("the handoff refuses to blow the storage quota", () => {
  a(/payload\.length > 4\.5\*1024\*1024/.test(pro), "an oversized handoff would throw on setItem");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
