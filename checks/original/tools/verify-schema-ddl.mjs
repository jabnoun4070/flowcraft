#!/usr/bin/env node
/* Verify that Schema's generated DDL RUNS. BACKLOG-SCHEMA Wave 1 item 5.
 *
 * Every assertion about `genSQL` is otherwise made by reading the emitted
 * text, and that is exactly how S1's two defects survived: the DDL looked
 * right and would not execute (rule 133). This generates from a document,
 * executes it, imports the result back, generates again, and executes THAT —
 * so a lossy round trip fails here even when both passes read plausibly.
 *
 * Uses Python's built-in `sqlite3` — no dependency to install, so unlike
 * Data's `verify-codegen.mjs` there is nothing this can skip. It is still kept
 * out of `run.sh`: it shells out to Python, and the suite should not.
 *
 *   node tools/verify-schema-ddl.mjs
 */
import {readFileSync} from "node:fs";
const src=readFileSync(new URL("../flowcraft-schema.html", import.meta.url),"utf8");
const g=(n)=>{const i=src.indexOf("\nfunction "+n+"(");let j=i+10+n.length,pd=0;
 while(j<src.length){if(src[j]==="(")pd++;else if(src[j]===")"){pd--;if(!pd){j++;break;}}j++;}
 while(src[j]!=="{")j++;let d=0;
 while(j<src.length){if(src[j]==="{")d++;else if(src[j]==="}"){d--;if(!d)break;}j++;}
 return src.slice(i,j+1);};
const gc=(n)=>{const k=src.indexOf("\nconst "+n+" = ");let d=0,j=k+1;
 while(j<src.length){const c=src[j];if("{([".includes(c))d++;else if("})]".includes(c))d--;else if(c===";"&&d===0)break;j++;}
 return src.slice(k,j+1);};
const API=new Function(`let doc=null;`+gc("tblById")+gc("fldById")+gc("normType")+g("tableOrder")+g("deferredSafe")+g("newDoc")+g("seedRels")+g("genSQL")+g("parseSQLSchema")+g("diffSchemas")+`
return {set(d){doc=d;},normType,tableOrder,newDoc,seedRels,genSQL,parseSQLSchema,diffSchemas,get(){return doc;}};`)();
const d=API.newDoc(); API.set(d); API.seedRels(d);
console.log("=== genSQL(postgres) on the DEFAULT doc ===");
const sql=API.genSQL("postgres"); console.log(sql);
console.log("=== round trip: parseSQLSchema(genSQL(x)) -> genSQL again ===");
const back=API.parseSQLSchema(sql);
console.log("parsed tables:", back && back.tables ? back.tables.map(t=>t.name+"("+t.fields.length+")").join(" ") : JSON.stringify(back).slice(0,200));
console.log("parsed rels:", back && back.rels ? back.rels.length : "n/a", "| original rels:", API.get().rels.length);
if (back && back.tables){ API.set(back); const sql2=API.genSQL("postgres");
  console.log("STABLE?", sql.replace(/--.*\n/,"")===sql2.replace(/--.*\n/,"") ? "yes" : "NO — the round trip is lossy");
  if (sql.replace(/--.*\n/,"")!==sql2.replace(/--.*\n/,"")) console.log("--- second pass ---\n"+sql2);
}
console.log("\n=== does the output EXECUTE? (sqlite) ===");
import {execFileSync} from "node:child_process";
import {writeFileSync} from "node:fs";
const d2=API.newDoc(); API.seedRels(d2); API.set(d2);
const run=(sql,label)=>{ writeFileSync("/tmp/s.sql",sql.replace(/SERIAL/g,"INTEGER"));
  try{ execFileSync("python3",["-c",`import sqlite3;c=sqlite3.connect(":memory:");c.executescript(open("/tmp/s.sql").read())`],{stdio:"pipe"});
       console.log("  OK   "+label);}catch(e){console.log("  FAIL "+label+": "+String(e.stderr).trim().split("\n").pop());}};
