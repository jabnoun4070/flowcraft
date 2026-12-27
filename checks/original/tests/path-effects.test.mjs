
/* ============================================================
 * Offset path & roughen — Illustrator's Path > Offset and
 * Distort > Roughen, on the same anchor model the path editor uses.
 * ============================================================ */

/* Signed area; positive means the ring winds clockwise in SVG's
   y-down space. We need this so a positive offset always grows the
   shape regardless of how the points happened to be ordered. */
function ringArea(pts){
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++){
    const p = pts[i], q = pts[(i+1)%n];
    a += p.x*q.y - q.x*p.y;
  }
  return a/2;
}

/**
 * Offset a closed ring by `d` (positive = outward).
 * Each edge is pushed along its normal and consecutive edges are
 * re-intersected, which is the standard miter offset. Near-parallel
 * edges fall back to the midpoint so we never divide by ~0 and fling
 * an anchor to infinity.
 */
function offsetRing(pts, d){
  const n = pts.length;
  if (n < 3 || !d) return pts.map(p=>({...p}));
  const dir = ringArea(pts) > 0 ? 1 : -1;   // normalise winding
  const off = d * dir;

  const edges = [];
  for (let i = 0; i < n; i++){
    const a = pts[i], b = pts[(i+1)%n];
    let ex = b.x-a.x, ey = b.y-a.y;
    const L = Math.hypot(ex,ey) || 1e-9;
    ex/=L; ey/=L;
    // Left normal in a y-down coordinate system.
    const nx = ey, ny = -ex;
    edges.push({ ax:a.x+nx*off, ay:a.y+ny*off, bx:b.x+nx*off, by:b.y+ny*off, ex, ey });
  }

  const out = [];
  for (let i = 0; i < n; i++){
    const e1 = edges[(i-1+n)%n], e2 = edges[i];
    const den = e1.ex*e2.ey - e1.ey*e2.ex;
    if (Math.abs(den) < 1e-9){
      out.push({ x:(e1.bx+e2.ax)/2, y:(e1.by+e2.ay)/2, hi:null, ho:null });
      continue;
    }
    const t = ((e2.ax-e1.ax)*e2.ey - (e2.ay-e1.ay)*e2.ex) / den;
    out.push({ x:e1.ax+e1.ex*t, y:e1.ay+e1.ey*t, hi:null, ho:null });
  }
  return out;
}

/**
 * True when a negative offset has pushed the ring through itself.
 *
 * Signed area alone isn't enough: shrink a square past its centre and the
 * outline turns inside out, but the winding flips twice and the area comes
 * back positive and smaller. The tell is that the ordering inverts — an
 * edge that ran left-to-right now runs right-to-left. Comparing edge
 * directions before and after catches exactly that.
 */
function ringCollapsed(orig, moved){
  const a0 = ringArea(orig), a1 = ringArea(moved);
  if (Math.sign(a0) !== Math.sign(a1)) return true;
  if (Math.abs(a1) < 1) return true;
  const n = Math.min(orig.length, moved.length);
  if (n < 3) return true;
  let flipped = 0;
  for (let i = 0; i < n; i++){
    const j = (i+1)%n;
    const ox = orig[j].x-orig[i].x,  oy = orig[j].y-orig[i].y;
    const mx = moved[j].x-moved[i].x, my = moved[j].y-moved[i].y;
    if (ox*mx + oy*my < 0) flipped++;   // edge direction reversed
  }
  return flipped > 0;
}

/**
 * Roughen: jitter each anchor, optionally subdividing first so the
 * distortion has somewhere to show up on long straight edges.
 * Seeded so the same settings give the same result — an undo followed
 * by a redo shouldn't produce a different shape.
 */
function roughenRing(pts, amount, detail, seed = 1){
  if (!pts.length || !amount) return pts.map(p=>({...p}));
  let s = seed >>> 0 || 1;
  const rnd = () => { s ^= s<<13; s ^= s>>>17; s ^= s<<5; return ((s>>>0)/4294967296)*2-1; };

  // Subdivide so `detail` controls how frequently the outline wiggles.
  let work = [];
  const n = pts.length;
  for (let i = 0; i < n; i++){
    const a = pts[i], b = pts[(i+1)%n];
    work.push({ x:a.x, y:a.y });
    const L = Math.hypot(b.x-a.x, b.y-a.y);
    const steps = Math.max(0, Math.min(24, Math.floor(L / Math.max(4, detail)) - 1));
    for (let k = 1; k <= steps; k++){
      const t = k/(steps+1);
      work.push({ x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t });
    }
  }
  return work.map(p => ({ x:p.x + rnd()*amount, y:p.y + rnd()*amount, hi:null, ho:null }));
}
let p=0,f=0;
const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,"->",e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};
const P=(x,y)=>({x,y,hi:null,ho:null});
// clockwise square in y-down space
const SQ=[P(0,0),P(100,0),P(100,100),P(0,100)];
// counter-clockwise version
const SQ_CCW=[P(0,0),P(0,100),P(100,100),P(100,0)];
const bbox=pts=>({x0:Math.min(...pts.map(p=>p.x)),y0:Math.min(...pts.map(p=>p.y)),
                  x1:Math.max(...pts.map(p=>p.x)),y1:Math.max(...pts.map(p=>p.y))});

