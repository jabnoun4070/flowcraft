/* Generate _sabotage-data-chart.json from the source.
 *
 * Rule 100: a sabotage anchor is source text quoted inside source text, and
 * hand-escaping it goes wrong in BOTH directions — silently, as SKIPs. The
 * anchors live here as ordinary JavaScript strings, this script COUNTS each
 * one in flowcraft-data.html, and it REFUSES to write if any occurs other than
 * exactly once. An escaping mistake therefore never reaches the runner.
 *
 *   node _mkanchors-data-chart.mjs          check and write
 *   node _mkanchors-data-chart.mjs --check  check only, write nothing
 *
 * Re-run after ANY edit to the chart path (rule 41).
 */
import { readFileSync, writeFileSync } from "node:fs";

const SRC = new URL("../flowcraft-data.html", import.meta.url);
const OUT = new URL("./_sabotage-data-chart.json", import.meta.url);
const src = readFileSync(SRC, "utf8");

/* CANARY (rule 36): one sabotage that MUST be caught, run before the others.
   A sweep that cannot reach its subject reports every sabotage as SURVIVED and
   looks like a broken suite. */
const canary = ["CANARY — every chart is an empty frame",
  [["function buildChart(){", "function buildChart(){ if (1) return \"<svg></svg>\";"]]];

/* Each entry: [label, [[from, to], …]]. A sabotage tests what it CHANGES, not
   what its label says (rule 17), so the labels are written from the diff. */
