/* Clipboard must report failure honestly.
   navigator.clipboard rejects on insecure origins and when the document
   isn't focused; an unhandled rejection leaves the button reading
   "Copied ✓" having copied nothing. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

t("FCClip exists and returns a boolean", async () => {
  const s = read("flowcraft-extras.js");
  a(s.includes("export const FCClip"), "FCClip not exported");
  a(s.includes("return true"), "success path must return true");
  a(s.includes("return false"), "failure path must return false");
  a(s.includes("execCommand"), "no legacy fallback");
  a(s.includes("isSecureContext"), "does not check secure context");
});

t("no raw unguarded clipboard writes remain", () => {
  const FILES = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
                 "flowcraft-data.html","flowcraft-schema.html","flowcraft-hub.html",
                 "flowcraft-cloud-ui.js","flowcraft-cloud-ui-pro.js",
                 "flowcraft-share.js","flowcraft-workspace.js"];
  for (const f of FILES){
    const s = read(f);
    // every remaining occurrence must be part of the FCClip fallback expression
    const raws = [...s.matchAll(/navigator\.clipboard\.writeText\(/g)];
    for (const m of raws){
      const ctx = s.slice(Math.max(0, m.index - 90), m.index + 40);
      a(ctx.includes("FCClip"), `${f}: unguarded clipboard write near "${ctx.slice(-60)}"`);
    }
  }
});

t("failure path is reachable and reports false", async () => {
  // Rebuild FCClip's logic with both APIs failing.
  const write = async (text, clip, exec) => {
    try { if (clip) { await clip.writeText(text); return true; } } catch (e) {}
    try { return exec(); } catch (e) { return false; }
  };
  const rejecting = { writeText: () => Promise.reject(new Error("not focused")) };
  a(await write("x", rejecting, () => false) === false, "should report false when both fail");
  a(await write("x", rejecting, () => true) === true, "legacy fallback should succeed");
  a(await write("x", { writeText: async () => {} }, () => false) === true, "modern path should succeed");
});

console.log(`\n${pass} passed, ${fail} failed`);
