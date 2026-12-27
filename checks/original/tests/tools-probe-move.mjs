/* PROBE — not a suite. Does the oriented refit MOVE the artwork?
   Two builds, the shipped one and the edited one, over generated shapes.
   The measure is rot-aware (pL2W), which is exactly what the six failing
   suites' own measures are not. */
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const load = path => {
  const pro = readFileSync(path, "utf8");
  const grab = n => { const i = pro.indexOf(`function ${n}(`); let d = 0, j = i;
    while (true){ if (pro[j] === "{") d++; else if (pro[j] === "}"){ d--; if (!d) break; } j++; }
    return pro.slice(i, j + 1); };
  const N = ["refitPathBox", "pathLocalBBox", "cubicAt", "segCtrls", "pL2W"];
  return new Function([...N.map(grab), `return {${N.join(",")}};`].join("\n"))();
};
const NEW = load("/home/claude/work/flowcraft-pro.html");
const OLD = load(process.argv[2] || "/home/claude/work/.baseline-pro.html");

/* deterministic generator */
let seed = 20260825;
const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;

function gen(){
  const n = 3 + Math.floor(rnd() * 9);
  const tilt = rnd() * 360, ax = 0.05 + rnd() * 1.6;
  const pts = [];
  for (let i = 0; i < n; i++){
    const th = i / n * 2 * Math.PI + (rnd() - 0.5) * 0.3;
    const r = 40 + rnd() * 400;
    const x = r * Math.cos(th), y = r * Math.sin(th) * ax;
    const a = tilt * Math.PI / 180;
    pts.push({ x: x * Math.cos(a) - y * Math.sin(a), y: x * Math.sin(a) + y * Math.cos(a) });
  }
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const q of pts){ if(q.x<x1)x1=q.x; if(q.x>x2)x2=q.x; if(q.y<y1)y1=q.y; if(q.y>y2)y2=q.y; }
  const w = Math.max(1, x2-x1), h = Math.max(1, y2-y1);
  const curved = rnd() < 0.5;
  return { id:1, type:"path", x:(rnd()-0.5)*900, y:(rnd()-0.5)*900, w, h,
           rot: rnd() < 0.4 ? rnd() * 360 : 0,
           subpaths:[{ closed:true, pts: pts.map((q, i) => {
             const p = { x:(q.x-x1)/w, y:(q.y-y1)/h };
             if (curved){
               const nx = (pts[(i+1)%n].x - pts[(i+n-1)%n].x)/w/6;
               const ny = (pts[(i+1)%n].y - pts[(i+n-1)%n].y)/h/6;
               p.hi = { x:-nx, y:-ny }; p.ho = { x:nx, y:ny };
             }
             return p; }) }] };
}

/* world sample of the outline as DRAWN, honouring rot */
const world = (F, s) => {
  const out = [];
  for (const sp of s.subpaths) for (let i = 0; i < sp.pts.length; i++){
    const A = sp.pts[i], B = sp.pts[(i+1) % sp.pts.length];
    const [c1, c2] = F.segCtrls(A, B);
    for (let k = 0; k <= 24; k++){
      const q = F.cubicAt(A, c1, c2, B, k/24);
      out.push(F.pL2W(s, q.x, q.y));
    }
  }
  return out;
};

let worst = 0, worstAt = null, oriented = 0, nonFinite = 0, N = 4000;
let areaBefore = 0, areaAfter = 0;
for (let i = 0; i < N; i++){
  const s = gen(), a = JSON.parse(JSON.stringify(s)), b = JSON.parse(JSON.stringify(s));
  const before = world(NEW, s);
  OLD.refitPathBox(a);
  NEW.refitPathBox(b);
  const after = world(NEW, b);
  if (Math.abs(((b.rot % 90) + 90) % 90) > 1e-6 !== (Math.abs(((s.rot % 90) + 90) % 90) > 1e-6)
      || Math.abs(b.rot - s.rot) > 1e-9) oriented++;
  areaBefore += a.w * a.h; areaAfter += b.w * b.h;
  for (const v of [b.x, b.y, b.w, b.h, b.rot]) if (!Number.isFinite(v)) nonFinite++;
  for (let k = 0; k < before.length; k++){
    const d = Math.hypot(before[k].x - after[k].x, before[k].y - after[k].y);
    if (d > worst){ worst = d; worstAt = i; }
  }
}
console.log(`${N} generated shapes`);
console.log(`  oriented by the new build : ${oriented} (${(100*oriented/N).toFixed(1)}%)`);
console.log(`  WORST world movement      : ${worst.toExponential(3)} px  (shape #${worstAt})`);
console.log(`  non-finite frame numbers  : ${nonFinite}`);
console.log(`  total frame area old->new : ${areaBefore.toFixed(0)} -> ${areaAfter.toFixed(0)}`
            + ` (${(100*areaAfter/areaBefore).toFixed(1)}%)`);