const sabotages = [

  /* ---- the frame and the refusals ---- */
  ["refusals draw a chart anyway instead of a message",
    [["const noData = msg => `<svg viewBox=\"0 0 ${W} ${H}\" width=\"${W}\"><text",
      "const noData = msg => `<svg viewBox=\"0 0 ${W} ${H}\" width=\"${W}\"><rect width=\"9\" height=\"9\"/><text"]]],
  ["the chart plots every row instead of the filtered view",
    [["  const c = plotCfg, idx = viewIdx();",
      "  const c = plotCfg, idx = ds.rows.map((_,i)=>i);"]]],

  /* ---- histogram ---- */
  /* sparkHist on the overview tab bins with a byte-identical line, and
     correctly, so a one-line anchor here patches the wrong function and the
     sweep reports a hole that is not there (rules 14 and 38). Widened onto
     `bins=c.bins`, which belongs to buildChart alone. */
  ["hist: the top value falls outside the bin array",
    [["bins=c.bins;\n    const counts=new Array(bins).fill(0);\n    for (const v of ns) counts[Math.min(bins-1,Math.floor((v-lo)/span*bins))]++;",
      "bins=c.bins;\n    const counts=new Array(bins).fill(0);\n    for (const v of ns) counts[Math.floor((v-lo)/span*bins)]++;"]]],
  ["hist: bin membership is computed against one bin too few",
    [["bins=c.bins;\n    const counts=new Array(bins).fill(0);\n    for (const v of ns) counts[Math.min(bins-1,Math.floor((v-lo)/span*bins))]++;",
      "bins=c.bins;\n    const counts=new Array(bins).fill(0);\n    for (const v of ns) counts[Math.min(bins-1,Math.floor((v-lo)/span*(bins-1)))]++;"]]],
  ["hist: the extent is taken over the whole column, not the view",
    [["    const ns = X(c.x).map(toNum).filter(v=>v!==null);",
      "    const ns = ds.rows.map(r=>r[c.x]).map(toNum).filter(v=>v!==null);"]]],
  ["hist: bar heights ignore the tallest bin and are all full height",
    [["      const bw=iw/bins, h=(cnt/Math.max(1,my))*ih;",
      "      const bw=iw/bins, h=ih;"]]],
  ["hist: the tooltip reports the whole range for every bin",
    [["<title>${fmt(lo+span*i/bins)} – ${fmt(lo+span*(i+1)/bins)}: ${cnt}</title>",
      "<title>${fmt(lo)} – ${fmt(hi)}: ${cnt}</title>"]]],
  ["hist: the x scale is anchored on zero rather than on the data's minimum",
    [["    const xt = niceTicks(lo,hi,7).map(t=>[t, M.l+(t-lo)/span*iw]);",
      "    const xt = niceTicks(lo,hi,7).map(t=>[t, M.l+t/span*iw]);"]]],
  ["hist: the extent is spread into an argument list again",
    [["    const [lo,hi]=extent(ns), span=(hi-lo)||1, bins=c.bins;",
      "    const lo=Math.min(...ns), hi=Math.max(...ns), span=(hi-lo)||1, bins=c.bins;"]]],
  ["extent reports only the low end, leaving the high end at -Infinity",
    [["  for (const v of xs){ if (v < lo) lo = v; if (v > hi) hi = v; }",
      "  for (const v of xs){ if (v < lo) lo = v; }"]]],

  /* ---- bar ---- */
  /* Re-anchored in D6: the grouping moved into groupRows(), which the bar
     chart and the Aggregate operation now share (rule 42), so these sabotages
     hit the shared function and prove BOTH consumers see it. */
  ["the aggregate is replaced by the row count everywhere",
    [["    values: specs.map(sp => sp.col < 0 ? ris.length\n      : agg(ris.map(ri => toNum(ds.rows[ri][sp.col])), sp.kind)),",
      "    values: specs.map(sp => ris.length),"]]],
  ["a group's rows are collected but the aggregate reads the wrong column",
    [["      : agg(ris.map(ri => toNum(ds.rows[ri][sp.col])), sp.kind)),",
      "      : agg(ris.map(ri => toNum(ds.rows[ri][0])), sp.kind)),"]]],
  ["bar: entries are sorted ascending, so topN keeps the smallest",
    [["    entries.sort((a,b)=>b[1]-a[1]);", "    entries.sort((a,b)=>a[1]-b[1]);"]]],
  ["bar: topN does not truncate",
    [["    entries = entries.slice(0, c.topN);", "    entries = entries.slice(0);"]]],
  /* The four Math.min(0,mn) wrappers were deleted in D4 as unreachable by
     identity (rules 42, 93, 110): `mn` is seeded with 0, so they could never
     differ from it. The reachable version of the same fault is dropping the
     SEED, which is where the clamp now lives. */
  ["bar: the value axis no longer includes zero",
    [["mn = Math.min(...entries.map(e=>e[1]), 0);", "mn = Math.min(...entries.map(e=>e[1]));"]]],
  ["bar: a negative bar is drawn from the axis top rather than from zero",
    [["      const y0=Math.min(zero,py), hh=Math.abs(zero-py);",
      "      const y0=Math.min(M.t,py), hh=Math.abs(M.t-py);"]]],
  ["category keys are not trimmed, so \" x\" and \"x\" are two groups",
    [["    const k = String(ds.rows[ri][keyCol]).trim() || \"(empty)\";",
      "    const k = String(ds.rows[ri][keyCol]) || \"(empty)\";"]]],
  ["bar: groups whose aggregate is null are plotted anyway",
    [[".filter(e=>e[1]!=null);", ";"]]],
  ["bar: the tooltip reports the category's row count rather than its value",
    [["<title>${esc(k)}: ${fmt(val)}</title>", "<title>${esc(k)}: ${fmt(i)}</title>"]]],

  /* ---- line ---- */
  ["line: points are drawn in row order rather than in x order",
    [["      const pts = [...mp.entries()].map(([x,ys])=>[x, agg(ys,c.agg)]).sort((a,b)=>a[0]-b[0]);",
      "      const pts = [...mp.entries()].map(([x,ys])=>[x, agg(ys,c.agg)]);"]]],
  ["line: duplicate x values take the first y instead of the aggregate",
    [["      const pts = [...mp.entries()].map(([x,ys])=>[x, agg(ys,c.agg)]).sort((a,b)=>a[0]-b[0]);",
      "      const pts = [...mp.entries()].map(([x,ys])=>[x, ys[0]]).sort((a,b)=>a[0]-b[0]);"]]],
  ["line: every row lands in the first series",
    [["      const si = serCol>=0 ? serKeys.indexOf(String(ds.rows[ri][serCol]).trim()) : 0;\n      if (si<0) continue;\n      if (!seriesData[si].has(x))",
      "      const si = 0;\n      if (si<0) continue;\n      if (!seriesData[si].has(x))"]]],
  ["line: every series is drawn in the same colour",
    [["      const col = PALETTE[si%PALETTE.length];", "      const col = PALETTE[0];"]]],
  ["line: a date x column is read as a number",
    [["    const toX = v => isDate ? Date.parse(v) : toNum(v);", "    const toX = v => toNum(v);"]]],
  ["line: the date axis is labelled with the raw timestamp",
    [["    const fx = isDate ? (t=>new Date(t).toISOString().slice(0,10)) : fmt;",
      "    const fx = fmt;"]]],
  ["line: the value axis no longer includes zero",
    [["const [lox,hix]=extent(allX), [loyData,hiy]=extent(allY), loy=Math.min(loyData,0);",
      "const [lox,hix]=extent(allX), [loyData,hiy]=extent(allY), loy=loyData;"]]],
  ["line: the extent is spread into an argument list again",
    [["const [lox,hix]=extent(allX), [loyData,hiy]=extent(allY), loy=Math.min(loyData,0);",
      "const lox=Math.min(...allX), hix=Math.max(...allX), loy=Math.min(...allY,0), hiy=Math.max(...allY);"]]],

  /* ---- scatter ---- */
  ["scatter: rows with a missing coordinate are plotted at zero",
    [["      if (x===null||y===null) continue;\n      const si = serCol>=0 ? serKeys.indexOf(String(ds.rows[ri][serCol]).trim()) : 0;",
      "      const si = serCol>=0 ? serKeys.indexOf(String(ds.rows[ri][serCol]).trim()) : 0;"]]],
  ["scatter: the sampling ceiling is not applied",
    [["    if (pts.length>3000){ // sample for speed & clarity",
      "    if (pts.length>3000 && false){ // sample for speed & clarity"]]],
  ["scatter: x and y are swapped in the Pearson annotation's inputs",
    [["      const r = pearson(pts.map(p=>p[0]), pts.map(p=>p[1]));",
      "      const r = pearson(pts.map(p=>p[1]), pts.map(p=>p[1]));"]]],
  ["scatter: r is reported as a magnitude, losing the sign",
    [["m += `<text x=\"${W-M.r}\" y=\"16\" font-size=\"11\" text-anchor=\"end\" fill=\"#4A5160\">r = ${r.toFixed(3)}</text>`;",
      "m += `<text x=\"${W-M.r}\" y=\"16\" font-size=\"11\" text-anchor=\"end\" fill=\"#4A5160\">r = ${Math.abs(r).toFixed(3)}</text>`;"]]],
  ["scatter: a grouped scatter reports the pooled r instead of a legend",
    [["    } else m += legend(serKeys.map((k,i)=>[k||\"(empty)\",PALETTE[i%PALETTE.length]]), W);\n    m += `<text x=\"${M.l}\" y=\"16\" font-size=\"12\" font-weight=\"700\" fill=\"#171A21\">${esc(ds.columns[c.y])} vs",
      "    }\n    m += `<text x=\"${M.l}\" y=\"16\" font-size=\"12\" font-weight=\"700\" fill=\"#171A21\">${esc(ds.columns[c.y])} vs"]]],
  ["scatter: every point is drawn in the first series colour",
    [["fill=\"${PALETTE[si%PALETTE.length]}\" opacity=\".55\">", "fill=\"${PALETTE[0]}\" opacity=\".55\">"]]],
  ["scatter: the y scale is anchored on zero rather than on the data's minimum",
    [["    const sx=x=>M.l+(x-lox)/((hix-lox)||1)*iw, sy=y=>M.t+ih-(y-loy)/((hiy-loy)||1)*ih;",
      "    const sx=x=>M.l+(x-lox)/((hix-lox)||1)*iw, sy=y=>M.t+ih-y/((hiy-loy)||1)*ih;"]]],

  /* ---- box ---- */
  ["box: Q1 and Q3 are swapped",
    [["      const q1=quantile(s,.25), med=quantile(s,.5), q3=quantile(s,.75), iqr=q3-q1;",
      "      const q1=quantile(s,.75), med=quantile(s,.5), q3=quantile(s,.25), iqr=q1-q3;"]]],
  ["box: the median is reported as the mean of the quartiles",
    [["      const q1=quantile(s,.25), med=quantile(s,.5), q3=quantile(s,.75), iqr=q3-q1;",
      "      const q1=quantile(s,.25), med=(quantile(s,.25)+quantile(s,.75))/2, q3=quantile(s,.75), iqr=q3-q1;"]]],
  ["box: the whiskers run to the fences even where no data reaches them",
    [["      const lo=Math.max(s[0], q1-1.5*iqr), hi=Math.min(s[s.length-1], q3+1.5*iqr);",
      "      const lo=q1-1.5*iqr, hi=q3+1.5*iqr;"]]],
  ["box: nothing is ever marked an outlier",
    [["      const outs=s.filter(v=>v<lo||v>hi).slice(0,150);", "      const outs=[];"]]],
  ["box: groups are ordered by name rather than by size",
    [["    let entries = [...groups.entries()].sort((a,b)=>b[1].length-a[1].length).slice(0,12);",
      "    let entries = [...groups.entries()].sort((a,b)=>String(a[0]).localeCompare(String(b[0]))).slice(0,12);"]]],
  ["box: the group cap is lifted",
    [["    let entries = [...groups.entries()].sort((a,b)=>b[1].length-a[1].length).slice(0,12);",
      "    let entries = [...groups.entries()].sort((a,b)=>b[1].length-a[1].length).slice(0,999);"]]],
  ["box: every group reports the whole dataset's count",
    [["      return {k,q1,med,q3,lo,hi,outs,n:s.length,min:s[0],max:s[s.length-1]};",
      "      return {k,q1,med,q3,lo,hi,outs,n:ds.rows.length,min:s[0],max:s[s.length-1]};"]]],

  /* ---- pie ---- */
  ["pie: slice angles are equal rather than proportional to the counts",
    [["      const a1=a0+cnt/total*2*Math.PI;", "      const a1=a0+2*Math.PI/entries.length;"]]],
  ["pie: the large-arc flag is never set, so slices over 180 degrees invert",
    [["      const large=(a1-a0)>Math.PI?1:0;", "      const large=0;"]]],
  ["pie: the leftover categories are dropped instead of folded into Other",
    [["      const rest=entries.slice(topN).reduce((a,e)=>a+e[1],0);\n      entries=entries.slice(0,topN); entries.push([\"Other\",rest]);",
      "      entries=entries.slice(0,topN);"]]],
  ["pie: Other carries the count of one leftover rather than their sum",
    [["      const rest=entries.slice(topN).reduce((a,e)=>a+e[1],0);",
      "      const rest=entries[topN][1];"]]],
  ["pie: percentages are taken against the row count, not the plotted total",
    [["    const total=entries.reduce((a,e)=>a+e[1],0);", "    const total=idx.length+1;"]]],
  ["pie: donut mode draws a filled slice",
    [["    const cx=W/2-90, cy=H/2+8, R=Math.min(iw,ih)/2-8, r0=c.donut?R*.55:0;",
      "    const cx=W/2-90, cy=H/2+8, R=Math.min(iw,ih)/2-8, r0=0;"]]],
  ["pie: categories are not sorted, so topN keeps whichever came first",
    [["    let entries=[...freq.entries()].sort((a,b)=>b[1]-a[1]);",
      "    let entries=[...freq.entries()];"]]],

  /* ---- correlation heatmap ---- */
  ["corr: the heatmap reads the whole table instead of the view",
    [["  const vals = numCols.map(i=>idx.map(ri=>toNum(ds.rows[ri][i])));",
      "  const vals = numCols.map(i=>ds.rows.map(r=>toNum(r[i])));"]]],
  ["corr: the plots tab stops passing the view to the heatmap",
    [["    return corrSVG(numCols, idx);", "    return corrSVG(numCols, ds.rows.map((_,i)=>i));"]]],
  ["corr: the overview follows the table's filter",
    [["id=\"corrHost\">${corrSVG(numCols, ds.rows.map((_,i)=>i))}</div>",
      "id=\"corrHost\">${corrSVG(numCols, viewIdx())}</div>"]]],
  /* corrSVG hands pearson the whole column pair and relies on ITS pairwise
     cleaning, so the fault now lives one function away. Rule 77: the sabotage
     is filed against the suite that can SEE the claim — data-chart asserts a
     blank cell is paired away, so it is swept here as well as in
     _sabotage-data-stats.json, which runs a different suite. */
  ["corr: pearson stops dropping unusable values pairwise",
    [["    const x=toNum(xs[i]), y=toNum(ys[i]);\n    if (x!==null && y!==null){ a.push(x); b.push(y); }",
      "    a.push(xs[i]); b.push(ys[i]);"]]],
  ["corr: the column pair is passed to pearson in the wrong order of columns",
    [["      else r = pearson(vals[a], vals[b]);", "      else r = pearson(vals[a], vals[a]);"]]],
  ["corr: the diagonal is computed rather than being one",
    [["      if (a===b) r=1;", "      if (a===b) r=0;"]]],
  ["corr: every cell reports the first column pair",
    [["      else r = pearson(vals[a], vals[b]);", "      else r = pearson(vals[0], vals[0]);"]]],
  ["corr: a refused coefficient is printed as a number anyway",
    [["<text x=\"${lab+b*cell+(cell-2)/2}\" y=\"${lab+a*cell+cell/2+2}\" font-size=\"${cell>44?10:8.5}\" text-anchor=\"middle\" fill=\"${tc}\">${r==null?\"—\":r.toFixed(2)}</text>",
      "<text x=\"${lab+b*cell+(cell-2)/2}\" y=\"${lab+a*cell+cell/2+2}\" font-size=\"${cell>44?10:8.5}\" text-anchor=\"middle\" fill=\"${tc}\">${(r||0).toFixed(2)}</text>"]]],
  ["corr: a single numeric column is given a matrix",
    [["    if (numCols.length<2) return noData(\"Need at least two numeric columns\");",
      "    if (numCols.length<0) return noData(\"Need at least two numeric columns\");"]]],

  /* ---- escaping, and the four labels that reach esc() only via axes() ---- */
  ["esc no longer escapes angle brackets",
    [[".replace(/&/g, \"&amp;\").replace(/</g, \"&lt;\").replace(/>/g, \"&gt;\")",
      ".replace(/&/g, \"&amp;\")"]]],
  ["axes: the axis labels are interpolated without escaping",
    [["  if (xLab) m += `<text x=\"${(M.l+W-M.r)/2}\" y=\"${H-6}\" font-size=\"11\" font-weight=\"600\" text-anchor=\"middle\" fill=\"#4A5160\">${esc(xLab)}</text>`;",
      "  if (xLab) m += `<text x=\"${(M.l+W-M.r)/2}\" y=\"${H-6}\" font-size=\"11\" font-weight=\"600\" text-anchor=\"middle\" fill=\"#4A5160\">${xLab}</text>`;"]]],
  ["bar: the category label is interpolated without escaping",
    [["m += `<text x=\"${M.l+i*bw+bw/2}\" y=\"${H-M.b+16}\" font-size=\"10\" text-anchor=\"middle\" fill=\"#6B7280\">${esc(lab)}<title>${esc(k)}</title></text>`;",
      "m += `<text x=\"${M.l+i*bw+bw/2}\" y=\"${H-M.b+16}\" font-size=\"10\" text-anchor=\"middle\" fill=\"#6B7280\">${lab}<title>${k}</title></text>`;"]]],
  ["pie: the legend label is interpolated without escaping",
    [["<text x=\"${W-235}\" y=\"${y}\" font-size=\"11\" fill=\"#171A21\">${esc(k.length>22?k.slice(0,21)+\"…\":k)}</text>",
      "<text x=\"${W-235}\" y=\"${y}\" font-size=\"11\" fill=\"#171A21\">${k.length>22?k.slice(0,21)+\"…\":k}</text>"]]],
  ["legend: the series name is interpolated without escaping",
    [["<text x=\"${cx+13}\" y=\"16\" font-size=\"10\" fill=\"#4A5160\">${esc(p.name)}</text>",
      "<text x=\"${cx+13}\" y=\"16\" font-size=\"10\" fill=\"#4A5160\">${p.name}</text>"]]],
  ["corr: the column name is interpolated without escaping",
    [["<title>${esc(ds.columns[numCols[a]])} × ${esc(ds.columns[numCols[b]])}: ${r==null?\"—\":r.toFixed(3)}</title>",
      "<title>${ds.columns[numCols[a]]} × ${ds.columns[numCols[b]]}: ${r==null?\"—\":r.toFixed(3)}</title>"]]],

  /* ---- the caps that keep the remaining spreads unreachable (rule 110) ----
     Each is unreachable-by-cap today and becomes a RangeError the moment the
     cap is raised, so the pair — raise the cap AND keep the spread — is the
     sabotage, not the spread on its own (rule 98). */
  ["the scatter sample ceiling is raised past the argument-list limit",
    [["    if (pts.length>3000){ // sample for speed & clarity",
      "    if (pts.length>3000000){ // sample for speed & clarity"]]],
  ["the topN slider's ceiling is raised past the argument-list limit",
    [["<div class=\"frow\"><label>Top N</label><input type=\"range\" min=\"3\" max=\"30\" data-pc=\"topN\"",
      "<div class=\"frow\"><label>Top N</label><input type=\"range\" min=\"3\" max=\"300000\" data-pc=\"topN\""]]],
];

let bad = 0;
for (const [name, reps] of [canary, ...sabotages])
  for (const [from] of reps){
    const n = src.split(from).length - 1;
    if (n !== 1){ bad++; console.log(`occurs ${n}x — ${name}\n    ${JSON.stringify(from.slice(0, 120))}`); }
  }

if (bad){
  console.error(`\nREFUSING TO WRITE — ${bad} anchor(s) do not occur exactly once in the source.`);
  process.exit(1);
}
console.log(`all ${1 + sabotages.length} entries anchor exactly once`);
if (process.argv.includes("--check")) process.exit(0);
writeFileSync(OUT, JSON.stringify({ canary, sabotages }, null, 1) + "\n");
console.log(`wrote ${OUT.pathname.split("/").pop()} — ${sabotages.length} sabotages`);
