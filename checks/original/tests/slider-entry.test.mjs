/* Regression tests for FCSlider — type an exact value into any range slider.
   The enhancer is extracted from the shipped flowcraft-extras.js and driven
   through a minimal DOM shim, so these exercise the real logic. */
import { readFileSync } from "node:fs";

let p = 0, f = 0;
const t = (n, fn) => { try { fn(); console.log("PASS", n); p++; }
                       catch (e) { console.log("FAIL", n, "->", e.message); f++; } };
const a = (c, m) => { if (!c) throw new Error(m); };

/* ---------- tiny DOM ---------- */
class Ev { constructor(t,o={}){ this.type=t; this.bubbles=!!o.bubbles; this.defaultPrevented=false; this.target=null; }
  stopPropagation(){} preventDefault(){ this.defaultPrevented=true; } }
class ClassList extends Set { contains(x){ return this.has(x); } add(x){ super.add(x); return this; } }
class El {
  constructor(tag){ this.tagName=tag.toUpperCase(); this.children=[]; this.parentNode=null;
    this.attributes={}; this._text=""; this._listeners={}; this.classList=new ClassList(); this.style={};
    this.value=""; this.min=""; this.max=""; this.step=""; this.type=""; this.disabled=false; this.id=""; }
  get nextElementSibling(){ const s=this.parentNode?.children||[]; const i=s.indexOf(this); return i>=0?s[i+1]||null:null; }
  get previousElementSibling(){ const s=this.parentNode?.children||[]; const i=s.indexOf(this); return i>0?s[i-1]:null; }
  appendChild(c){ c.parentNode=this; this.children.push(c); return c; }
  removeChild(c){ const i=this.children.indexOf(c); if(i>=0)this.children.splice(i,1); c.parentNode=null; return c; }
  setAttribute(k,v){ this.attributes[k]=String(v); } getAttribute(k){ return this.attributes[k]??null; }
  hasAttribute(k){ return k in this.attributes; } removeAttribute(k){ delete this.attributes[k]; }
  querySelector(sel){ if(sel==="input") return this.children.find(c=>c.tagName==="INPUT")||null; return null; }
  get textContent(){ return this.children.length?this.children.map(c=>c.textContent).join(""):this._text; }
  set textContent(v){ this.children=[]; this._text=String(v); }
  addEventListener(t,fn){ (this._listeners[t]=this._listeners[t]||[]).push(fn); }
  dispatchEvent(ev){ (this._listeners[ev.type]||[]).forEach(fn=>fn(ev)); return !ev.defaultPrevented; }
  focus(){} select(){}
  closest(sel){ const cls=sel.replace(/^\./,""); let n=this; while(n){ if(n.classList&&n.classList.contains(cls))return n; n=n.parentNode; } return null; }
}

function freshEnv(){
  const listeners={};
  const document={
    head:new El("head"), documentElement:new El("html"), _all:[],
    createElement(tag){ return new El(tag); },
    getElementById(id){ return this._all.find(e=>e.id===id)||null; },
    querySelectorAll(sel){ return sel==="input[type=range]" ? this._all.filter(e=>e.tagName==="INPUT"&&e.type==="range") : []; },
    addEventListener(tp,fn){ (listeners[tp]=listeners[tp]||[]).push(fn); },
  };
  return { document, listeners };
}

const src = readFileSync(new URL("../flowcraft-extras.js", import.meta.url), "utf8");
const block = src.match(/export const FCSlider = \{[\s\S]*?\n\};/)[0].replace(/^export /,"");
function loadSlider(document){
  return new Function("document","window","Event", block+"; return FCSlider;")(document, {}, Ev);
}

/* Build one slider row with a live tool-style handler. Returns handles. */
function makeRow(document, { min="0", max="100", step="1", value="24", suffix="", xform=null }={}){
  const row=new El("div");
  const range=new El("input"); range.type="range"; range.min=min; range.max=max; range.step=step; range.value=value;
  const span=new El("span"); span.classList.add("val");
  const show = v => (xform?xform(v):v)+suffix;
  span.textContent = show(value);
  row.appendChild(range); row.appendChild(span);
  document._all.push(range, span);
  const state={ model:parseFloat(value) };
  range.addEventListener("input", ()=>{ state.model=+range.value; span.textContent=show(range.value); });
  return { row, range, span, state };
}
function clickLabel(listeners, span){
  const ev=new Ev("click"); ev.target=span;
  (listeners["click"]||[]).forEach(h=>h(ev));
}
function typeCommit(span, val, key){
  const inp=span.querySelector("input");
  inp.value=String(val);
  if (key) { const e=new Ev("keydown"); e.key=key; inp.dispatchEvent(e); }
  else inp.dispatchEvent(new Ev("blur"));
  return inp;
}

