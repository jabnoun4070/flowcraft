/* Data — the expression evaluator. BACKLOG-DATA Wave 1 item 3.
 *
 * `evalExpr` backs the derived-column feature, so a fault here does not show on
 * the screen: it writes a wrong number into the user's table, once per row, and
 * everything computed afterwards is correct arithmetic on bad data. Measured
 * before this suite existed: `evalExpr` could return 0 for every expression and
 * all 13 of Data's suites stayed green.
 *
 * It is a hand-written recursive-descent parser, deliberately — it replaced
 * `new Function()` so the app runs under a CSP without 'unsafe-eval'. That
 * makes its precedence, its associativity and its refusals this project's
 * problem rather than the engine's, and none of them was pinned by anything.
 *
 * A COVERAGE pass (rule 109): almost every assertion below passes against the
 * code as found, and the evidence they are worth having is
 * `_sabotage-data-expr.mjs`, not a red run.
 *
 * Run against a different build with:  FC_DATA=… node data-expr.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

const data = readFileSync(new URL(process.env.FC_DATA || "../flowcraft-data.html", import.meta.url), "utf8");
const grabFn = (n) => {
  const i = data.indexOf(`\nfunction ${n}(`);
  if (i < 0) return `function ${n}(){ throw new Error("${n} is not in this build"); }`;
  let d = 0, j = i;
  while (j < data.length){ if (data[j] === "{") d++; else if (data[j] === "}"){ d--; if (!d) break; } j++; }
  return data.slice(i, j + 1);
};
const grabConst = (n) => {
  const k = data.indexOf(`\nconst ${n} = `);
  if (k < 0) return `\nconst ${n} = {};`;
  let d = 0, j = k + 1;
  while (j < data.length){
    const ch = data[j];
    if ("{([".includes(ch)) d++;
    else if ("})]".includes(ch)) d--;
    else if (ch === ";" && d === 0) break;
    j++;
  }
  return data.slice(k, j + 1);
};
let _U = null, _E = null;
const lift = () => {
  if (_E) throw _E;
  if (_U) return _U;
  try { _U = new Function(grabConst("EXPR_FNS") + grabFn("evalExpr") + "\nreturn evalExpr;")(); }
  catch (e){ _E = e; throw e; }
  return _U;
};
const ev = (src, vars) => lift()(src, vars);
const is = (src, want, vars) => {
  const got = ev(src, vars);
  a(got === want || (Number.isNaN(want) && Number.isNaN(got)),
    `${JSON.stringify(src)} gave ${got}, wanted ${want}`);
};
const bad = (src, vars) => {
  const got = ev(src, vars);
  a(Number.isNaN(got), `${JSON.stringify(src)} gave ${got} — it should have refused with NaN`);
};

/* ---------------- 1. arithmetic ---------------- */

t("the four operations, and unary sign", () => {
  is("1+2", 3); is("7-2", 5); is("3*4", 12); is("8/2", 4); is("7%3", 1);
  is("-5", -5); is("+5", 5); is("--5", 5); is("-(2+3)", -5);
});

/* Precedence and associativity are this parser's own, not the engine's, since
   it exists to avoid new Function(). Nothing pinned either before now. */
t("multiplication binds tighter than addition", () => {
  is("2+3*4", 14); is("3*4+2", 14); is("2+3*4-1", 13); is("10-2*3", 4);
});

t("subtraction and division are left-associative", () => {
  is("10-3-2", 5);        // not 9
  is("100/10/2", 5);      // not 20
  is("2-3+4", 3);
});

t("parentheses override precedence, and nest", () => {
  is("(2+3)*4", 20); is("((1+2)*(3+4))", 21); is("2*(3+(4-1))", 12);
  bad("(1+2");            // unbalanced
  bad("1+2)");            // trailing junk
});

/* Division by zero is handled explicitly rather than left to produce Infinity,
   which matters because an Infinity in a derived column then poisons every
   statistic on it — the same fault class as toNum's, fixed in D1. */
t("division and modulo by zero refuse instead of producing Infinity", () => {
  bad("1/0"); bad("-1/0"); bad("0/0"); bad("7%0");
  a(ev("1/0") !== Infinity, "1/0 produced Infinity, which would poison the column");
  is("MOD(7,0)", NaN);
});

t("numbers include decimals and scientific notation", () => {
  is("1.5+1.5", 3); is(".5*2", 1); is("1e3", 1000); is("2e-2", 0.02); is("1E2", 100);
});

/* ---------------- 2. comparisons ---------------- */

t("comparisons give 1 and 0, so they can be arithmetic", () => {
  is("1<2", 1); is("2<1", 0); is("2>1", 1); is("1>=1", 1); is("1<=0", 0);
  is("1==1", 1); is("1!=1", 0); is("2!=1", 1);
  is("(3>2)+(4>3)", 2, undefined);
});

t("comparison binds looser than arithmetic", () => {
  is("1+1==2", 1);        // (1+1) == 2, not 1 + (1==2)
  is("2*3>5", 1);
  is("10-5<2+4", 1);
});

/* ---------------- 3. variables ---------------- */

