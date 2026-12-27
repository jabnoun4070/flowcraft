import { readFileSync } from "node:fs";
const D = decodeURIComponent(new URL("../", import.meta.url).pathname);

/* Minimal DOM: enough to let a top-level script run and surface the first
   throw. Elements are permissive stubs; we only care about crashes. */
function makeDom(){
  const el = () => new Proxy({
    style:{}, dataset:{}, classList:{add(){},remove(){},toggle(){},contains(){return false}},
    children:[], attributes:{},
    appendChild(c){return c}, removeChild(){}, remove(){}, insertAdjacentHTML(){},
    setAttribute(){}, getAttribute(){return null}, removeAttribute(){},
    addEventListener(){}, removeEventListener(){}, dispatchEvent(){return true},
    querySelector(){return el()}, querySelectorAll(){return []},
    getBoundingClientRect(){return {left:0,top:0,width:800,height:600,right:800,bottom:600}},
    focus(){}, blur(){}, click(){}, closest(){return null},
    getContext(){return {drawImage(){},fillRect(){},measureText(){return {width:10}}}},
    toBlob(cb){cb&&cb({})}, select(){},
  }, {
    get(t,k){ if(k in t) return t[k];
      if(typeof k==="string" && k.startsWith("on")) return null;
      return undefined; },
    set(t,k,v){ t[k]=v; return true; }
  });
  const doc = {
    documentElement: el(), body: el(), head: el(),
    createElement(){return el()}, createElementNS(){return el()},
    createTextNode(){return el()}, createDocumentFragment(){return el()},
    querySelector(){return el()}, querySelectorAll(){return []},
    getElementById(){return el()}, getElementsByClassName(){return []},
    addEventListener(){}, removeEventListener(){},
    execCommand(){return true}, hasFocus(){return true},
    fonts:{ add(){}, ready:Promise.resolve() },
    readyState:"complete", cookie:"", title:"",
  };
  const win = {
    document: doc, location:{ href:"http://localhost/x.html", search:"", hash:"", origin:"http://localhost" },
    navigator:{ userAgent:"node", clipboard:{ writeText:async()=>{} }, onLine:true, platform:"MacIntel" },
    localStorage:{ getItem(){return null}, setItem(){}, removeItem(){}, clear(){} },
    sessionStorage:{ getItem(){return null}, setItem(){}, removeItem(){} },
    matchMedia(){ return { matches:false, addEventListener(){}, addListener(){} }; },
    addEventListener(){}, removeEventListener(){},
    requestAnimationFrame(f){ return 1; }, cancelAnimationFrame(){},
    setTimeout(){return 1}, clearTimeout(){}, setInterval(){return 1}, clearInterval(){},
    getComputedStyle(){ return { getPropertyValue(){return ""} }; },
    devicePixelRatio:1, innerWidth:1280, innerHeight:800, isSecureContext:true,
    scrollTo(){}, alert(){}, confirm(){return true}, prompt(){return ""},
    indexedDB:{ open(){ return { addEventListener(){}, onsuccess:null, onerror:null }; } },
    performance:{ now(){return 0} }, crypto:{ randomUUID(){return "x"}, getRandomValues(a){return a} },
    URL: globalThis.URL, Blob: class { constructor(){ this.size=0; } },
    FileReader: class { readAsText(){} readAsDataURL(){} },
    Image: class { set src(v){} },
    DOMParser: class { parseFromString(){ return { documentElement: el(), querySelectorAll(){return []} }; } },
    fetch: async()=>({ ok:true, json:async()=>({}), text:async()=>"" }),
  };
  win.window = win; win.self = win; win.globalThis = win; win.top = win; win.parent = win;
  return win;
}

const FILES = ["flowcraft-pro.html","flowcraft-poster.html","flowcraft-proto.html",
               "flowcraft-data.html","flowcraft-schema.html","flowcraft-hub.html"];
/* Turn the report into a pass/fail suite. */
let pass = 0, fail = 0;
for (const f of FILES){
  const src = readFileSync(D+f,"utf8");
  const scripts = [...src.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)];
  const win = makeDom();
  let acc = "", err = null;
  for (const [ , attrs, code ] of scripts){
    if (attrs.includes("module")) continue;
    let body = code;
    if (attrs.includes("src=")){
      const m = attrs.match(/src="([^"]+)"/);
      if (!m) continue;
      try { body = readFileSync(D+m[1],"utf8"); } catch { continue; }
    }
    if (body.trim()) acc += "\n;\n" + body;
  }
  try {
    const keys = Object.keys(win);
    new Function(...keys, acc)(...keys.map(k=>win[k]));
    console.log("PASS", f, "loads without throwing");
    pass++;
  } catch(e){
    console.log("FAIL", f, "->", e.message.slice(0, 90));
    fail++;
  }
}
console.log(`\n${pass} passed, ${fail} failed`);
