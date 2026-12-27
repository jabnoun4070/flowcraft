/* Schema — the SQL round trip. BACKLOG-SCHEMA Wave 1, the thesis wave.
 *
 * A BEHAVIOUR pass (rule 109). Every assertion below was red against S1 for
 * one of two reasons and each is marked: DEFECT for something measurably
 * wrong in the shipped build, or "does not exist yet".
 *
 * ---- WHY THIS FILE EXISTS ----------------------------------------------
 *
 * `SQL → diagram → SQL → diff → migration` is Schema's whole differentiator,
 * and as of S1 it did not survive one lap: exporting the DEFAULT document,
 * importing it back and exporting again produced `VARCHAR(255) NOT NOT NULL`,
 * which is not valid SQL in any dialect. Ten existing assertions in
 * `schema-migrations.test.mjs` never caught it, because they read `diffSchemas`
 * and nothing ever ran the DDL (rule 133).
 *
 * The scope decisions this file pins:
 *
 *  1. ONE type vocabulary. `parseSQLSchema` returned types uppercase while
 *     `genSQL` compared against lowercase `"serial"`, so the two halves of the
 *     round trip disagreed about what a type even is. Types are normalised at
 *     the parse boundary and both halves read the normalised form (rule 121).
 *  2. IDEMPOTENCE is the contract, not "looks similar". Export → import →
 *     export must be byte-identical apart from the date comment. Anything
 *     weaker cannot be tested and hides exactly the fault above.
 *  3. `CREATE TABLE` in DEPENDENCY order, not canvas order. A user who makes
 *     `posts` before `users` gets DDL that forward-references, which SQLite
 *     tolerates and Postgres and MySQL reject.
 *  4. A CYCLE is stated, not silently mis-ordered. Mutual foreign keys are
 *     legal; they cannot be expressed by ordering alone, so the constraints
 *     that close a cycle are emitted as `ALTER TABLE` after the creates.
 *
 * Run against a different build with:
 *   FC_SCHEMA=… node schema-roundtrip.test.mjs
 */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };
const eq = (got, want, what) => a(JSON.stringify(got) === JSON.stringify(want),
  `${what}: got ${JSON.stringify(got)}, wanted ${JSON.stringify(want)}`);

const src = readFileSync(new URL(process.env.FC_SCHEMA || "../flowcraft-schema.html", import.meta.url), "utf8");

const grab = (n) => {
  const i = src.indexOf("\nfunction " + n + "(");
  if (i < 0) return `\nfunction ${n}(){ throw new Error("${n} is not in this build"); }`;
  let j = i + 10 + n.length, pd = 0;
  while (j < src.length){ if (src[j] === "(") pd++; else if (src[j] === ")"){ pd--; if (!pd){ j++; break; } } j++; }
  while (j < src.length && src[j] !== "{") j++;
  let d = 0;
  while (j < src.length){ if (src[j] === "{") d++; else if (src[j] === "}"){ d--; if (!d) break; } j++; }
  return src.slice(i, j + 1);
};
const grabConst = (n) => {
  const k = src.indexOf(`\nconst ${n} = `);
  if (k < 0) return `\nconst ${n} = null;`;
  let d = 0, j = k + 1;
  while (j < src.length){
    const ch = src[j];
    if ("{([".includes(ch)) d++; else if ("})]".includes(ch)) d--;
    else if (ch === ";" && d === 0) break;
    j++;
  }
  return src.slice(k, j + 1);
};

/* `doc` is DECLARED rather than stubbed, so the real functions run against a
   real document and a sabotage on any helper is visible (rule 8). */
const API = new Function(`let doc = null;`
  + grabConst("tblById") + grabConst("fldById")
  /* `normType` may be either a const arrow or a function declaration depending
     on how it is written; grabbing both forms declares it twice and the whole
     harness fails to parse, so take whichever the build actually has. */
  + (src.includes("\nconst normType = ") ? grabConst("normType") : grab("normType"))
  + grab("newDoc") + grab("seedRels")
  + grab("tableOrder") + grab("deferredSafe") + grab("genSQL") + grab("parseSQLSchema") + grab("diffSchemas") + `
  return { set(d){ doc = d; }, get(){ return doc; },
           newDoc, seedRels, genSQL, parseSQLSchema, diffSchemas };`)();

