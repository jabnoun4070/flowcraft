/* Loads the REAL flowcraft-share.js rather than a hand-copied fixture.
   This test used to import '/tmp/txt.mjs', a scratch file produced by a
   harness that was never committed — so the suite failed on any clean
   checkout, and when it did run it tested a copy that could drift from the
   shipped source. flowcraft-share.js can't be imported directly under Node
   (it pulls in flowcraft-extras.js and assigns to `window`), so strip those
   two browser-only lines and import what's left. */
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../flowcraft-share.js", import.meta.url), "utf8")
  .replace(/^\s*import\s[^\n]*$/gm, "")
  .replace(/^\s*window\.[A-Za-z_$][\w$]*\s*=[^\n]*$/gm, "");
const M = (await import("data:text/javascript;base64," +
  Buffer.from(src).toString("base64"))).FCShareOut;
let g;
M._graph = () => g;
let p=0,f=0;
const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,"->",e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};

t("mermaid basic", ()=>{
  g={nodes:[{id:1,label:"Start"},{id:2,label:"End"}],edges:[{from:1,to:2,label:"go"}]};
  const out=M.toMermaid();
  a(out.startsWith("flowchart TD"),"header");
  a(out.includes('Start["Start"]'),"node: "+out);
  a(out.includes("-->|go|"),"labelled edge");
});
t("mermaid sanitises bad ids", ()=>{
  g={nodes:[{id:1,label:"my node!! (v2)"},{id:2,label:"123numeric"}],edges:[]};
  const out=M.toMermaid();
  const idLine=out.match(/^    (\S+)\[/m)[1]; a(/^[A-Za-z_]\w*$/.test(idLine),"id is valid mermaid: "+idLine);
  a(/\n    n?\w+\["/.test(out),"valid ids");
});
t("mermaid dedupes colliding ids", ()=>{
  g={nodes:[{id:1,label:"API"},{id:2,label:"API"}],edges:[{from:1,to:2}]};
  const out=M.toMermaid();
  const ids=[...out.matchAll(/^    (\w+)\[/gm)].map(m=>m[1]);
  a(new Set(ids).size===ids.length,"unique ids: "+ids);
});
t("mermaid escapes quotes/newlines", ()=>{
  g={nodes:[{id:1,label:'say "hi"\nline2'}],edges:[]};
  const out=M.toMermaid();
  a(!out.includes('"say "hi""'),"quotes handled");
  a(out.includes("<br/>"),"newline -> br");
});
t("mermaid drops dangling edges", ()=>{
  g={nodes:[{id:1,label:"A"}],edges:[{from:1,to:99}]};
  const out=M.toMermaid();
  a(!out.includes("-->"),"no edge to missing node: "+out);
});
t("dot basic + escaping", ()=>{
  g={nodes:[{id:1,label:'A "quoted"'},{id:2,label:"B"}],edges:[{from:1,to:2,label:"x"}]};
  const out=M.toDOT();
  a(out.startsWith("digraph G {"),"header");
  a(out.trim().endsWith("}"),"closed");
  a(out.includes('\\"quoted\\"'),"escaped: "+out);
  a(out.includes("->"),"edge");
});
t("empty graph -> null", ()=>{
  g={nodes:[],edges:[]};
  a(M.toMermaid()===null && M.toDOT()===null,"null for empty");
});
console.log(`\n${p} passed, ${f} failed`);