t("a column value is read, whether it arrives as a number or a string", () => {
  is("x+1", 42, { x: 41 });
  is("x*2", 42, { x: "21" });        // cells arrive as strings
  is("x", 0, { x: 0 });
  is("a+b", 5, { a: 2, b: 3 });
});

t("an unknown name refuses rather than guessing zero", () => {
  bad("y+1", { x: 1 });
  bad("y", {});
  bad("x+1", undefined);
});

/* A cell that is blank or non-numeric must not silently become a number — that
   is how a column of "N/A" turns into a column of zeroes. */
t("a non-numeric cell gives NaN for that row, not a substitute", () => {
  bad("x+1", { x: "" });
  bad("x+1", { x: "N/A" });
  bad("x+1", { x: null });
  bad("x+1", { x: "abc" });
});

t("constants are available, and a column of the same name wins", () => {
  a(Math.abs(ev("PI") - Math.PI) < 1e-12, "PI is not available");
  a(Math.abs(ev("E") - Math.E) < 1e-12, "E is not available");
  is("TRUE", 1); is("FALSE", 0);
  is("PI", 3, { PI: 3 });   // the user's column, not the constant
});

/* ---------------- 4. functions ---------------- */

t("the function table works, and is case-insensitive", () => {
  is("ABS(-3)", 3); is("abs(-3)", 3); is("AbS(-3)", 3);
  is("SQRT(9)", 3); is("FLOOR(1.9)", 1); is("CEIL(1.1)", 2); is("TRUNC(-1.9)", -1);
  is("SIGN(-4)", -1); is("POW(2,10)", 1024); is("POWER(2,3)", 8);
  is("ROUND(1.2345,2)", 1.23); is("ROUND(1.5)", 2);
  is("MIN(3,1,2)", 1); is("MAX(3,1,2)", 3);
  is("IF(1,2,3)", 2); is("IF(0,2,3)", 3); is("IF(x>10,1,0)", 1, { x: 11 });
  a(Math.abs(ev("LOG10(1000)") - 3) < 1e-12, "LOG10");
  a(Math.abs(ev("LN(1)") - 0) < 1e-12, "LN");
});

t("arguments are expressions, and nest", () => {
  is("ABS(2-5)", 3); is("MAX(1+1, 2*2)", 4); is("ABS(MIN(-5,-2))", 5);
  is("IF(1, 2+3, 9)", 5);
});

t("an unknown function refuses, and so does a malformed call", () => {
  bad("NOSUCH(1)"); bad("ABS(");  bad("ABS(1"); bad("ABS 1");
});

/* ---------------- 5. refusals ---------------- */

/* Every one of these is a thing a user will type. The evaluator returns NaN and
   the derived column shows nothing for that row, which is the honest outcome —
   but it is also silent, which is why the operators listed in the next test are
   recorded as a gap rather than left to be rediscovered. */
t("malformed input refuses instead of throwing or inventing", () => {
  for (const src of ["", "   ", "1+", "+", "*3", "1 2", "2 2", "()", ",", "1,,2", "1..2", "@", "1 + + "])
    bad(src);
  a(typeof ev("1+") === "number", "a malformed expression threw instead of returning NaN");
});

/* RECORDED, NOT FIXED. There are no boolean operators and no power operator, so
   `a > 1 && b < 2` — which is exactly what someone writes once they find
   IF(c,a,b) — evaluates to NaN in every row with no explanation. The refusal is
   correct; the silence is the problem, and adding the operators is a decision
   about the expression language rather than a bug fix. BACKLOG-DATA Wave 4. */
t("the missing operators are pinned so the gap is not rediscovered", () => {
  bad("1 && 1"); bad("1 || 0"); bad("!0"); bad("2^3");
  is("IF(1,1,0)*IF(1,1,0)", 1);   // the workaround that does exist
  /* Pinned by BEHAVIOUR, not by grepping the source: evalExpr's own code
     contains `||` in ordinary JavaScript, so a source check for the operator
     fails against a build that does not support it — which is the wrong
     answer in the wrong direction. If these ever start returning numbers, the
     operators have arrived and this assertion should be replaced, not deleted. */
});

t("the evaluator never throws, whatever it is handed", () => {
  for (const src of [null, undefined, 0, {}, [], "((((((((((", "1" .repeat(400)]){
    const got = ev(src, { x: 1 });
    a(typeof got === "number", `${JSON.stringify(src)} returned ${typeof got}, not a number`);
  }
});

/* The whole reason this parser exists: it must not be an eval. */
t("nothing reaches the JavaScript engine", () => {
  const src = grabFn("evalExpr");
  for (const danger of ["new Function", "eval(", "setTimeout", "Function("])
    a(!src.includes(danger), `evalExpr contains ${danger} — it exists to avoid exactly that`);
  bad("constructor"); bad("this"); bad("globalThis.x");
  /* The final `typeof v === "number"` guard cannot fire against today's
     function table — every entry returns a number — but it is the thing that
     stops a future string-returning function filling a numeric column with
     text. Pinned as the PAIR that would expose it (rule 98). */
  a(/typeof v === "number" \? v : NaN/.test(grabFn("evalExpr")),
    "the numeric guard on the result is gone — a non-numeric function would fill the column with its return value");
  a(Number.isNaN(ev("x.constructor", { x: 1 })), "property access reached a real object");
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
