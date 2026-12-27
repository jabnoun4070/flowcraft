// The ways of arrows: no arrow through a shape, no two arrows on one line, a label on free ground.
import "../flowcraft/web/flowcraft-route.js";
const F=globalThis.FCRoute, box=(id,x,y,w,h,diamond)=>({id,x0:x,y0:y,x1:x+w,y1:y+h,diamond});
const portOf=N=>(id,s,t)=>{const n=N.find(n=>n.id===id),w=n.x1-n.x0,h=n.y1-n.y0;let p=s==="n"?[n.x0+w*t,n.y0]:s==="s"?[n.x0+w*t,n.y1]:s==="w"?[n.x0,n.y0+h*t]:[n.x1,n.y0+h*t];if(n.diamond){const cx=(n.x0+n.x1)/2,cy=(n.y0+n.y1)/2,dx=p[0]-cx,dy=p[1]-cy,k=1/(Math.abs(dx)/(w/2)+Math.abs(dy)/(h/2));p=[cx+dx*k,cy+dy*k]}return{x:p[0],y:p[1]}};
const L=(id,a,b,o={})=>({id,a:typeof a==="number"?{id:a}:a,b:typeof b==="number"?{id:b}:b,look:"x",...o,...(o.t?{lw:o.t.length*7+14,lh:30}:{})});
const cases={
 flowchart:[[box(1,250,20,180,66),box(2,238,160,204,72),box(3,244,310,192,108,1),box(4,0,500,180,66),box(5,515,500,180,66)],[L(1,1,2),L(2,2,3),L(3,3,4,{t:"no"}),L(4,3,5,{t:"yes"}),L(5,4,2)]],
 tree:[[box(1,260,0,140,50),box(2,0,140,120,50),box(3,150,140,120,50),box(4,300,140,120,50),box(5,520,140,120,50),box(6,470,260,110,50),box(7,600,260,110,50)],[L(1,1,2),L(2,1,3),L(3,1,4),L(4,1,5),L(5,5,6),L(6,5,7)]],
 around:[[box(1,0,100,100,60),box(2,180,60,140,140),box(3,400,100,100,60),box(4,180,240,140,50)],[L(1,1,3,{t:"over"}),L(2,3,1,{t:"back"}),L(3,1,4),L(4,4,3),L(5,1,2),L(6,2,3)]],
 loop:[[box(1,100,0,140,60),box(2,100,120,140,60),box(3,100,240,140,60),box(4,100,360,140,60)],[L(1,1,2),L(2,2,3),L(3,3,4),L(4,4,1,{t:"again"}),L(5,3,2,{t:"retry"}),L(6,4,2),L(7,1,4,{t:"skip"})]],
 layers:[[box(1,0,0,110,60),box(2,0,100,110,60),box(3,0,200,110,60),box(4,260,30,110,60),box(5,260,150,110,60),box(6,500,0,110,60),box(7,500,100,110,60),box(8,500,200,110,60)],[L(1,1,4),L(2,2,4),L(3,3,4),L(4,1,5),L(5,2,5),L(6,3,5),L(7,4,6),L(8,4,7),L(9,4,8),L(10,5,6),L(11,5,8,{look:"y"}),L(12,1,8,{look:"z",t:"skip"})]],
 free:[[box(1,0,0,120,60),box(2,180,0,120,60)],[L(1,1,{x:400,y:30}),L(2,{x:60,y:160},2),L(3,2,1,{fixed:true,a:{id:2,side:"n",t:.5},b:{id:1,side:"n",t:.3},t:"n-n"})]]};
let good = 0, bad = 0; const ok = (c, n, m = "") => { c ? good++ : bad++; if (!c) console.log("FAIL", n, m); };
const segs = p => p.slice(1).map((q, i) => [p[i], q]);
const inside = ([a, b], n) => { const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); return x1 > n.x0+1 && x0 < n.x1-1 && y1 > n.y0+1 && y0 < n.y1-1; };
const same = (s, t) => { for (const k of [0, 1]){ const o = 1-k; if (Math.abs(s[0][k]-s[1][k]) < .5 && Math.abs(t[0][k]-t[1][k]) < .5 && Math.abs(s[0][k]-t[0][k]) < 4){ const l = Math.min(Math.max(s[0][o], s[1][o]), Math.max(t[0][o], t[1][o])) - Math.max(Math.min(s[0][o], s[1][o]), Math.min(t[0][o], t[1][o])); if (l > 6) return true; } } return false; };
function look(name, N, E){
  const r = F.routeAll(N, E, portOf(N));
  for (const l of E){
    const e = r.get(l.id); ok(e && e.pts.length > 1, name + " has a way", l.id); if (!e) continue; const S = segs(e.pts);
    ok(S.every(([a, b]) => Math.abs(a[0]-b[0]) < .01 || Math.abs(a[1]-b[1]) < .01), name + " straight angles", l.id);
    // a diamond's own box has empty corners, so it only counts for the other arrows
    for (const n of N) if (n.id !== l.a.id && n.id !== l.b.id) ok(!S.some(q => inside(q, n)), name + " keeps out of shape " + n.id, l.id);
    if (e.label && l.lw) for (const n of N) ok(!inside([[e.label[0]-l.lw/2+2, e.label[1]-9], [e.label[0]+l.lw/2-2, e.label[1]+9]], n), name + " label on free ground", l.id);
  }
  const has = (a, b) => E.some(l => l.a.id === a.a.id && l.b.id === b.b.id && l.look === a.look);        // a shared line is right when every way along it is an arrow
  for (const a of E) for (const b of E) if (a.id < b.id && !(has(a, b) && has(b, a)) && a.a.id !== b.a.id && a.b.id !== b.b.id && !a.fixed && !b.fixed) ok(!segs(r.get(a.id).pts).some(s => segs(r.get(b.id).pts).some(t => same(s, t))), name + " two arrows on one line", a.id + " and " + b.id);
  return r;
}
for (const [k, [N, E]] of Object.entries(cases)) look(k, N, E);
{ const r = look("tree", ...cases.tree); for (const e of r.values()) ok(e.sides[0] === "s" && e.sides[1] === "n", "a tree goes down"); }
// chance drawings: shapes on a loose grid, arrows anywhere
let seed = 7; const rnd = () => (seed = seed*16807 % 2147483647)/2147483647; let long = 0;
for (let k = 0; k < 60; k++){
  const N = []; for (let i = 0; i < 12; i++) if (rnd() < .8) N.push(box(i+1, (i%4)*230 + rnd()*60, Math.floor(i/4)*170 + rnd()*40, 80+rnd()*60, 40+rnd()*50));
  const E = []; for (let i = 0; i < 9; i++){ const a = N[Math.floor(rnd()*N.length)], b = N[Math.floor(rnd()*N.length)]; if (a !== b) E.push(L(i+1, a.id, b.id)); }
  const t = performance.now(), r = F.routeAll(N, E, portOf(N)); long = Math.max(long, performance.now()-t);
  for (const l of E){ const e = r.get(l.id); ok(e, "chance " + k); if (e) for (const n of N) if (n.id !== l.a.id && n.id !== l.b.id) ok(!segs(e.pts).some(q => inside(q, n)), "chance drawing " + k + " through shape " + n.id, l.id); }
}
ok(long < 250, "fast enough", long.toFixed(0) + " ms");
console.log(`${good} passed, ${bad} failed, longest ${long.toFixed(0)} ms`); process.exit(bad ? 1 : 0);
