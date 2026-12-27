/* S1 audit probe — kept because its findings are the whole of Schema's Wave 1
 * and a claim of "measured, not inferred" is worth nothing without the thing
 * that measured it. Run from the repo root:
 *
 *   node tools/probe-schema-roundtrip.mjs
 *
 * It lifts genSQL / parseSQLSchema / diffSchemas out of flowcraft-schema.html,
 * generates DDL from the default document, imports it back, generates again,
 * and EXECUTES both passes in Python's built-in sqlite3 — no dependency
 * needed. As of S1 pass 1 runs and pass 2 does not. It also checks whether
 * CREATE TABLE comes out in dependency order.
 *
 * This is a probe, not a suite: it prints findings rather than asserting them,
 * and it is not in run.sh. The suite that replaces it is Wave 1 item 4.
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