run(API.genSQL("sqlite"),"pass 1 (from the canvas)");
const p=API.parseSQLSchema(API.genSQL("sqlite")); API.set(p);
run(API.genSQL("sqlite"),"pass 2 (after one SQL import round trip)");
console.log("\n=== forward reference: posts defined BEFORE users ===");
const d3=API.newDoc(); API.seedRels(d3); d3.tables.reverse(); API.set(d3);
const fs2=API.genSQL("postgres");
console.log("  first CREATE is:", /CREATE TABLE "(\w+)"/.exec(fs2)[1], "| the FK it declares points at a table defined later:",
  /REFERENCES "users"/.test(fs2.slice(0, fs2.indexOf('CREATE TABLE "users"'))) ? "YES — this will not run on Postgres or MySQL" : "no");

/* ---- the gate proper: every dialect, both passes, executed ---- */
let bad = 0, ran = 0, notExecuted = 0;
const sqlite = (sql, label) => {
  ran++;
  /* SQLite is the only engine available without a dependency, so the other
     dialects' spellings are translated just enough to parse. That checks
     STRUCTURE — ordering, matched parens, no doubled keywords — not that the
     DDL is valid Postgres. Said plainly rather than implied. */
  let portable = sql.replace(/`/g, '"').replace(/\bSERIAL\b/g, "INTEGER")
    .replace(/\bINT AUTO_INCREMENT\b/g, "INTEGER").replace(/\bAUTO_INCREMENT\b/g, "");
  /* `ALTER TABLE ... ADD FOREIGN KEY` is valid Postgres and MySQL and SQLite
     cannot run it at all — its ALTER supports only RENAME and ADD COLUMN. Held
     out and NAMED rather than counted as a failure: a gate that cries wolf on
     correct output is a gate people learn to ignore. */
  const held = (portable.match(/^ALTER TABLE .*$/gm) || []).length;
  if (held) portable = portable.replace(/^ALTER TABLE .*$/gm, "");
  if (held) notExecuted += held;
  writeFileSync("/tmp/vs.sql", portable);
  try {
    execFileSync("python3", ["-c",
      `import sqlite3;c=sqlite3.connect(":memory:");c.executescript(open("/tmp/vs.sql").read())`],
      { stdio: "pipe" });
    console.log(`  ok   ${label}${held ? ` (${held} ALTER statement${held===1?"":"s"} held out — SQLite cannot run them)` : ""}`);
  } catch (e) {
    bad++;
    console.log("  FAIL " + label + ": " + String(e.stderr).trim().split("\n").pop());
  }
};

const cases = {
  "default document": () => { const d = API.newDoc(); API.seedRels(d); return d; },
  "referencing table defined first": () => {
    const d = API.newDoc(); API.seedRels(d); d.tables.reverse(); return d;
  },
  "self-reference": () => {
    const d = API.newDoc(); API.seedRels(d);
    d.tables[0].fields.push({ id:"f9", n:"manager_id", t:"int", fk:true });
    d.rels.push({ id:"r2", from:{table:"t1",field:"f9"}, to:{table:"t1",field:"f1"}, card:"N — 1", label:"" });
    return d;
  },
  "mutual foreign keys (a cycle)": () => {
    const d = API.newDoc(); API.seedRels(d);
    d.tables[0].fields.push({ id:"f9", n:"top_post", t:"int", fk:true });
    d.rels.push({ id:"r2", from:{table:"t1",field:"f9"}, to:{table:"t2",field:"f5"}, card:"N — 1", label:"" });
    return d;
  },
};

console.log("\n=== every dialect, both passes, executed ===");
for (const [name, make] of Object.entries(cases)) {
  for (const dialect of ["postgres", "mysql", "sqlite"]) {
    API.set(make());
    const one = API.genSQL(dialect);
    sqlite(one, `${dialect} · ${name} · pass 1`);
    const back = API.parseSQLSchema(one);
    if (!back || !back.tables) { bad++; ran++; console.log(`  FAIL ${dialect} · ${name} · import returned nothing`); continue; }
    API.set(back);
    sqlite(API.genSQL(dialect), `${dialect} · ${name} · pass 2 (after import)`);
  }
}
console.log(`\n${ran - bad}/${ran} generated schemas executed`);
if (notExecuted) console.log(`NOT CHECKED: ${notExecuted} ALTER TABLE statement(s) — valid Postgres/MySQL, unrunnable in SQLite. A held-out line is not a passing line.`);
process.exit(bad ? 1 : 0);
