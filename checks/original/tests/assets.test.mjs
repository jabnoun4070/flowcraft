const dataUrlBytes = u => { if(typeof u!=="string"||!u.startsWith("data:"))return 0;
  const i=u.indexOf(","); if(i<0)return 0; return Math.floor((u.length-i-1)*0.75); };
function findEmbedded(doc){
  const out=[]; const walk=o=>{ if(!o||typeof o!=="object")return;
    for(const k of Object.keys(o)){ const v=o[k];
      if(typeof v==="string"&&v.startsWith("data:image/")&&v.length>2048)
        out.push({get:()=>o[k],set:nv=>{o[k]=nv},bytes:dataUrlBytes(v)});
      else if(v&&typeof v==="object") walk(v); } };
  walk(doc); return out; }
const big = "data:image/png;base64," + "A".repeat(4000);
let p=0,f=0;const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};

t("finds nested images",()=>{
  const d={pages:[{state:{shapes:[{href:big},{href:"https://cdn/x.png"}]}}]};
  a(findEmbedded(d).length===1,"only the data URL");
});
t("finds in poster layers",()=>{
  const d={layers:[{props:{img:big}},{props:{img:big}}]};
  a(findEmbedded(d).length===2,"both");
});
t("ignores small data URLs (icons)",()=>{
  const d={icon:"data:image/svg+xml;base64,"+"A".repeat(100)};
  a(findEmbedded(d).length===0,"skips tiny");
});
t("ignores http urls",()=>{
  a(findEmbedded({href:"https://storage/x.png"}).length===0,"skips remote");
});
t("setter rewrites in place",()=>{
  const d={layers:[{props:{img:big}}]};
  findEmbedded(d)[0].set("https://cdn/moved.png");
  a(d.layers[0].props.img==="https://cdn/moved.png","rewritten: "+d.layers[0].props.img);
});
t("byte estimate ~ right",()=>{
  const kb100="data:image/png;base64,"+"A".repeat(136534);
  const est=dataUrlBytes(kb100);
  a(Math.abs(est-102400)<2000,"~100KB, got "+est);
});
t("survives cycles-free deep nesting",()=>{
  let d={a:{b:{c:{d:{e:{img:big}}}}}};
  a(findEmbedded(d).length===1,"deep find");
});
t("empty doc safe",()=>{ a(findEmbedded({}).length===0 && findEmbedded(null).length===0,"no crash"); });
console.log(`\n${p} passed, ${f} failed`);
