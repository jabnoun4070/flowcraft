/* Environment matrix: every page, loaded the four ways a user can reach it.

     served-online   http server, network up   — modules load, Supabase reachable
     served-offline  http server, network down — modules load, fetch fails
     file-online     file:// or content://     — external scripts BLOCKED
     file-offline    both of the above

   The distinctions that matter are whether external <script src> loads and
   whether fetch works. Both have broken this project in ways that unit tests
   and `node --check` could not see. */
import { readFileSync, existsSync } from "node:fs";
const D = decodeURIComponent(new URL("../", import.meta.url).pathname);

/* Four environments a user can realistically be in:
     served-online   : http server, network up  (modules load, Supabase reachable)
     served-offline  : http server, network down (modules load, fetch fails)
     file-online     : file:// or content://    (external scripts BLOCKED)
     file-offline    : file:// with no network  (both)
   The distinction that matters: external <script> loading, and fetch. */
const ENVS = [
  { id:"served-online",  externals:true,  net:true  },
  { id:"served-offline", externals:true,  net:false },
  { id:"file-online",    externals:false, net:true  },
  { id:"file-offline",   externals:false, net:false },
];

const PAGES = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
               "flowcraft-schema.html","flowcraft-data.html","flowcraft-hub.html","login.html"];

/* Containers each page must fill for the UI to be usable. */
const MUST_FILL = {
  "flowcraft-pro.html":    ["#library"],
  "flowcraft-poster.html": ["#shapePal","#iconPal","#emojiPal"],
  "flowcraft-proto.html":  ["#shapePal","#iconPal","#emojiPal"],
  "flowcraft-schema.html": [],
  "flowcraft-data.html":   [],
  "flowcraft-hub.html":    ["#toolGrid","#exGrid"],
  "login.html":            [],
};

function makeDom(env, filled, order){
  const el = (id) => new Proxy({ _id:id, style:{}, dataset:{}, children:[], value:"",
    classList:{add(){},remove(){},toggle(){},contains(){return false}},
    appendChild(c){return c}, removeChild(){}, remove(){}, insertAdjacentHTML(p,h){
      if(id){ filled[id]=(filled[id]||0)+String(h).length; order.push(id); } },
    setAttribute(){}, getAttribute(){return null}, removeAttribute(){},
    addEventListener(){}, removeEventListener(){}, dispatchEvent(){return true},
    querySelector(s){return el(s)}, querySelectorAll(){return []},
    getBoundingClientRect(){return{left:0,top:0,width:800,height:600,right:800,bottom:600}},
    focus(){},blur(){},click(){},closest(){return null},select(){},showModal(){},close(){},
    getContext(){return{drawImage(){},fillRect(){},measureText(){return{width:10}},
      clearRect(){},save(){},restore(){},translate(){},scale(){},beginPath(){},
      moveTo(){},lineTo(){},stroke(){},fill(){},arc(){}}},
    toBlob(cb){cb&&cb({})}, toDataURL(){return "data:,"},
  },{ get(t,k){ if(k in t) return t[k];
        if(typeof k==="string" && k.startsWith("on")) return null;
        return undefined; },
      set(t,k,v){ if(k==="innerHTML"&&t._id){ filled[t._id]=String(v).length; order.push(t._id); }
        t[k]=v; return true; } });

  const doc = { documentElement:el(), body:el(), head:el(),
    createElement:()=>el(), createElementNS:()=>el(), createTextNode:()=>el(),
    createDocumentFragment:()=>el(),
    querySelector:(s)=>el(s), querySelectorAll:()=>[], getElementById:(s)=>el("#"+s),
    getElementsByClassName:()=>[], addEventListener(){}, removeEventListener(){},
    execCommand:()=>true, hasFocus:()=>true, fonts:{add(){},ready:Promise.resolve()},
    readyState:"complete", cookie:"", title:"", referrer:"" };

  const netFail = () => Promise.reject(new Error("offline"));
  const win = {
    document:doc,
    location:{ href: env.externals ? "http://localhost/x.html" : "file:///x.html",
               protocol: env.externals ? "http:" : "file:",
               search:"", hash:"", origin: env.externals ? "http://localhost" : "null" },
    navigator:{ userAgent:"node", onLine:env.net, platform:"Linux",
      clipboard:{ writeText: env.net ? async()=>{} : netFail } },
    localStorage:{ getItem:()=>null, setItem(){}, removeItem(){}, clear(){} },
    sessionStorage:{ getItem:()=>null, setItem(){}, removeItem(){} },
    matchMedia:()=>({matches:false,addEventListener(){},addListener(){}}),
    addEventListener(){}, removeEventListener(){},
    requestAnimationFrame:(f)=>{ return 1; }, cancelAnimationFrame(){},
    setTimeout:(f,ms)=>globalThis.setTimeout(()=>{ try{ typeof f==="function"&&f(); }catch(e){} }, Math.min(ms||0,3)),
    clearTimeout(){}, setInterval:()=>1, clearInterval(){},
    getComputedStyle:()=>({getPropertyValue:()=>""}),
    devicePixelRatio:1, innerWidth:1280, innerHeight:800,
    isSecureContext: env.externals, scrollTo(){},
    alert(){}, confirm:()=>true, prompt:()=>"",
    // IndexedDB: present but never settles, the blocked-by-another-tab case.
    indexedDB:{ open(){ const r={ addEventListener(){}, onsuccess:null, onerror:null,
      onupgradeneeded:null, result:{ objectStoreNames:{contains:()=>true},
      transaction:()=>({ objectStore:()=>({ get:()=>({}), getAll:()=>({}), put:()=>({}) }) }),
      close(){} } }; return r; } },
    performance:{now:()=>0}, crypto:{randomUUID:()=>"x",getRandomValues:a=>a},
    URL:globalThis.URL, Blob:class{constructor(){this.size=0}},
    FileReader:class{readAsText(){}readAsDataURL(){}},
    Image:class{set src(v){}},
    DOMParser:class{parseFromString(){return{documentElement:el(),querySelectorAll:()=>[]}}},
    fetch: env.net ? async()=>({ok:true,json:async()=>({}),text:async()=>""}) : netFail,
  };
  win.window=win; win.self=win; win.globalThis=win; win.top=win; win.parent=win;
  return win;
}

