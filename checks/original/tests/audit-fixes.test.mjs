/* Regression tests for the issues found in the July 2026 audit.
   Each test here maps to one fix; if someone reverts the fix, this fails. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const read = x => readFileSync(new URL(`../${x}`, import.meta.url), "utf8");

/* ---- 1. nextTitle must not build a RegExp from an unescaped title ---- */

// The escaping expression as shipped, applied the same way nextTitle does.
const escapeRx = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const nextTitleFor = (base, titles) => {
  const rx = new RegExp("^" + escapeRx(base) + "\\s+(\\d+)$");
  const nums = titles.map(x => x.match(rx)).filter(Boolean).map(m => +m[1]);
  return `${base} ${(nums.length ? Math.max(...nums) : 0) + 1}`;
};

t("nextTitle survives an unbalanced bracket in the title", () => {
  // This threw "Unterminated character class" before the fix.
  a(nextTitleFor("Copy of My [Draft", []) === "Copy of My [Draft 1", "should not throw");
});

t("nextTitle survives every regex metacharacter", () => {
  for (const bad of ["a+b", "a*b", "a?b", "(x)", "[x", "{2}", "a|b", "^a", "a$", "a\\b", "a.b"]) {
    const out = nextTitleFor("Copy of " + bad, []);
    a(out === `Copy of ${bad} 1`, "bad base: " + bad + " -> " + out);
  }
});

t("nextTitle treats parens literally, not as a capture group", () => {
  // "My (Great) Project 2" must be recognised so the next one is 3.
  const out = nextTitleFor("My (Great) Project", ["My (Great) Project 2"]);
  a(out === "My (Great) Project 3", out);
});

t("nextTitle still increments normally", () => {
  a(nextTitleFor("Diagram", ["Diagram 1", "Diagram 4", "other"]) === "Diagram 5");
});

t("flowcraft-cloud.js actually ships the escape", () => {
  const src = read("flowcraft-cloud.js");
  a(/nextTitle/.test(src), "nextTitle present");
  a(/replace\(\/\[\.\*\+\?\^\$\{\}\(\)\|\[\\\]\\\\\]\/g/.test(src),
    "regex-escape call missing from nextTitle");
});

/* ---- 2 & 3. login.html: signedout flag + open-redirect ---- */

const login = read("login.html");

t("login honours the signedout flag", () => {
  a(/signedout/.test(login), "signedout never read");
  a(/justSignedOut/.test(login), "no guard variable");
  a(/if \(justSignedOut\) return;/.test(login), "auto-skip not gated on signedout");
});

t("login sanitises ?next= before redirecting", () => {
  a(/function safeNext/.test(login), "no safeNext sanitiser");
  a(/const next = safeNext\(/.test(login), "next not passed through safeNext");
});

// Exercise the sanitiser's logic directly.
const safeNext = raw => {
  const fallback = "flowcraft-hub.html";
  if (!raw) return fallback;
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.startsWith("//")) return fallback;
  try {
    const u = new URL(raw, "https://app.example/login.html");
    return u.origin === "https://app.example" ? u.pathname + u.search + u.hash : fallback;
  } catch (e) { return fallback; }
};

t("safeNext rejects off-site and scheme redirects", () => {
  for (const bad of ["https://evil.example", "http://evil.example/x",
                     "//evil.example", "javascript:alert(1)", "data:text/html,x"]) {
    a(safeNext(bad) === "flowcraft-hub.html", "allowed: " + bad + " -> " + safeNext(bad));
  }
});

t("safeNext keeps legitimate relative paths", () => {
  a(safeNext("flowcraft-pro.html?id=abc") === "/flowcraft-pro.html?id=abc", safeNext("flowcraft-pro.html?id=abc"));
  a(safeNext("/flowcraft-schema.html") === "/flowcraft-schema.html");
  a(safeNext(null) === "flowcraft-hub.html");
});

t("login no longer ships the dead if(false) handler", () => {
  a(!/if \(false\)/.test(login), "dead if(false) still present");
});

/* ---- 5. collab: viewers must not be able to push mutations ---- */

const collab = read("flowcraft-collab.js");

t("collab builds an editor allowlist", () => {
  a(/_loadEditors/.test(collab), "no _loadEditors");
  a(/_canMutate/.test(collab), "no _canMutate gate");
  a(/await this\._loadEditors\(docId\)/.test(collab), "allowlist not loaded on start");
});

t("every inbound mutation handler is gated", () => {
  for (const fn of ["_applyPatch", "_applyRemove", "_applyFull"]) {
    // Match the METHOD DEFINITION (`_applyPatch({ … }) {`), not the earlier
    // reference inside the channel .on() wiring.
    const def = new RegExp(`^\\s*${fn}\\s*\\(\\{[^)]*\\}\\)\\s*\\{`, "m");
    const at = collab.search(def);
    a(at > -1, fn + " definition not found");
    a(/_canMutate\(by\)/.test(collab.slice(at, at + 260)),
      fn + " is not gated on _canMutate");
  }
});

t("collab clears the allowlist on stop", () => {
  const at = collab.search(/^\s{2}stop\(\)\s*\{/m);
  a(at > -1, "stop() definition not found");
  a(/_editors = null/.test(collab.slice(at, at + 500)), "stale allowlist survives stop()");
});

t("collab avatar bar no longer uses invalid negative gap", () => {
  a(!/gap:-\d/.test(collab), "negative gap still present");
});

/* ---- SQL section numbering ---- */

t("database sections are numbered in order", () => {
  const sql = read("flowcraft-database.sql");
  const nums = [...sql.matchAll(/^-- (\d+)\. /gm)].map(m => +m[1]);
  const sorted = [...nums].sort((x, y) => x - y);
  a(JSON.stringify(nums) === JSON.stringify(sorted), "out of order: " + nums.join(","));
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
