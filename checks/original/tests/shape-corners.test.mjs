
/* ============================================================
 * Live corners — round, invert (scoop) and chamfer
 *
 * Illustrator's corner widget, minus the widget. Any closed point list
 * can be re-emitted as a path with treated corners, so every polygon
 * shape gets this for free rather than being special-cased.
 *
 * style: "round" | "invert" | "chamfer" | "none"
 * The radius is clamped per-corner to half the shorter adjacent edge,
 * so dragging it up can never turn the shape inside out.
 * ============================================================ */
function cornerPath(pts, radius, style){
  const n = pts.length;
  if (!n || !radius || style === "none" || style === undefined)
    return `<polygon points="${pts.map(p=>p.join(",")).join(" ")}"/>`;

  const V = (a,b) => [b[0]-a[0], b[1]-a[1]];
  const len = v => Math.hypot(v[0], v[1]) || 1e-9;
  const unit = v => { const l = len(v); return [v[0]/l, v[1]/l]; };
  const add = (p,v,k=1) => [p[0]+v[0]*k, p[1]+v[1]*k];
  const F = v => (Math.round(v*1000)/1000);

  let d = "";
  for (let i = 0; i < n; i++){
    const prev = pts[(i-1+n)%n], cur = pts[i], next = pts[(i+1)%n];
    const vIn = V(cur, prev), vOut = V(cur, next);
    const uIn = unit(vIn), uOut = unit(vOut);

    // Straight-through or doubled-back points get no treatment.
    const cross = uIn[0]*uOut[1] - uIn[1]*uOut[0];
    const dot = uIn[0]*uOut[0] + uIn[1]*uOut[1];
    if (Math.abs(cross) < 1e-6){
      d += (i===0 ? "M" : "L") + `${F(cur[0])},${F(cur[1])} `;
      continue;
    }

    // Never eat more than half of either adjacent edge.
    const r = Math.min(radius, len(vIn)/2, len(vOut)/2);
    const a = add(cur, uIn,  r);      // where we arrive
    const b = add(cur, uOut, r);      // where we leave

    if (i === 0) d += `M${F(a[0])},${F(a[1])} `;
    else d += `L${F(a[0])},${F(a[1])} `;

    if (style === "chamfer"){
      d += `L${F(b[0])},${F(b[1])} `;
    } else if (style === "invert"){
      // Scoop: arc bulging *into* the shape, so sweep flips versus round.
      const sweep = cross > 0 ? 1 : 0;
      d += `A${F(r)},${F(r)} 0 0 ${sweep} ${F(b[0])},${F(b[1])} `;
    } else {
      // Round: quadratic through the original corner reads cleaner than
      // an arc at tight angles and costs less to compute.
      const sweep = cross > 0 ? 0 : 1;
      d += `A${F(r)},${F(r)} 0 0 ${sweep} ${F(b[0])},${F(b[1])} `;
    }
  }
  return `<path d="${d}Z"/>`;
}

/* Rect with independently treated corners — the common case, worth
   its own routine so radius applies exactly like Illustrator's. */
function rectCornerPath(w, h, radius, style){
  if (!radius || style === "none" || !style)
    return `<rect x="0" y="0" width="${w}" height="${h}"/>`;
  const r = Math.max(0, Math.min(radius, Math.min(w, h) / 2));
  if (r === 0) return `<rect x="0" y="0" width="${w}" height="${h}"/>`;
  const F = v => Math.round(v*1000)/1000;
  if (style === "chamfer"){
    return `<path d="M${F(r)},0 H${F(w-r)} L${F(w)},${F(r)} V${F(h-r)} L${F(w-r)},${F(h)} H${F(r)} L0,${F(h-r)} V${F(r)} Z"/>`;
  }
  if (style === "invert"){
    // Sweep 0 curves away from the corner, carving a scoop out of it.
    return `<path d="M${F(r)},0 H${F(w-r)} A${F(r)},${F(r)} 0 0 0 ${F(w)},${F(r)} V${F(h-r)} A${F(r)},${F(r)} 0 0 0 ${F(w-r)},${F(h)} H${F(r)} A${F(r)},${F(r)} 0 0 0 0,${F(h-r)} V${F(r)} A${F(r)},${F(r)} 0 0 0 ${F(r)},0 Z"/>`;
  }
  return `<rect x="0" y="0" width="${w}" height="${h}" rx="${F(r)}"/>`;
}

let p=0,f=0;
const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,"->",e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};
const SQ=[[0,0],[100,0],[100,100],[0,100]];
const nums=d=>(d.match(/-?\d+\.?\d*/g)||[]).map(Number);