const strip = s => String(s).replace(/^--.*$/gm, "").replace(/\n{2,}/g, "\n").trim();
const fresh = () => { const d = API.newDoc(); API.seedRels(d); API.set(d); return d; };

/* A document that exercises what the default one does not: a table defined
   BEFORE the one it references, a two-word type, and a nullable column. Rule
   72 — the default document is already in dependency order, so it cannot tell
   a sorted emitter from an unsorted one. */
const FWD = () => {
  const d = { v:1, nextId:100, rels:[], tables:[
    { id:"t2", name:"posts", x:0, y:0, fields:[
      { id:"f5", n:"id", t:"serial", pk:true, nn:true },
      { id:"f6", n:"user_id", t:"int", nn:true, fk:true },
      { id:"f7", n:"body", t:"text" },
    ]},
    { id:"t1", name:"users", x:0, y:0, fields:[
      { id:"f1", n:"id", t:"serial", pk:true, nn:true },
      { id:"f2", n:"email", t:"varchar(255)", nn:true, uq:true },
    ]},
  ]};
  d.rels = [{ id:"r1", from:{ table:"t2", field:"f6" }, to:{ table:"t1", field:"f1" }, card:"N — 1", label:"" }];
  API.set(d); return d;
};

/* ================= 1. the lap ================= */

/* DEFECT, measured in S1 and proven by executing both passes in SQLite: pass
   one runs, pass two fails with `near "NOT": syntax error`. The column regex's
   trailing optional word — meant for DOUBLE PRECISION — swallowed the NOT of
   NOT NULL, so the type became `VARCHAR(255) NOT` while the nullability flag
   was ALSO set from the same text. */
t("importing generated DDL does not corrupt a NOT NULL column's type", () => {
  fresh();
  const back = API.parseSQLSchema(API.genSQL("postgres"));
  a(back && back.tables, `parseSQLSchema returned ${JSON.stringify(back).slice(0, 120)}`);
  const email = back.tables.find(x => x.name === "users").fields.find(x => x.n === "email");
  eq(email.t, "varchar(255)", "the imported type of a NOT NULL column");
  a(email.nn === true, "the imported column lost its NOT NULL");
  a(email.uq === true, "the imported column lost its UNIQUE");
});

t("export, import, export is idempotent", () => {
  fresh();
  const one = API.genSQL("postgres");
  API.set(API.parseSQLSchema(one));
  const two = API.genSQL("postgres");
  eq(strip(two), strip(one), "the round trip is lossy");
});

t("the round trip is idempotent in every dialect it offers", () => {
  for (const dialect of ["postgres", "mysql", "sqlite"]){
    fresh();
    const one = API.genSQL(dialect);
    API.set(API.parseSQLSchema(one));
    eq(strip(API.genSQL(dialect)), strip(one), `${dialect}: the round trip is lossy`);
  }
});

t("no generated statement ever contains a doubled NOT", () => {
  fresh();
  API.set(API.parseSQLSchema(API.genSQL("postgres")));
  const sql = API.genSQL("postgres");
  a(!/NOT\s+NOT/i.test(sql), `the emitted DDL is not valid SQL:\n${sql}`);
});

/* ================= 2. one type vocabulary ================= */

t("imported types are normalised, so both halves agree on what a type is", () => {
  fresh();
  const back = API.parseSQLSchema(API.genSQL("postgres"));
  const id = back.tables.find(x => x.name === "users").fields.find(x => x.n === "id");
  eq(id.t, "serial", "an imported SERIAL column's type — genSQL compares this against lowercase");
});

t("a serial does not gain a redundant NOT NULL after an import", () => {
  fresh();
  API.set(API.parseSQLSchema(API.genSQL("postgres")));
  a(!/SERIAL NOT NULL/i.test(API.genSQL("postgres")),
    "the serial guard missed because the two halves disagree about the type's case");
});

t("a two-word type survives the trip that broke NOT NULL", () => {
  /* The clause that caused the defect existed for types like this one, so
     removing it naively would fix the NOT NULL case and break this one. Rule
     72: the fixture has to be able to tell the two apart. */
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"score", t:"double precision", nn:true });
  const back = API.parseSQLSchema(API.genSQL("postgres"));
  const score = back.tables.find(x => x.name === "users").fields.find(x => x.n === "score");
  eq(score.t, "double precision", "a two-word type was truncated");
  a(score.nn === true, "a two-word NOT NULL column lost its nullability");
});

