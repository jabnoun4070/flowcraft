// The gallery must NOT appear when a real document loaded.
function makeGate(list, isEmpty){
  let shown=false;
  return { maybeShow(){ if(shown) return false;
    if(!list.length) return false;
    try{ if(isEmpty && !isEmpty()) return false; }catch(e){ return false; }
    shown=true; return true; } };
}
let p=0,f=0;const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};

t("empty doc -> shows",()=>{a(makeGate([1],()=>true).maybeShow()===true,"should show");});
t("loaded doc -> does NOT show",()=>{a(makeGate([1],()=>false).maybeShow()===false,"must not interrupt");});
t("only once per load",()=>{const g=makeGate([1],()=>true);g.maybeShow();
  a(g.maybeShow()===false,"second call suppressed");});
t("no starters registered -> silent",()=>{a(makeGate([],()=>true).maybeShow()===false,"nothing to show");});
t("throwing isEmpty -> fails safe (no popup)",()=>{
  a(makeGate([1],()=>{throw new Error("boom")}).maybeShow()===false,"must not show on error");});
console.log(`\n${p} passed, ${f} failed`);