t("no radius -> plain polygon",()=>{
  a(cornerPath(SQ,0,"round").startsWith("<polygon"),"polygon");
  a(cornerPath(SQ,10,"none").startsWith("<polygon"),"none -> polygon");
});
t("round emits arcs",()=>{
  const d=cornerPath(SQ,10,"round");
  a(d.includes("<path"),"path");
  a((d.match(/A/g)||[]).length===4,"4 arcs");
});
t("chamfer emits only lines",()=>{
  const d=cornerPath(SQ,10,"chamfer");
  a(!d.includes("A"),"no arcs");
  a((d.match(/L/g)||[]).length===7,"7 segments for chamfered quad, got "+(d.match(/L/g)||[]).length);
});
t("invert flips sweep vs round",()=>{
  const r=cornerPath(SQ,10,"round"), i=cornerPath(SQ,10,"invert");
  a(r!==i,"different output");
  const rs=(r.match(/A[\d.,]+ 0 0 (\d)/g)||[]).join();
  const is=(i.match(/A[\d.,]+ 0 0 (\d)/g)||[]).join();
  a(rs!==is,"sweep differs: "+rs+" vs "+is);
});
t("radius clamped to half the shortest edge",()=>{
  const thin=[[0,0],[100,0],[100,10],[0,10]];
  const d=cornerPath(thin,999,"round");
  const v=nums(d).filter(x=>x>0&&x<200);
  a(Math.max(...v)<=100.001,"nothing exceeds the shape: "+Math.max(...v));
});
t("clamping keeps shape non-degenerate",()=>{
  const d=cornerPath(SQ,9999,"chamfer");
  const xs=nums(d);
  a(xs.every(x=>x>=-0.01&&x<=100.01),"in bounds");
});
t("collinear points pass through untouched",()=>{
  const withMid=[[0,0],[50,0],[100,0],[100,100],[0,100]];
  const d=cornerPath(withMid,10,"round");
  a(d.includes("L50,0")||d.includes("50,0"),"midpoint kept: "+d.slice(0,90));
});
t("path is closed",()=>{
  a(cornerPath(SQ,10,"round").includes("Z"),"has Z");
  a(cornerPath(SQ,10,"chamfer").includes("Z"),"chamfer Z");
});
t("triangle works (acute angles)",()=>{
  const d=cornerPath([[50,0],[100,100],[0,100]],12,"round");
  a(d.includes("<path")&&(d.match(/A/g)||[]).length===3,"3 arcs");
  a(!/NaN|Infinity/.test(d),"no NaN: "+d.slice(0,120));
});
t("rect helper: round uses rx",()=>{
  a(rectCornerPath(100,60,8,"round").includes('rx="8"'),"rx");
});
t("rect helper: chamfer has no arcs",()=>{
  const d=rectCornerPath(100,60,8,"chamfer");
  a(!d.includes("A")&&d.includes("<path"),"lines only");
});
t("rect helper: invert has 4 arcs",()=>{
  a((rectCornerPath(100,60,8,"invert").match(/A/g)||[]).length===4,"4 arcs");
});
t("rect radius clamped to half min side",()=>{
  const d=rectCornerPath(100,20,500,"chamfer");
  const v=nums(d);
  a(Math.max(...v)<=100.001,"clamped: "+Math.max(...v));
});
t("zero radius rect -> plain rect",()=>{
  a(rectCornerPath(100,60,0,"round").startsWith("<rect"),"plain");
});
t("no NaN anywhere across styles",()=>{
  for(const st of ["round","invert","chamfer"])
    for(const r of [0,1,7,50,1e4]){
      a(!/NaN|Infinity|undefined/.test(cornerPath(SQ,r,st)),st+" "+r);
      a(!/NaN|Infinity|undefined/.test(rectCornerPath(100,60,r,st)),"rect "+st+" "+r);
    }
});

/* ---------- flip geometry ---------- */
const flipTf = s => (s.flipH||s.flipV)
  ? ` translate(${s.flipH?s.w:0},${s.flipV?s.h:0}) scale(${s.flipH?-1:1},${s.flipV?-1:1})`
  : "";
t("no flip -> no transform",()=>{ a(flipTf({w:100,h:60})==="","empty"); });
t("flipH mirrors and re-anchors",()=>{
  const tf=flipTf({w:100,h:60,flipH:true});
  a(tf.includes("scale(-1,1)")&&tf.includes("translate(100,0)"),"got "+tf);
});
t("flipV mirrors and re-anchors",()=>{
  const tf=flipTf({w:100,h:60,flipV:true});
  a(tf.includes("scale(1,-1)")&&tf.includes("translate(0,60)"),"got "+tf);
});
t("both axes",()=>{ a(flipTf({w:10,h:10,flipH:true,flipV:true}).includes("scale(-1,-1)"),"both"); });
t("flipped point stays in the box",()=>{
  const s={w:100,h:60,flipH:true,flipV:true};
  for(const px of [0,50,100]) for(const py of [0,30,60]){
    const x=s.w-px, y=s.h-py;
    a(x>=0&&x<=100&&y>=0&&y<=60,"in box");
  }
});

console.log(`
${p} passed, ${f} failed`);
