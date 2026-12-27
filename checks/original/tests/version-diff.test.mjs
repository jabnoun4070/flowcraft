function diff(oldDoc,newDoc){
  const listOf=d=>!d?[]:(d.shapes||d.layers||d.screens||d.tables||[]);
  const idOf=e=>e.id;
  const labelOf=e=>String(e.text||e.name||"").split("\n")[0].slice(0,40)||("#"+idOf(e));
  const A=new Map(listOf(oldDoc).map(e=>[idOf(e),e]));
  const B=new Map(listOf(newDoc).map(e=>[idOf(e),e]));
  const added=[],removed=[],changed=[];
  for(const [id,el] of B) if(!A.has(id)) added.push(labelOf(el));
  for(const [id,el] of A) if(!B.has(id)) removed.push(labelOf(el));
  for(const [id,el] of B){ if(!A.has(id))continue; const a=A.get(id);
    const moved=a.x!==el.x||a.y!==el.y, resized=a.w!==el.w||a.h!==el.h;
    const retext=labelOf(a)!==labelOf(el), restyled=a.fill!==el.fill||a.stroke!==el.stroke;
    if(moved||resized||retext||restyled){
      const what=[retext&&"text",moved&&"moved",resized&&"resized",restyled&&"restyled"].filter(Boolean).join(", ");
      changed.push(`${labelOf(el)} — ${what}`);}}
  return {added,removed,changed,total:added.length+removed.length+changed.length};
}
let p=0,f=0;const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};

t("detects added",()=>{const d=diff({shapes:[{id:1,text:"A"}]},{shapes:[{id:1,text:"A"},{id:2,text:"B"}]});
  a(d.added.length===1&&d.added[0]==="B","got "+JSON.stringify(d.added));});
t("detects removed",()=>{const d=diff({shapes:[{id:1,text:"A"},{id:2,text:"B"}]},{shapes:[{id:1,text:"A"}]});
  a(d.removed[0]==="B","got "+JSON.stringify(d.removed));});
t("detects move",()=>{const d=diff({shapes:[{id:1,text:"A",x:0,y:0}]},{shapes:[{id:1,text:"A",x:50,y:0}]});
  a(d.changed[0].includes("moved"),"got "+d.changed[0]);});
t("detects rename",()=>{const d=diff({shapes:[{id:1,text:"Auth"}]},{shapes:[{id:1,text:"Identity"}]});
  a(d.changed[0].includes("text"),"got "+d.changed[0]);});
t("detects restyle",()=>{const d=diff({shapes:[{id:1,text:"A",fill:"#fff"}]},{shapes:[{id:1,text:"A",fill:"#f00"}]});
  a(d.changed[0].includes("restyled"),"got "+d.changed[0]);});
t("identical -> zero",()=>{const s={shapes:[{id:1,text:"A",x:0,y:0,w:10,h:10}]};
  a(diff(s,JSON.parse(JSON.stringify(s))).total===0,"should be 0");});
t("works on schema tables",()=>{const d=diff({tables:[{id:"t1",name:"users"}]},{tables:[{id:"t1",name:"users"},{id:"t2",name:"orders"}]});
  a(d.added[0]==="orders","got "+JSON.stringify(d.added));});
t("the real question: what moved out",()=>{
  const before={shapes:[{id:1,text:"Auth service",x:0},{id:2,text:"API",x:100}]};
  const after={shapes:[{id:2,text:"API",x:100}]};
  const d=diff(before,after);
  a(d.removed[0]==="Auth service","answers 'when did auth leave': "+JSON.stringify(d));});
console.log(`\n${p} passed, ${f} failed`);
