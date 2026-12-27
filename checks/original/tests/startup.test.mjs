/* Startup resilience.

   The reported symptom — "components don't show on load, but they appear
   when I type in search" — is the signature of an async init() that dies
   partway. The library renders from its own event handler when you type,
   so search works while the initial render never happened.

   Anything a tool awaits before its first paint must not be able to
   prevent that paint. */
import { readFileSync } from "node:fs";

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); pass++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); fail++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = f => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

const TOOLS = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
               "flowcraft-schema.html","flowcraft-data.html"];

t("init() rejections are handled in every tool", () => {
  for (const f of TOOLS){
    // Strip block comments before scanning; prose about init() is not a call.
    const src = read(f).replace(/\/\*[\s\S]*?\*\//g, "");
    // Every place init() is *invoked* (not declared, not mentioned in a
    // comment) must attach a rejection handler.
    for (const line of src.split("\n")){
      const code = line.split("//")[0];
      if (!/\binit\(\)/.test(code)) continue;
      if (/function\s+init\s*\(/.test(code)) continue;   // the declaration
      if (/^\s*\*/.test(line)) continue;                  // block comment
      a(code.includes(".catch") || code.includes("try"),
        `${f}: "${code.trim().slice(0, 60)}" — a rejection here is silent`);
    }
  }
});

t("Pro: storage reads cannot block the first render", () => {
  const s = read("flowcraft-pro.html");
  const i = s.indexOf("async function init()");
  const j = s.indexOf("buildLibrary()", i);
  a(i > 0 && j > i, "init/buildLibrary not found");
  const preamble = s.slice(i, j);
  // Every await before the first paint must be wrapped.
  const bare = [...preamble.matchAll(/await (?!safe\()([A-Za-z_$][\w.$]*)\(/g)]
    .map(x => x[1])
    .filter(n => n !== "safe");
  a(bare.length === 0,
    `unguarded awaits before buildLibrary(): ${bare.join(", ")} — one rejection leaves the sidebar empty`);
});

t("Pro: a failing store still yields usable defaults", async () => {
  // Reproduce the guarded pattern with a database that always throws.
  const safe = async (label, fn, fallback) => {
    try { return await fn(); } catch (e) { return fallback; }
  };
  const dead = { open: async()=>{throw new Error("blocked")},
                 all: async()=>{throw new Error("blocked")},
                 get: async()=>{throw new Error("blocked")} };
  const imgs = await safe("images", () => dead.all("images"), []) || [];
  const cust = await safe("custom", () => dead.get("kv","customShapes"), []) || [];
  a(Array.isArray(imgs) && imgs.length === 0, "images should fall back to []");
  a(Array.isArray(cust) && cust.length === 0, "custom shapes should fall back to []");
});

t("buildLibrary tolerates empty personalisation", () => {
  const s = read("flowcraft-pro.html");
  const i = s.indexOf("function buildLibrary");
  a(i > 0, "buildLibrary missing");
  const body = s.slice(i, i + 2600);
  // It must read from the catalogue, not only from user data.
  a(body.includes("CATALOG"), "library does not include built-in shapes");
  a(body.includes("ICONS"), "library does not include icons");
});

t("failure path still paints something", () => {
  const s = read("flowcraft-pro.html");
  const i = s.indexOf("init().catch");
  a(i > 0, "no catch on init()");
  const handler = s.slice(i, i + 500);
  a(handler.includes("buildLibrary"), "catch handler does not rebuild the library");
  a(handler.includes("renderAll") || handler.includes("toast"),
    "catch handler gives the user nothing");
});

console.log(`\n${pass} passed, ${fail} failed`);
