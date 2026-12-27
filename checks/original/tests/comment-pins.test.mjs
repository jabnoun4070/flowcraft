// Replicate _pinPoint + elementAt to verify anchoring behaviour.
function pinPoint(anchor, adapter){
  if (anchor.elementId != null && adapter?.elementBox){
    const b = adapter.elementBox(anchor.elementId);
    if (b){ const ox = typeof anchor.ox==="number"?anchor.ox:0.5;
            const oy = typeof anchor.oy==="number"?anchor.oy:0;
            return { x:b.x+b.w*ox, y:b.y+b.h*oy }; }
  }
  if (typeof anchor.x==="number") return {x:anchor.x,y:anchor.y};
  return null;
}
let shapes=[{id:1,x:100,y:100,w:200,h:80}];
const ad={ elementBox:id=>{const s=shapes.find(s=>s.id===id);return s?{x:s.x,y:s.y,w:s.w,h:s.h}:null;} };
const elementAt=(x,y)=>{for(let i=shapes.length-1;i>=0;i--){const s=shapes[i];
  if(x>=s.x&&x<=s.x+s.w&&y>=s.y&&y<=s.y+s.h)return{id:s.id,box:{x:s.x,y:s.y,w:s.w,h:s.h}};}return null;};

let pass=0,fail=0;
const t=(n,f)=>{try{f();console.log("PASS",n);pass++}catch(e){console.log("FAIL",n,"->",e.message);fail++}};
const a=(c,m)=>{if(!c)throw new Error(m)};
const near=(x,y,e=.01)=>Math.abs(x-y)<e;

t("click inside a shape anchors to it",()=>{
  const hit=elementAt(150,120);
  a(hit && hit.id===1,"hit detected");
  const anchor={elementId:hit.id,x:150,y:120,ox:(150-hit.box.x)/hit.box.w,oy:(120-hit.box.y)/hit.box.h};
  a(near(anchor.ox,0.25),"ox 0.25 got "+anchor.ox);
  a(near(anchor.oy,0.25),"oy 0.25 got "+anchor.oy);
});
t("pin FOLLOWS the shape when it moves",()=>{
  const hit=elementAt(150,120);
  const anchor={elementId:1,x:150,y:120,ox:0.25,oy:0.25};
  let p=pinPoint(anchor,ad);
  a(near(p.x,150)&&near(p.y,120),"initial "+JSON.stringify(p));
  shapes[0].x=500; shapes[0].y=400;          // someone drags the shape
  p=pinPoint(anchor,ad);
  a(near(p.x,550),"followed x -> "+p.x);
  a(near(p.y,420),"followed y -> "+p.y);
});
t("pin resizes with the shape",()=>{
  shapes[0]={id:1,x:0,y:0,w:400,h:200};
  const p=pinPoint({elementId:1,ox:0.5,oy:0.5},ad);
  a(near(p.x,200)&&near(p.y,100),"center tracks size: "+JSON.stringify(p));
});
t("orphaned pin falls back to stored point",()=>{
  shapes=[];                                  // shape deleted
  const p=pinPoint({elementId:1,x:150,y:120,ox:.25,oy:.25},ad);
  a(p && near(p.x,150)&&near(p.y,120),"fell back to point: "+JSON.stringify(p));
});
t("plain point pin still works",()=>{
  const p=pinPoint({x:42,y:99},ad);
  a(near(p.x,42)&&near(p.y,99),"point pin ok");
});
t("click on empty canvas -> point anchor",()=>{
  shapes=[{id:1,x:100,y:100,w:50,h:50}];
  a(elementAt(900,900)===null,"no hit on empty space");
});
t("topmost shape wins when overlapping",()=>{
  shapes=[{id:1,x:0,y:0,w:100,h:100},{id:2,x:50,y:50,w:100,h:100}];
  a(elementAt(75,75).id===2,"topmost (last) wins");
});
console.log(`\n${pass} passed, ${fail} failed`);