/* ================= 3. dependency order ================= */

/* DEFECT. `genSQL` walked `doc.tables` in CANVAS order, so a user who created
   `posts` before `users` got DDL whose first statement references a table that
   does not exist yet. SQLite tolerates it; Postgres and MySQL do not. */
t("CREATE TABLE comes out in dependency order, not canvas order", () => {
  FWD();
  const sql = API.genSQL("postgres");
  const order = [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map(m => m[1]);
  eq(order, ["users", "posts"], "the referenced table is not created first");
});

t("a table with no relationships keeps its canvas position in the order", () => {
  const d = FWD();
  d.tables.push({ id:"t3", name:"tags", x:0, y:0, fields:[{ id:"f9", n:"id", t:"serial", pk:true, nn:true }] });
  const order = [...API.genSQL("postgres").matchAll(/CREATE TABLE "(\w+)"/g)].map(m => m[1]);
  a(order.length === 3 && order.indexOf("users") < order.indexOf("posts"),
    `expected users before posts with tags somewhere: ${order}`);
});

t("a self-reference does not deadlock the ordering", () => {
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"manager_id", t:"int", fk:true });
  d.rels.push({ id:"r2", from:{ table:"t1", field:"f9" }, to:{ table:"t1", field:"f1" }, card:"N — 1", label:"" });
  const sql = API.genSQL("postgres");
  const order = [...sql.matchAll(/CREATE TABLE "(\w+)"/g)].map(m => m[1]);
  eq(order.length, 2, `a self-reference dropped or duplicated a table: ${order}`);
  a(/REFERENCES "users"/.test(sql), "the self-reference was dropped");
});

/* A cycle cannot be expressed by ordering alone — that is what a cycle means.
   Emitting the closing constraints as ALTER TABLE afterwards is the only shape
   that runs; guessing an order and hoping is the one that does not (rule 57). */
t("a cycle is broken with ALTER TABLE rather than silently mis-ordered", () => {
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"top_post", t:"int", fk:true });
  d.rels.push({ id:"r2", from:{ table:"t1", field:"f9" }, to:{ table:"t2", field:"f5" }, card:"N — 1", label:"" });
  const sql = API.genSQL("postgres");
  a(/ALTER TABLE/.test(sql), `a mutual foreign key produced no ALTER TABLE:\n${sql}`);
  a(/ADD (?:CONSTRAINT \S+ )?FOREIGN KEY/i.test(sql), "the deferred constraint is not a foreign key");
  const firstAlter = sql.indexOf("ALTER TABLE");
  a(sql.lastIndexOf("CREATE TABLE") < firstAlter, "an ALTER TABLE was emitted before the last CREATE TABLE");
});

/* ================= 4. what the diff reads ================= */

t("diffSchemas still sees a change after a round trip", () => {
  /* The diff is what the migration is built from. If an import changes a type
     that did not change, every re-imported schema reports spurious ALTERs —
     which is what the S1 defect would have done had anyone run it. */
  fresh();
  const before = API.parseSQLSchema(API.genSQL("postgres"));
  const after = API.parseSQLSchema(API.genSQL("postgres"));
  const d = API.diffSchemas(before, after);
  const text = JSON.stringify(d);
  a(!/alter|modify|change/i.test(text),
    `two imports of the same schema diff as changed: ${text.slice(0, 200)}`);
});

/* ================= 5. gaps the first sweep pass proved were not covered ====
   Each of these existed because a sabotage SURVIVED: the fixtures above could
   not tell the right implementation from the wrong one (rule 126). */

t("a saved document whose type is not lowercase still suppresses NOT NULL", () => {
  /* `parseSQLSchema` normalises, so nothing IMPORTED can have an odd-case
     type — but a document restored from cloud storage predates normType and
     can. Without this the guard could compare the raw type and no fixture
     would notice. */
  /* A NON-primary-key serial. The default document's serial is its primary
     key, and `!f.pk` already suppresses NOT NULL there — so with a PK fixture
     the two guards coincide and the type guard is untestable (rule 72). The
     sweep found exactly that. */
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"seq", t:"SERIAL", nn:true });
  const sql = API.genSQL("postgres");
  a(!/SERIAL NOT NULL/i.test(sql), `an odd-case serial gained a NOT NULL:\n${sql}`);
});