t("positive offset grows the shape",()=>{
  const b=bbox(offsetRing(SQ,10));
  a(b.x0<0 && b.y0<0 && b.x1>100 && b.y1>100, JSON.stringify(b));
});
t("offset grows by exactly d on each side",()=>{
  const b=bbox(offsetRing(SQ,10));
  a(Math.abs(b.x0+10)<0.01 && Math.abs(b.x1-110)<0.01, JSON.stringify(b));
});
t("negative offset shrinks",()=>{
  const b=bbox(offsetRing(SQ,-10));
  a(b.x0>0 && b.x1<100, JSON.stringify(b));
});
t("winding does not change the direction of growth",()=>{
  const cw=bbox(offsetRing(SQ,10)), ccw=bbox(offsetRing(SQ_CCW,10));
  a(cw.x0<0 && ccw.x0<0, "both grow: "+JSON.stringify(cw)+JSON.stringify(ccw));
});
t("zero offset is a no-op",()=>{
  const o=offsetRing(SQ,0);
  a(o.every((q,i)=>Math.abs(q.x-SQ[i].x)<1e-9 && Math.abs(q.y-SQ[i].y)<1e-9),"unchanged");
});
t("point count preserved",()=>{
  a(offsetRing(SQ,7).length===4,"4 points");
});
t("triangle offsets without NaN",()=>{
  const tri=[P(50,0),P(100,100),P(0,100)];
  const o=offsetRing(tri,8);
  a(o.every(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)),JSON.stringify(o));
});
t("collapse detected on over-shrink",()=>{
  const o=offsetRing(SQ,-80);
  a(ringCollapsed(SQ,o),"should flag collapse");
});
t("normal shrink not flagged as collapse",()=>{
  a(!ringCollapsed(SQ,offsetRing(SQ,-10)),"fine");
});
t("near-parallel edges do not explode",()=>{
  const flat=[P(0,0),P(50,0.0001),P(100,0),P(100,50),P(0,50)];
  const o=offsetRing(flat,5);
  a(o.every(q=>Math.abs(q.x)<1e4 && Math.abs(q.y)<1e4),"bounded: "+JSON.stringify(o.map(q=>[Math.round(q.x),Math.round(q.y)])));
});
t("ringArea sign distinguishes winding",()=>{
  a(Math.sign(ringArea(SQ))!==Math.sign(ringArea(SQ_CCW)),"opposite");
  a(Math.abs(Math.abs(ringArea(SQ))-10000)<0.01,"area 10000, got "+ringArea(SQ));
});

/* roughen */
t("roughen moves the points",()=>{
  const r=roughenRing(SQ,10,999,7);
  a(r.some((q,i)=>Math.abs(q.x-SQ[i].x)>0.001),"moved");
});
t("roughen is deterministic for a seed",()=>{
  const a1=roughenRing(SQ,10,50,42), a2=roughenRing(SQ,10,50,42);
  a(JSON.stringify(a1)===JSON.stringify(a2),"same seed same result");
});
t("different seeds differ",()=>{
  a(JSON.stringify(roughenRing(SQ,10,50,1))!==JSON.stringify(roughenRing(SQ,10,50,2)),"differ");
});
t("detail subdivides long edges",()=>{
  const coarse=roughenRing(SQ,5,999,1), fine=roughenRing(SQ,5,10,1);
  a(fine.length>coarse.length,"fine has more points: "+fine.length+" vs "+coarse.length);
});
t("amount bounds the displacement",()=>{
  const r=roughenRing(SQ,5,999,3);
  a(r.every((q,i)=>Math.abs(q.x-SQ[i].x)<=5.001 && Math.abs(q.y-SQ[i].y)<=5.001),"within amount");
});
t("zero amount is a no-op",()=>{
  const r=roughenRing(SQ,0,20,1);
  a(r.length===SQ.length && r.every((q,i)=>q.x===SQ[i].x),"unchanged");
});
t("subdivision is capped (no runaway)",()=>{
  const huge=[P(0,0),P(100000,0),P(100000,10),P(0,10)];
  const r=roughenRing(huge,2,1,1);
  a(r.length<200,"capped, got "+r.length);
});
t("no NaN across settings",()=>{
  for(const amt of [0,1,50]) for(const d of [1,10,500])
    a(roughenRing(SQ,amt,d,5).every(q=>Number.isFinite(q.x)&&Number.isFinite(q.y)),amt+"/"+d);
});
console.log(`
${p} passed, ${f} failed`);
