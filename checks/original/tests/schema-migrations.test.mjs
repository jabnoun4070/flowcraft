function diffSchemas(oldDoc, newDoc, dialect){
  const q = n => dialect==="mysql" ? "`"+n+"`" : `"${n}"`;
  const typeMap = t => {
    if (t==="serial") return dialect==="postgres" ? "SERIAL" : dialect==="mysql" ? "INT AUTO_INCREMENT" : "INTEGER";
    if (t==="uuid" && dialect!=="postgres") return "CHAR(36)";
    if (t==="json" && dialect==="sqlite") return "TEXT";
    return String(t||"text").toUpperCase();
  };
  const byId = list => new Map((list||[]).map(t=>[t.id,t]));
  const A = byId(oldDoc?.tables), B = byId(newDoc?.tables);
  const up = [], down = [], notes = [];

  // Dropped tables
  for (const [id,t] of A) if (!B.has(id)){
    up.push(`DROP TABLE IF EXISTS ${q(t.name)};`);
    down.push(`-- recreate ${t.name} (definition lost on drop)`);
  }
  // New tables
  for (const [id,t] of B) if (!A.has(id)){
    const cols = (t.fields||[]).map(f=>{
      let l = `  ${q(f.n)} ${typeMap(f.t)}`;
      if (f.pk) l += " PRIMARY KEY";
      if (f.nn && !f.pk) l += " NOT NULL";
      if (f.uq && !f.pk) l += " UNIQUE";
      return l;
    }).join(",\n");
    up.push(`CREATE TABLE ${q(t.name)} (\n${cols}\n);`);
    down.push(`DROP TABLE IF EXISTS ${q(t.name)};`);
  }
  // Changed tables
  for (const [id,tb] of B){
    const ta = A.get(id);
    if (!ta) continue;
    if (ta.name !== tb.name){
      up.push(dialect==="sqlite"
        ? `ALTER TABLE ${q(ta.name)} RENAME TO ${q(tb.name)};`
        : `ALTER TABLE ${q(ta.name)} RENAME TO ${q(tb.name)};`);
      down.push(`ALTER TABLE ${q(tb.name)} RENAME TO ${q(ta.name)};`);
    }
    const fa = new Map((ta.fields||[]).map(f=>[f.id,f]));
    const fb = new Map((tb.fields||[]).map(f=>[f.id,f]));
    for (const [fid,f] of fb) if (!fa.has(fid)){
      const nn = f.nn ? " NOT NULL" : "";
      up.push(`ALTER TABLE ${q(tb.name)} ADD COLUMN ${q(f.n)} ${typeMap(f.t)}${nn};`);
      if (f.nn) notes.push(`${tb.name}.${f.n} is NOT NULL — existing rows need a default or backfill.`);
      down.push(`ALTER TABLE ${q(tb.name)} DROP COLUMN ${q(f.n)};`);
    }
    for (const [fid,f] of fa) if (!fb.has(fid)){
      up.push(`ALTER TABLE ${q(tb.name)} DROP COLUMN ${q(f.n)};`);
      down.push(`ALTER TABLE ${q(tb.name)} ADD COLUMN ${q(f.n)} ${typeMap(f.t)};`);
      notes.push(`Dropping ${tb.name}.${f.n} destroys its data.`);
    }
    for (const [fid,f] of fb){
      const o = fa.get(fid); if (!o) continue;
      if (o.n !== f.n){
        up.push(`ALTER TABLE ${q(tb.name)} RENAME COLUMN ${q(o.n)} TO ${q(f.n)};`);
        down.push(`ALTER TABLE ${q(tb.name)} RENAME COLUMN ${q(f.n)} TO ${q(o.n)};`);
      }
      if (o.t !== f.t){
        up.push(dialect==="postgres"
          ? `ALTER TABLE ${q(tb.name)} ALTER COLUMN ${q(f.n)} TYPE ${typeMap(f.t)};`
          : `ALTER TABLE ${q(tb.name)} MODIFY ${q(f.n)} ${typeMap(f.t)};`);
        down.push(dialect==="postgres"
          ? `ALTER TABLE ${q(tb.name)} ALTER COLUMN ${q(f.n)} TYPE ${typeMap(o.t)};`
          : `ALTER TABLE ${q(tb.name)} MODIFY ${q(f.n)} ${typeMap(o.t)};`);
        notes.push(`${tb.name}.${f.n} changes type ${o.t} → ${f.t}; check the cast.`);
      }
      if (!o.nn && f.nn){
        up.push(dialect==="postgres"
          ? `ALTER TABLE ${q(tb.name)} ALTER COLUMN ${q(f.n)} SET NOT NULL;`
          : `-- set ${f.n} NOT NULL (dialect-specific)`);
        down.push(dialect==="postgres"
          ? `ALTER TABLE ${q(tb.name)} ALTER COLUMN ${q(f.n)} DROP NOT NULL;` : "");
      }
      if (o.nn && !f.nn && dialect==="postgres"){
        up.push(`ALTER TABLE ${q(tb.name)} ALTER COLUMN ${q(f.n)} DROP NOT NULL;`);
        down.push(`ALTER TABLE ${q(tb.name)} ALTER COLUMN ${q(f.n)} SET NOT NULL;`);
      }
    }
  }
  return { up, down: down.filter(Boolean).reverse(), notes: [...new Set(notes)] };
}


