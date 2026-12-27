function parseSQLSchema(sql){
  const tables = [], rels = [];
  let tid = 0, fid = 0;
  const byName = new Map();

  // Strip comments and normalise whitespace, but keep statement breaks.
  const clean = sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ")
    .replace(/\s+/g, " ");

  // Grab each CREATE TABLE ( ... ) by tracking paren depth.
  const re = /create\s+table\s+(?:if\s+not\s+exists\s+)?([`"\[\]\w.]+)\s*\(/gi;
  let m;
  while ((m = re.exec(clean))){
    const rawName = m[1].replace(/[`"\[\]]/g, "");
    const name = rawName.split(".").pop();
    let i = m.index + m[0].length, depth = 1, start = i;
    while (i < clean.length && depth > 0){
      if (clean[i] === "(") depth++;
      else if (clean[i] === ")") depth--;
      i++;
    }
    const body = clean.slice(start, i - 1);

    // Split on commas at depth 0 so numeric(10,2) stays intact.
    const parts = []; let buf = "", d = 0;
    for (const ch of body){
      if (ch === "(") d++;
      if (ch === ")") d--;
      if (ch === "," && d === 0){ parts.push(buf); buf = ""; continue; }
      buf += ch;
    }
    if (buf.trim()) parts.push(buf);

    const t = { id: "t" + (++tid), name, x: 0, y: 0, fields: [] };
    const pkCols = new Set();
    const fks = [];

    for (const raw of parts){
      const p = raw.trim();
      if (!p) continue;
      const low = p.toLowerCase();

      // table-level constraints
      let cm;
      if ((cm = low.match(/^(?:constraint\s+\S+\s+)?primary\s+key\s*\(([^)]+)\)/))){
        cm[1].split(",").forEach(c => pkCols.add(c.trim().replace(/[`"\[\]]/g,"")));
        continue;
      }
      if ((cm = low.match(/^(?:constraint\s+\S+\s+)?foreign\s+key\s*\(([^)]+)\)\s*references\s+([`"\[\]\w.]+)\s*(?:\(([^)]+)\))?/))){
        fks.push({ col: cm[1].trim().replace(/[`"\[\]]/g,""),
                   refTable: cm[2].replace(/[`"\[\]]/g,"").split(".").pop(),
                   refCol: (cm[3]||"id").trim().replace(/[`"\[\]]/g,"") });
        continue;
      }
      if (/^(unique|check|key|index|constraint)\b/.test(low)) continue;

      // column definition
      const cm2 = p.match(/^([`"\[\]\w]+)\s+([\w]+(?:\s*\([^)]*\))?(?:\s+\w+)?)/);
      if (!cm2) continue;
      const col = cm2[1].replace(/[`"\[\]]/g,"");
      let type = cm2[2].trim().replace(/\s+/g," ");
      const f = { id: "f" + (++fid), n: col, t: type };
      if (/\bnot\s+null\b/i.test(p)) f.nn = true;
      if (/\bunique\b/i.test(p)) f.uq = true;
      if (/\bprimary\s+key\b/i.test(p)){ f.pk = true; f.nn = true; }
      const ref = p.match(/references\s+([`"\[\]\w.]+)\s*(?:\(([^)]+)\))?/i);
      if (ref){
        f.fk = true;
        fks.push({ col, refTable: ref[1].replace(/[`"\[\]]/g,"").split(".").pop(),
                   refCol: (ref[2]||"id").trim().replace(/[`"\[\]]/g,"") });
      }
      t.fields.push(f);
    }

    t.fields.forEach(f => { if (pkCols.has(f.n)){ f.pk = true; f.nn = true; } });
    t._fks = fks;
    tables.push(t);
    byName.set(name.toLowerCase(), t);
  }

  // Resolve foreign keys into relationships now that every table exists.
  for (const t of tables){
    for (const fk of (t._fks || [])){
      const target = byName.get(fk.refTable.toLowerCase());
      if (!target) continue;
      const from = t.fields.find(f => f.n === fk.col);
      const to = target.fields.find(f => f.n === fk.refCol) || target.fields.find(f => f.pk);
      if (!from || !to) continue;
      from.fk = true;
      rels.push({ id: "r" + rels.length, from:{ table:t.id, field:from.id },
                  to:{ table:target.id, field:to.id }, card:"N — 1", label:"" });
    }
    delete t._fks;
  }

  // Simple grid layout; the user can rearrange.
  tables.forEach((t, i) => { t.x = 60 + (i % 4) * 320; t.y = 60 + Math.floor(i / 4) * 320; });
  return { tables, rels };
}



let pass=0,fail=0;
const t=(n,f)=>{try{f();console.log("PASS",n);pass++}catch(e){console.log("FAIL",n,"->",e.message);fail++}};
const a=(c,m)=>{if(!c)throw new Error(m)};

t("basic postgres schema", ()=>{
  const r=parseSQLSchema(`
    create table users (
      id uuid primary key default gen_random_uuid(),
      email varchar(255) not null unique,
      created_at timestamptz not null default now()
    );
    create table posts (
      id uuid primary key,
      author_id uuid not null references users(id),
      title text not null
    );`);
  a(r.tables.length===2,"2 tables, got "+r.tables.length);
  a(r.tables[0].name==="users","name: "+r.tables[0].name);
  a(r.tables[0].fields.length===3,"3 fields, got "+r.tables[0].fields.length);
  a(r.tables[0].fields[0].pk===true,"pk detected");
  a(r.tables[0].fields[1].uq===true,"unique detected");
  a(r.tables[0].fields[1].nn===true,"not null detected");
  a(r.rels.length===1,"1 relationship, got "+r.rels.length);
});
t("numeric(10,2) not split on inner comma", ()=>{
  const r=parseSQLSchema(`create table t (id serial primary key, total numeric(10,2) not null, qty integer);`);
  a(r.tables[0].fields.length===3,"3 fields, got "+r.tables[0].fields.length+" -> "+JSON.stringify(r.tables[0].fields.map(f=>f.n)));
  const tot=r.tables[0].fields.find(f=>f.n==="total");
  a(tot.t.includes("numeric(10,2)"),"type kept: "+tot.t);
});
t("table-level PRIMARY KEY + FOREIGN KEY", ()=>{
  const r=parseSQLSchema(`
    create table a (id int, name text, primary key (id));
    create table b (
      a_id int not null,
      note text,
      constraint fk_a foreign key (a_id) references a (id)
    );`);
  a(r.tables[0].fields.find(f=>f.n==="id").pk===true,"table-level pk applied");
  a(r.rels.length===1,"fk relationship, got "+r.rels.length);
  a(r.tables[1].fields.find(f=>f.n==="a_id").fk===true,"fk flag set");
});
t("composite primary key", ()=>{
  const r=parseSQLSchema(`create table m (org_id uuid, user_id uuid, role text, primary key (org_id, user_id));`);
  const pks=r.tables[0].fields.filter(f=>f.pk);
  a(pks.length===2,"2 pk cols, got "+pks.length);
});
t("mysql backticks + IF NOT EXISTS", ()=>{
  const r=parseSQLSchema("create table if not exists `orders` (`id` int not null auto_increment primary key, `total` decimal(8,2));");
  a(r.tables.length===1,"parsed");
  a(r.tables[0].name==="orders","backticks stripped: "+r.tables[0].name);
  a(r.tables[0].fields.length===2,"2 fields, got "+r.tables[0].fields.length);
});
t("schema-qualified names", ()=>{
  const r=parseSQLSchema(`create table public.projects (id uuid primary key, owner uuid references auth.users(id));`);
  a(r.tables[0].name==="projects","schema stripped: "+r.tables[0].name);
});
t("comments stripped", ()=>{
  const r=parseSQLSchema(`
    -- this is a comment
    create table t ( /* inline */ id serial primary key, name text ); -- trailing`);
  a(r.tables[0].fields.length===2,"2 fields, got "+r.tables[0].fields.length);
});
t("ignores non-column constraints", ()=>{
  const r=parseSQLSchema(`create table t (id int primary key, e text, unique (e), check (id > 0));`);
  a(r.tables[0].fields.length===2,"only real columns, got "+r.tables[0].fields.map(f=>f.n));
});
t("empty / garbage input safe", ()=>{
  a(parseSQLSchema("").tables.length===0,"empty");
  a(parseSQLSchema("hello world").tables.length===0,"garbage");
});
t("fk to missing table doesn't crash", ()=>{
  const r=parseSQLSchema(`create table b (a_id int references nonexistent(id));`);
  a(r.tables.length===1 && r.rels.length===0,"no dangling rel");
});
t("grid layout assigned", ()=>{
  const r=parseSQLSchema(Array.from({length:6},(_,i)=>`create table t${i} (id int primary key);`).join("\n"));
  a(r.tables.length===6,"6 tables");
  a(r.tables.every(t=>typeof t.x==="number"&&typeof t.y==="number"),"coords set");
  a(r.tables[4].y>r.tables[0].y,"wraps to second row");
});
console.log(`\n${pass} passed, ${fail} failed`);