t("every table's PRIMARY KEY is emitted", () => {
  fresh();
  const sql = API.genSQL("postgres");
  eq((sql.match(/PRIMARY KEY/g) || []).length, 2, "one PRIMARY KEY per table");
  a(/PRIMARY KEY \("id"\)/.test(sql), "the primary key does not name its column");
});

t("a simple self-reference stays inline and needs no ALTER", () => {
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"manager_id", t:"int", fk:true });
  d.rels.push({ id:"r2", from:{ table:"t1", field:"f9" }, to:{ table:"t1", field:"f1" }, card:"N — 1", label:"" });
  const sql = API.genSQL("postgres");
  a(!/ALTER TABLE/.test(sql),
    `a self-reference was treated as a cycle — it is not one, and deferring it costs a statement for nothing:\n${sql}`);
  a(/FOREIGN KEY \("manager_id"\) REFERENCES "users"/.test(sql), "the self-reference is not emitted inline");
});

t("SQLite states a cycle it cannot express rather than emitting an ALTER", () => {
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"top_post", t:"int", fk:true });
  d.rels.push({ id:"r2", from:{ table:"t1", field:"f9" }, to:{ table:"t2", field:"f5" }, card:"N — 1", label:"" });
  const sql = API.genSQL("sqlite");
  a(!/ALTER TABLE/.test(sql),
    `SQLite was handed an ALTER TABLE — its ALTER supports only RENAME and ADD COLUMN, so this will not run:\n${sql}`);
  a(/-- unsupported:/.test(sql), "SQLite dropped the constraint with nothing saying so");
  a(/top_post/.test(sql), "the unenforced relationship is not named");
});

t("a cyclic schema keeps all its relationships across an import", () => {
  /* The deferred constraints live in ALTER TABLE, which the importer used to
     ignore entirely — so the diagram silently lost an edge and the next export
     was a different schema. */
  const d = fresh();
  d.tables[0].fields.push({ id:"f9", n:"top_post", t:"int", fk:true });
  d.rels.push({ id:"r2", from:{ table:"t1", field:"f9" }, to:{ table:"t2", field:"f5" }, card:"N — 1", label:"" });
  const before = API.get().rels.length;
  const back = API.parseSQLSchema(API.genSQL("postgres"));
  eq(back.rels.length, before, "a relationship was lost on import");
});

/* ================= the importer has to be reachable =================
   REPORTED FROM THE WALKTHROUGH: "how to import sql? i didn't find it?"

   `parseSQLSchema` is built, fixed in S2 and swept — and the only thing that
   opened it was the starter gallery, which `FCStarters.maybeShow()` displays
   ONLY when the document is genuinely empty. `newDoc()` seeds a users/posts
   document, so the canvas is never empty, so the gallery never appears, so the
   importer was unreachable for the entire life of the app. Rule 50 again, and
   the third time in this codebase that a working feature had no way in.

   The SQL dialog is where a person looking for a SQL round trip goes, and it
   was export-only. These are source-text pins — the dialog is DOM-bound and
   cannot be opened here (rule 7) — so what proves it FIRES is the walkthrough. */

t("the SQL dialog offers an import, not only an export", () => {
  a(/id="importSql"/.test(src),
    "the SQL dialog has no import control — parseSQLSchema is reachable only from the starter gallery, which never appears because newDoc() seeds a document");
  a(/\$\("#importSql"\)\.onclick/.test(src), "the import control is markup with no handler");
});

t("the import control opens the importer that actually exists", () => {
  const wire = /\$\("#importSql"\)\.onclick[^;]*;/.exec(src);
  a(wire, "no handler found for the import control");
  a(/fcOpenSQLImport/.test(wire[0]),
    `the import control does not call fcOpenSQLImport: ${wire[0]}`);
});

t("the importer is guarded, because the module it lives in can be absent", () => {
  const wire = /\$\("#importSql"\)\.onclick[^;]*;/.exec(src)[0];
  a(/window\.fcOpenSQLImport &&|if \(window\.fcOpenSQLImport\)/.test(wire),
    `fcOpenSQLImport is called unguarded — it is assigned by a later script and is undefined if that fails to load: ${wire}`);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