let p=0,f=0;const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,"->",e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};
const T=(id,name,fields)=>({id,name,fields});
const F=(id,n,t,x={})=>({id,n,t,...x});

t("add column",()=>{
  const A={tables:[T("t1","users",[F("f1","id","uuid",{pk:1})])]};
  const B={tables:[T("t1","users",[F("f1","id","uuid",{pk:1}),F("f2","email","text")])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.up.some(x=>x.includes("ADD COLUMN")&&x.includes("email")),"up: "+d.up.join(" | "));
  a(d.down.some(x=>x.includes("DROP COLUMN")),"down present");
});
t("drop column warns about data loss",()=>{
  const A={tables:[T("t1","u",[F("f1","id","uuid"),F("f2","old","text")])]};
  const B={tables:[T("t1","u",[F("f1","id","uuid")])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.up.some(x=>x.includes("DROP COLUMN")),"drop");
  a(d.notes.some(n=>n.includes("destroys")),"warned: "+d.notes);
});
t("rename column not drop+add",()=>{
  const A={tables:[T("t1","u",[F("f1","email","text")])]};
  const B={tables:[T("t1","u",[F("f1","email_address","text")])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.up.some(x=>x.includes("RENAME COLUMN")),"rename: "+d.up.join("|"));
  a(!d.up.some(x=>x.includes("DROP COLUMN")),"no destructive drop");
});
t("type change warns",()=>{
  const A={tables:[T("t1","u",[F("f1","n","int")])]};
  const B={tables:[T("t1","u",[F("f1","n","bigint")])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.up.some(x=>x.includes("TYPE BIGINT")),"alter type: "+d.up);
  a(d.notes.some(n=>n.includes("cast")),"cast warning");
});
t("NOT NULL on existing table warns backfill",()=>{
  const A={tables:[T("t1","u",[F("f1","id","uuid")])]};
  const B={tables:[T("t1","u",[F("f1","id","uuid"),F("f2","x","text",{nn:1})])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.notes.some(n=>n.includes("backfill")),"backfill note: "+d.notes);
});
t("new table -> CREATE",()=>{
  const d=diffSchemas({tables:[]},{tables:[T("t9","orders",[F("f1","id","serial",{pk:1})])]},"postgres");
  a(d.up[0].startsWith("CREATE TABLE"),"create: "+d.up[0]);
  a(d.down.some(x=>x.includes("DROP TABLE")),"rollback drops");
});
t("table rename",()=>{
  const A={tables:[T("t1","user",[])]}, B={tables:[T("t1","users",[])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.up.some(x=>x.includes("RENAME TO")),"rename table");
});
t("no changes -> empty",()=>{
  const S={tables:[T("t1","u",[F("f1","id","uuid")])]};
  a(diffSchemas(S,JSON.parse(JSON.stringify(S)),"postgres").up.length===0,"clean");
});
t("mysql dialect uses backticks",()=>{
  const d=diffSchemas({tables:[]},{tables:[T("t1","u",[F("f1","id","serial",{pk:1})])]},"mysql");
  a(d.up[0].includes(String.fromCharCode(96)),"backticks");
  a(d.up[0].includes("AUTO_INCREMENT"),"mysql serial");
});
t("down is reverse order",()=>{
  const A={tables:[T("t1","u",[F("f1","id","uuid")])]};
  const B={tables:[T("t1","u",[F("f1","id","uuid"),F("f2","a","text"),F("f3","b","text")])]};
  const d=diffSchemas(A,B,"postgres");
  a(d.down.length===2,"two rollbacks");
  a(d.down[0].includes("b"),"reversed: "+d.down.join("|"));
});
console.log(`
${p} passed, ${f} failed`);