const results = [];
for (const env of ENVS){
  for (const page of PAGES){
    const src = readFileSync(D+page,"utf8");
    const filled = {}, order = [];
    const win = makeDom(env, filled, order);
    let acc = "", loadErr = null;
    for (const m of src.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)){
      const [ , attrs, code ] = m;
      if (attrs.includes("module")) continue;          // modules need a loader
      let body = code;
      if (attrs.includes("src=")){
        if (!env.externals) continue;                  // file:// blocks these
        const f = attrs.match(/src="([^"]+)"/);
        if (!f) continue;
        const path = D + f[1].replace(/^\.\//,"");
        if (!existsSync(path)) continue;
        body = readFileSync(path,"utf8");
      }
      if (body.trim()) acc += "\n;\n" + body;
    }
    try {
      const keys = Object.keys(win);
      new Function(...keys, acc)(...keys.map(k=>win[k]));
    } catch(e){ loadErr = e.message; }
    await new Promise(r=>globalThis.setTimeout(r, 120));
    const need = MUST_FILL[page] || [];
    const empty = need.filter(c => !filled[c]);
    results.push({ env:env.id, page, loadErr, empty });
  }
}

const pages = [...new Set(results.map(r=>r.page))];
console.log("PAGE".padEnd(24) + ENVS.map(e=>e.id.padEnd(16)).join(""));
console.log("-".repeat(24 + ENVS.length*16));
let bad = 0;
for (const p of pages){
  let row = p.padEnd(24);
  for (const e of ENVS){
    const r = results.find(x=>x.page===p && x.env===e.id);
    let cell;
    if (r.loadErr) { cell = "THREW"; bad++; }
    else if (r.empty.length) { cell = "EMPTY:"+r.empty.length; bad++; }
    else cell = "ok";
    row += cell.padEnd(16);
  }
  console.log(row);
}
console.log();
for (const r of results){
  const label = `${r.page} @ ${r.env}`;
  if (r.loadErr) console.log("FAIL", label, "->", r.loadErr.slice(0,70));
  else if (r.empty.length) console.log("FAIL", label, "-> empty:", r.empty.join(","));
  else console.log("PASS", label);
}
console.log(`\n${results.length - bad} passed, ${bad} failed`);
