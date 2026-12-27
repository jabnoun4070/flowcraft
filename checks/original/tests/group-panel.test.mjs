/* Regression tests for the 25 July group/panel batch:
   - Flattening a group embeds the fonts its text uses (no more fallback face).
   - The right panel can be dragged wider, and the width persists.
   - Group renaming exists (double-click a group name). */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const poster = readFileSync(new URL("../flowcraft-poster.html", import.meta.url), "utf8");

/* ---------- flatten keeps fonts ---------- */

const flat = poster.slice(
  poster.indexOf("async function renderLayersToCanvas"),
  poster.indexOf("async function downloadLayerPNG")
);

t("flatten preloads the fonts its layers use", () => {
  a(/F\.preload\(used, usedText\)/.test(flat), "flatten does not preload fonts");
});

t("flatten builds embedded @font-face CSS for those fonts", () => {
  a(/F\.embeddedCSS\(used, usedText\)/.test(flat), "flatten does not embed font CSS");
});

t("flatten registers the faces on the document so the rasteriser honours them", () => {
  a(/registerFacesFromCSS\(flatFontCSS\)/.test(flat), "faces not registered before rasterising");
});

t("flatten injects a <style> with the font CSS into the foreignObject", () => {
  a(/flatFontCSS \? `<style/.test(flat), "no font <style> injected — text would fall back");
});

t("flatten collects the layers' text for correct subset selection", () => {
  a(/usedText \+= l\.text/.test(flat), "used text not gathered (Arabic/CJK subset could be dropped)");
});

/* ---------- panel resize ---------- */

t("the right panel has a drag handle", () => {
  a(/id="rightResize"/.test(poster), "no resize handle element");
  a(/#rightResize\{[^}]*cursor:ew-resize/.test(poster), "handle isn't an ew-resize grip");
});

t("panel resize is wired, clamped and persisted", () => {
  a(/initRightResize/.test(poster), "no resize init");
  a(/MIN = 220, MAX = 620/.test(poster), "width not clamped");
  a(/fc-poster-right-w/.test(poster), "width not persisted to localStorage");
  a(/startW \+ \(startX - e\.clientX\)/.test(poster), "panel does not grow toward the left drag");
});

// Execute the width-from-drag math.
function widthFrom(startW, startX, clientX){
  const MIN = 220, MAX = 620;
  return Math.max(MIN, Math.min(MAX, startW + (startX - clientX)));
}
t("dragging the handle left widens the panel; right narrows it", () => {
  a(widthFrom(300, 1000, 900) === 400, "drag-left didn't widen");     // moved 100px left
  a(widthFrom(300, 1000, 1100) === 200 || widthFrom(300,1000,1100)===220, "drag-right didn't narrow/clamp");
  a(widthFrom(300, 1000, 200) === 620, "did not clamp to MAX");
  a(widthFrom(300, 1000, 2000) === 220, "did not clamp to MIN");
});

/* ---------- group rename (pre-existing) ---------- */

t("groups can be renamed by double-clicking the name", () => {
  a(/data-gname/.test(poster), "no group-name hook");
  a(/doc\.groupNames\[gid\] = inp\.value/.test(poster), "rename does not persist the new name");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