/* ---------- tests ---------- */

t("init tags value labels as editable", () => {
  const { document } = freshEnv();
  const S = loadSlider(document);
  const { span } = makeRow(document);
  S.init();
  a(span.hasAttribute("data-fcedit"), "label not marked editable");
});

t("clicking the label opens an editor seeded from the slider value", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span } = makeRow(document, { value:"24" });
  S.init(); clickLabel(listeners, span);
  const inp = span.querySelector("input");
  a(inp && inp.tagName==="INPUT", "no editor opened");
  a(inp.value==="24", "seeded from label text, not slider value: "+inp.value);
});

t("Enter commits and drives the slider's own input handler", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document, { value:"24", suffix:"%" });
  S.init(); clickLabel(listeners, span);
  typeCommit(span, "60", "Enter");
  a(state.model===60, "model not updated: "+state.model);
  a(span.textContent==="60%", "label not rewritten with suffix: "+span.textContent);
});

t("blur commits too", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document);
  S.init(); clickLabel(listeners, span);
  typeCommit(span, "42");
  a(state.model===42, "blur did not commit: "+state.model);
});

t("out-of-range values clamp to min/max", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document, { min:"0", max:"100", value:"10" });
  S.init(); clickLabel(listeners, span); typeCommit(span, "250", "Enter");
  a(state.model===100, "not clamped to max: "+state.model);
  clickLabel(listeners, span); typeCommit(span, "-30", "Enter");
  a(state.model===0, "not clamped to min: "+state.model);
});

t("values snap to the slider step", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document, { min:"0", max:"100", step:"5", value:"0" });
  S.init(); clickLabel(listeners, span); typeCommit(span, "37.6", "Enter");
  a(state.model===40, "not snapped to step 5: "+state.model);
});

t("fractional steps keep their precision without float dust", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document, { min:"0", max:"1", step:"0.05", value:"0.35" });
  S.init(); clickLabel(listeners, span); typeCommit(span, "0.6", "Enter");
  a(state.model===0.6, "0.05 step mishandled: "+state.model);
  clickLabel(listeners, span); typeCommit(span, "0.62", "Enter");
  a(state.model===0.6, "did not snap 0.62 -> 0.60: "+state.model);
});

t("Escape cancels and restores the original label", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document, { value:"24", suffix:"%" });
  S.init(); clickLabel(listeners, span);
  const inp = span.querySelector("input"); inp.value="5";
  const esc=new Ev("keydown"); esc.key="Escape"; inp.dispatchEvent(esc);
  a(state.model===24, "model changed on cancel: "+state.model);
  a(span.textContent==="24%", "label not restored: "+span.textContent);
  a(span.querySelector("input")==null, "editor not torn down");
});

t("non-numeric input is rejected, leaving the value untouched", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span, state } = makeRow(document, { value:"24", suffix:"%" });
  S.init(); clickLabel(listeners, span); typeCommit(span, "abc", "Enter");
  a(state.model===24, "garbage input changed the model: "+state.model);
});

t("a disabled slider is not editable", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const { span } = makeRow(document);
  span.previousElementSibling.disabled = true;
  S.init(); clickLabel(listeners, span);
  a(span.querySelector("input")==null, "opened editor on a disabled slider");
});

t("a .val with no preceding range is ignored", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const lone=new El("span"); lone.classList.add("val"); lone.textContent="x";
  S.init(); clickLabel(listeners, lone);
  a(lone.querySelector("input")==null, "opened editor for a label with no slider");
});

t("init is idempotent", () => {
  const { document } = freshEnv();
  const S = loadSlider(document);
  makeRow(document);
  S.init(); S.init();
  a(S._bound===true, "second init should be a no-op");
});

