/* Sabotage sweep for bg-preview-cache.test.mjs.
 *
 * Each entry breaks the fix in one specific way and the suite must go red. A
 * run that CANNOT FINISH — a hang or a top-level throw — counts as CAUGHT, not
 * as a clean pass: reading "no failures reported" as "no failures" is how the
 * timing regression in N+19 walked through this harness.
 *
 * Entries may carry several replacements, because a fault that only exists when
 * two mechanisms go together is otherwise unrepresentable.
 */
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";

const SRC = new URL("../flowcraft-pro.html", import.meta.url);
const pro = readFileSync(SRC, "utf8");
const dir = mkdtempSync(tmpdir() + "/fcsab-");

const S = [
  ["signature ignores the tolerance",
   [["vals.tolerance, vals.feather", "vals.feather"]]],
  ["signature ignores the box",
   [["r ? `${r.x},${r.y},${r.w},${r.h}` : \"-\",", ""]]],
  ["signature ignores where the box IS, only how big",
   [["r ? `${r.x},${r.y},${r.w},${r.h}` : \"-\",", "r ? `${r.w},${r.h}` : \"-\","]]],
  ["signature ignores the brush marks",
   [["st.mode === \"smart\" ? bgrSeedSum(st.seeds) : 0", "0"]]],
  ["signature includes which image is on screen",
   [["return [st.mode,", "return [st.showing, st.mode,"]]],
  ["signature includes the marks even in colour mode",
   [["st.mode === \"smart\" ? bgrSeedSum(st.seeds) : 0", "bgrSeedSum(st.seeds)"]]],
  ["the checksum ignores where a mark is",
   [["h = (h * 31 + (i + 1) * seeds[i]) | 0", "h = (h + seeds[i]) | 0"]]],
  ["the checksum ignores Keep vs Drop",
   [["h = (h * 31 + (i + 1) * seeds[i]) | 0", "h = (h * 31 + (i + 1)) | 0"]]],
  ["the cache is reused whatever the settings say",
   [["return st.result && st.resultSig === sig ? st.result : null;", "return st.result || null;"]]],
  ["the cache is never reused",
   [["return st.result && st.resultSig === sig ? st.result : null;", "return null;"]]],
  ["there is no way back to the source image",
   [["return st.showing === \"after\" && st.result ? st.result.href : (st.shape ? st.shape.href : null);",
     "return st.result ? st.result.href : (st.shape ? st.shape.href : null);"]]],
  ["the preview pane never shows the result",
   [["return st.showing === \"after\" && st.result ? st.result.href : (st.shape ? st.shape.href : null);",
     "return st.shape ? st.shape.href : null;"]]],
  ["Apply goes back to recomputing every time (the reported bug)",
   [["const res = bgrCached(bgrState, bgrResultSig(bgrValues(), bgrState)) || runBgRemove();",
     "const res = bgrState.result || runBgRemove();"]]],
  ["Apply trusts a stale preview",
   [["const res = bgrCached(bgrState, bgrResultSig(bgrValues(), bgrState)) || runBgRemove();",
     "const res = bgrState.result || bgrCached(bgrState, bgrResultSig(bgrValues(), bgrState)) || runBgRemove();"]]],
];

let caught = 0;
for (const [name, reps] of S){
  let out = pro, ok = true;
  for (const [from, to] of reps){
    if (!out.includes(from)){ console.log("SKIP (landmark moved):", name, "->", from.slice(0, 50)); ok = false; break; }
    out = out.replace(from, to);
  }
  if (!ok) continue;
  const path = dir + "/pro.html";
  writeFileSync(path, out);
  let red = false, why = "";
  try {
    const r = execFileSync("node", ["bg-preview-cache.test.mjs"],
      { cwd: new URL(".", import.meta.url).pathname, env: { ...process.env, FC_PRO: path },
        encoding: "utf8", timeout: 60000 });
    const last = r.trim().split("\n").pop();
    red = !/ 0 failed$/.test(last);
    why = last;
  } catch (e) {
    // non-zero exit, a throw, or a timeout — all of them count as caught
    red = true;
    why = e.stdout ? e.stdout.trim().split("\n").pop() : (e.killed ? "TIMED OUT" : "threw");
  }
  console.log(red ? "CAUGHT " : "SURVIVED", "—", name, "|", why);
  if (red) caught++;
}
console.log(`\n${caught}/${S.length} sabotages caught`);
process.exit(caught === S.length ? 0 : 1);
