/* PROBE — not a suite. Prototype of the min-area oriented rect, measured on
   fixtures modelled on the four classes in START-HERE.md, before anything is
   written into the page. Run: node tools-probe-orient.mjs */

/* monotone chain hull */
function hull(pts){
  const P = pts.slice().sort((a,b) => a.x - b.x || a.y - b.y);
  if (P.length < 3) return P;
  const cross = (o,a,b) => (a.x-o.x)*(b.y-o.y) - (a.y-o.y)*(b.x-o.x);
  const lo = [], hi = [];
  for (const p of P){ while (lo.length >= 2 && cross(lo[lo.length-2], lo[lo.length-1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length-1; i >= 0; i--){ const p = P[i]; while (hi.length >= 2 && cross(hi[hi.length-2], hi[hi.length-1], p) <= 0) hi.pop(); hi.push(p); }
  lo.pop(); hi.pop();
  return lo.concat(hi);
}

/* min-area rect: the minimum always has a side flush with a hull edge */
function minAreaRect(pts){
  const h = hull(pts);
  if (h.length < 3) return null;
  let best = null;
  for (let i = 0; i < h.length; i++){
    const a = h[i], b = h[(i+1) % h.length];
    const ex = b.x - a.x, ey = b.y - a.y, L = Math.hypot(ex, ey);
    if (!(L > 1e-12)) continue;
    const ux = ex/L, uy = ey/L;
    let u1 = Infinity, u2 = -Infinity, v1 = Infinity, v2 = -Infinity;
    for (const p of h){
      const u = p.x*ux + p.y*uy, v = -p.x*uy + p.y*ux;
      if (u<u1) u1=u; if (u>u2) u2=u; if (v<v1) v1=v; if (v>v2) v2=v;
    }
    const W = u2-u1, H = v2-v1, area = W*H;
    if (!best || area < best.area){
      const mu = (u1+u2)/2, mv = (v1+v2)/2;
      best = { area, W, H, ux, uy,
               cx: mu*ux - mv*uy, cy: mu*uy + mv*ux,
               deg: Math.atan2(uy, ux) * 180/Math.PI };
    }
  }
  return best;
}

/* canonical: fold into (-45,45] by swapping the axes */
function canon(r){
  let { W, H, deg } = r;
  while (deg >  45){ deg -= 90; [W, H] = [H, W]; }
  while (deg <= -45){ deg += 90; [W, H] = [H, W]; }
  return { ...r, W, H, deg };
}

const aabb = pts => {
  let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
  for (const p of pts){ if(p.x<x1)x1=p.x; if(p.x>x2)x2=p.x; if(p.y<y1)y1=p.y; if(p.y>y2)y2=p.y; }
  return { W:x2-x1, H:y2-y1, area:(x2-x1)*(y2-y1) };
};

/* ---- fixtures modelled on the four measured classes ---- */
const rot = (p, deg, cx=0, cy=0) => {
  const a = deg*Math.PI/180, dx=p.x-cx, dy=p.y-cy;
  return { x: cx+dx*Math.cos(a)-dy*Math.sin(a), y: cy+dx*Math.sin(a)+dy*Math.cos(a) };
};
const bar = (w, h) => [{x:0,y:0},{x:w,y:0},{x:w,y:h},{x:0,y:h}];
const tilted = (w, h, deg) => bar(w,h).map(p => rot(p, deg, w/2, h/2));

const cases = [
  ["diagonal arm      1026 x 46 @ 43.7", tilted(1026, 46, 43.7)],
  ["horizontal bar    904 x 42.7 @ 0  ", bar(904, 42.7)],
  ["near-axis piece   918 x 694 @ 1.4 ", tilted(918, 694, 1.4)],
  ["wedge (triangle)                  ", [{x:0,y:0},{x:978,y:0},{x:340,y:478}]],
  ["square            500 x 500       ", bar(500,500)],
  ["vertical arm      46 x 1026 @ 0   ", bar(46,1026)],
  ["circle r=300                      ", Array.from({length:64},(_,i)=>({x:300*Math.cos(i/64*6.28318),y:300*Math.sin(i/64*6.28318)}))],
];

console.log("fixture                              aabb        oriented        ratio    deg");
for (const [name, pts] of cases){
  const A = aabb(pts), r = canon(minAreaRect(pts));
  console.log(name.padEnd(36),
    `${A.W.toFixed(1)}x${A.H.toFixed(1)}`.padEnd(12),
    `${r.W.toFixed(1)}x${r.H.toFixed(1)}`.padEnd(15),
    (r.area/A.area).toFixed(4).padEnd(8),
    r.deg.toFixed(2));
}

/* ---- CANARY: sweep the ratio across the parameter it depends on ---- */
console.log("\nCANARY — ratio must MOVE as a bar's aspect and tilt change (rule 66)");
console.log("tilt\\aspect " + [1,2,4,10,25].map(a=>String(a).padStart(9)).join(""));
for (const deg of [0, 5, 15, 30, 45]){
  const row = [1,2,4,10,25].map(asp => {
    const pts = tilted(100*asp, 100, deg);
    const A = aabb(pts), r = canon(minAreaRect(pts));
    return (r.area/A.area).toFixed(4).padStart(9);
  });
  console.log(String(deg).padStart(4) + "        " + row.join(""));
}

/* ---- DISTRIBUTION: where does the empty band actually sit? ---- */
console.log("\nDISTRIBUTION — ratio for shapes a user would actually refit");
const poly = (n, r, deg=0) => Array.from({length:n},(_,i)=>rot({x:r*Math.cos(i/n*2*Math.PI), y:r*Math.sin(i/n*2*Math.PI)}, deg));
const star = (n, R, r, deg=0) => Array.from({length:2*n},(_,i)=>rot({x:(i%2?r:R)*Math.cos(i/(2*n)*2*Math.PI), y:(i%2?r:R)*Math.sin(i/(2*n)*2*Math.PI)}, deg));
const ell = (a,b,deg) => Array.from({length:64},(_,i)=>rot({x:a*Math.cos(i/64*2*Math.PI), y:b*Math.sin(i/64*2*Math.PI)}, deg));
const Lsh = deg => [{x:0,y:0},{x:300,y:0},{x:300,y:90},{x:90,y:90},{x:90,y:300},{x:0,y:300}].map(p=>rot(p,deg,150,150));
const rows = [
  ["square @45 (diamond)", poly(4, 300, 45)],
  ["square @0", poly(4, 300, 0)],
  ["square @17.3", poly(4, 300, 17.3)],
  ["pentagon @0", poly(5, 300)],
  ["pentagon @23", poly(5, 300, 23)],
  ["hexagon @0", poly(6, 300)],
  ["octagon @11", poly(8, 300, 11)],
  ["5-star @0", star(5, 300, 130)],
  ["5-star @31", star(5, 300, 130, 31)],
  ["ellipse 300x90 @0", ell(300,90,0)],
  ["ellipse 300x90 @31.7", ell(300,90,31.7)],
  ["ellipse 300x90 @72", ell(300,90,72)],
  ["ellipse 300x240 @31.7", ell(300,240,31.7)],
  ["L-shape @0", Lsh(0)],
  ["L-shape @31.7", Lsh(31.7)],
  ["L-shape @45", Lsh(45)],
  ["thin bar 900x40 @23", tilted(900,40,23)],
  ["thin bar 900x40 @83", tilted(900,40,83)],
  ["fat bar 900x600 @23", tilted(900,600,23)],
];
const out = rows.map(([n,p]) => { const A=aabb(p), r=canon(minAreaRect(p)); return [n, r.area/A.area, r.deg]; });
out.sort((a,b)=>a[1]-b[1]);
for (const [n,ratio,deg] of out) console.log("  ", ratio.toFixed(4), String(deg.toFixed(2)).padStart(7), " ", n);
let prev = 0, gap = [0,0,0];
for (const [,ratio] of out){ if (ratio - prev > gap[0]) gap = [ratio-prev, prev, ratio]; prev = ratio; }
console.log(`  widest gap: ${gap[0].toFixed(4)} between ${gap[1].toFixed(4)} and ${gap[2].toFixed(4)}`);

/* ---- STABILITY: does the min-area ANGLE track a rotation, or jump? ---- */
console.log("\nSTABILITY — rotate each shape 0..90 by 3deg; report how far the");
console.log("adopted angle drifts from a rigid +3deg step (a jump = arbitrary minimum)");
const stab = (name, mk) => {
  let jumps = 0, maxJump = 0, ratios = [];
  let prevDeg = null;
  for (let d = 0; d <= 90; d += 3){
    const p = mk(d), A = aabb(p), r = canon(minAreaRect(p));
    ratios.push(r.area/A.area);
    if (prevDeg !== null){
      let step = r.deg - prevDeg;
      while (step > 45) step -= 90; while (step <= -45) step += 90;
      const err = Math.abs(step - 3);
      if (err > 1){ jumps++; if (err > maxJump) maxJump = err; }
    }
    prevDeg = r.deg;
  }
  const lo = Math.min(...ratios), hi = Math.max(...ratios);
  console.log("  ", name.padEnd(22), `ratio ${lo.toFixed(3)}..${hi.toFixed(3)}`.padEnd(22),
              `jumps ${String(jumps).padStart(2)}/30  max ${maxJump.toFixed(1)}deg`);
};
stab("pentagon",  d => poly(5, 300, d));
stab("octagon",   d => poly(8, 300, d));
stab("5-star",    d => star(5, 300, 130, d));
stab("circle-64", d => ell(300, 300, d));
stab("ellipse 300x240", d => ell(300, 240, d));
stab("ellipse 300x90",  d => ell(300, 90, d));
stab("bar 900x40",      d => tilted(900, 40, d));
stab("L-shape",         d => Lsh(d));

/* ---- THE THRESHOLD, chosen by measurement ----
   For each candidate T, count how many ADOPTED orientations are unstable —
   i.e. a 3deg rotation of the same shape moves the adopted angle by something
   other than 3deg. An unstable adoption is a frame that would spin when the
   artwork is nudged. */
console.log("\nTHRESHOLD — unstable ADOPTIONS per candidate T (lower is better),");
console.log("            and how many of the 8 shape classes get oriented at all");
const fams = [
  ["pentagon",  d => poly(5, 300, d)], ["octagon", d => poly(8, 300, d)],
  ["5-star",    d => star(5, 300, 130, d)], ["circle", d => ell(300, 300, d)],
  ["ell240",    d => ell(300, 240, d)], ["ell90", d => ell(300, 90, d)],
  ["bar900x40", d => tilted(900, 40, d)], ["L-shape", d => Lsh(d)],
];
const scan = fams.map(([n, mk]) => {
  const seq = [];
  for (let d = 0; d <= 90; d += 3){ const p = mk(d), A = aabb(p), r = canon(minAreaRect(p));
    seq.push({ ratio: r.area/A.area, deg: r.deg }); }
  return { n, seq };
});
console.log("   T      unstable   oriented-classes   which classes are ever oriented");
for (const T of [0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.99]){
  let bad = 0; const on = [];
  for (const { n, seq } of scan){
    let any = false;
    for (let i = 1; i < seq.length; i++){
      const a = seq[i-1], b = seq[i];
      if (b.ratio < T) any = true;
      if (a.ratio < T && b.ratio < T){
        let step = b.deg - a.deg; while (step > 45) step -= 90; while (step <= -45) step += 90;
        if (Math.abs(step - 3) > 1) bad++;
      }
    }
    if (any) on.push(n);
  }
  console.log(`  ${T.toFixed(2)}   ${String(bad).padStart(6)}   ${String(on.length).padStart(10)}        ${on.join(" ")}`);
}

console.log("\nTHRESHOLD, by SIZE of the instability (a >5deg jump is a frame that spins)");
console.log("   T      >5deg   >1deg   max-jump   classes oriented");
for (const T of [0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 0.95, 0.99]){
  let big = 0, small = 0, mx = 0; const on = new Set();
  for (const { n, seq } of scan){
    for (let i = 1; i < seq.length; i++){
      const a = seq[i-1], b = seq[i];
      if (b.ratio < T) on.add(n);
      if (a.ratio < T && b.ratio < T){
        let step = b.deg - a.deg; while (step > 45) step -= 90; while (step <= -45) step += 90;
        const e = Math.abs(step - 3);
        if (e > 5) big++; else if (e > 1) small++;
        if (e > mx) mx = e;
      }
    }
  }
  console.log(`  ${T.toFixed(2)}  ${String(big).padStart(6)}  ${String(small).padStart(6)}   ${mx.toFixed(1).padStart(8)}   ${on.size}`);
}