t("FCSlider is activated from the shared init path", () => {
  a(/FCSlider\.init\(\)/.test(src), "initExtras does not call FCSlider.init()");
  a(/export const FCSlider = \{/.test(src), "FCSlider not exported from extras");
});


/* ---- transformed-display sliders (opacity as %, zoom as %, etc.) ---- */

function scenarioRow(document, { min, max, step, value, render }){
  const row=new El("div");
  const range=new El("input"); range.type="range";
  range.min=String(min); range.max=String(max); range.step=String(step); range.value=String(value);
  const span=new El("span"); span.classList.add("val"); span.textContent=render(value);
  row.appendChild(range); row.appendChild(span);
  document._all.push(range, span);
  const state={ model:parseFloat(value) };
  range.addEventListener("input", ()=>{ state.model=+range.value; span.textContent=render(range.value); });
  return { range, span, state };
}

t("opacity (0.03-1 shown as %) edits in percent and converts back", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const r = scenarioRow(document, { min:0.03, max:1, step:0.01, value:0.5, render:v=>Math.round(v*100)+"%" });
  S.init(); clickLabel(listeners, r.span);
  const inp = r.span.querySelector("input");
  a(inp.value==="50", "editor not seeded in percent: "+inp.value);
  a(inp.max==="100", "max not shown in percent: "+inp.max);
  inp.value="60"; inp.dispatchEvent(Object.assign(new Ev("keydown"),{key:"Enter"}));
  a(r.state.model===0.6, "typing 60 did not give 0.6: "+r.state.model);
  a(r.span.textContent==="60%", "label wrong: "+r.span.textContent);
});

t("opacity typed over 100% clamps to full", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const r = scenarioRow(document, { min:0.03, max:1, step:0.01, value:0.5, render:v=>Math.round(v*100)+"%" });
  S.init(); clickLabel(listeners, r.span);
  const inp=r.span.querySelector("input"); inp.value="250";
  inp.dispatchEvent(Object.assign(new Ev("keydown"),{key:"Enter"}));
  a(r.state.model===1, "not clamped to 1.0: "+r.state.model);
});

t("zoom (1-4 shown as %) maps 200 -> 2.0x", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const r = scenarioRow(document, { min:1, max:4, step:0.05, value:1, render:v=>Math.round(v*100)+"%" });
  S.init(); clickLabel(listeners, r.span);
  const inp=r.span.querySelector("input");
  a(inp.value==="100" && inp.max==="400", "zoom not shown in percent: "+inp.value+"/"+inp.max);
  inp.value="200"; inp.dispatchEvent(Object.assign(new Ev("keydown"),{key:"Enter"}));
  a(r.state.model===2, "200% did not give 2.0x: "+r.state.model);
});

t("a %-suffixed slider with max>1 is NOT treated as a percentage", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  // e.g. an effect amount 1-30 that happens to print a % — must edit 1:1.
  const r = scenarioRow(document, { min:1, max:30, step:1, value:6, render:v=>v+"%" });
  S.init(); clickLabel(listeners, r.span);
  const inp=r.span.querySelector("input");
  a(inp.value==="6", "falsely scaled: "+inp.value);
  inp.value="15"; inp.dispatchEvent(Object.assign(new Ev("keydown"),{key:"Enter"}));
  a(r.state.model===15, "15 did not stay 15: "+r.state.model);
});

t("a raw fractional slider (line-height) is never mistaken for percent", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  const r = scenarioRow(document, { min:0.8, max:2.2, step:0.05, value:1.25, render:v=>String(v) });
  S.init(); clickLabel(listeners, r.span);
  const inp=r.span.querySelector("input"); inp.value="1.5";
  inp.dispatchEvent(Object.assign(new Ev("keydown"),{key:"Enter"}));
  a(r.state.model===1.5, "line-height mishandled: "+r.state.model);
});

t("suffix survives a handler that reads it from the (now empty) label", () => {
  const { document, listeners } = freshEnv();
  const S = loadSlider(document);
  // Mimic the data-fx handler: rewrite label by reading its own suffix.
  const row=new El("div");
  const range=new El("input"); range.type="range"; range.min="0"; range.max="30"; range.step="1"; range.value="6";
  const span=new El("span"); span.classList.add("val"); span.textContent="6%";
  row.appendChild(range); row.appendChild(span); document._all.push(range,span);
  const state={ model:6 };
  range.addEventListener("input", ()=>{ state.model=+range.value;
    const suf=span.textContent.replace(/^[-\d.]+/,""); span.textContent=range.value+(/[%°]/.test(suf)?suf.match(/[%°]/)[0]:""); });
  S.init(); clickLabel(listeners, span);
  const inp=span.querySelector("input"); inp.value="15";
  inp.dispatchEvent(Object.assign(new Ev("keydown"),{key:"Enter"}));
  a(state.model===15, "value not applied: "+state.model);
  a(span.textContent==="15%", "suffix lost: "+span.textContent);
});

console.log(`\n${p} passed, ${f} failed`);
process.exit(f ? 1 : 0);
