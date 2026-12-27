import {
  oneHotEncode, scaleColumn, binColumn, regexColumn, outlierBounds, handleOutliers,
  fingerprint, levenshtein, similarity, clusterValues, mergeValues,
  pearson, profile, redFlags, qualityScore, edaNarrative,
  latexEscape, toLatexTable, parseLatexTable, toPgfPlots,
  toPython, toSQL, toMarkdownTable, toSqlInserts, toJSONRows,
  exportPipeline, parsePipeline, planPipeline, uniqueName
} from "../flowcraft-dataml.js";

let pass=0, fail=0;
const t=(n,fn)=>{try{fn();console.log("PASS",n);pass++}catch(e){console.log("FAIL",n,"->",e.message);fail++}};
const a=(c,m)=>{if(!c)throw new Error(m)};
const near=(x,y,e=1e-6)=>Math.abs(x-y)<e;
const DS=(columns,rows)=>({name:"t",columns,rows});

/* ---------- one-hot ---------- */
t("OHE creates a column per level",()=>{
  const ds=DS(["colour","n"],[["red",1],["blue",2],["red",3]]);
  const r=oneHotEncode(ds,0);
  a(r.added.length===2,"2 dummies, got "+r.added);
  a(r.columns.length===3,"replaced original: "+r.columns);
  const red=r.columns.indexOf("colour_red");
  a(r.rows[0][red]===1 && r.rows[1][red]===0,"encoding correct");
});
t("OHE dropFirst omits the most common level",()=>{
  const ds=DS(["c"],[["a"],["a"],["b"],["c"]]);
  const r=oneHotEncode(ds,0,{dropFirst:true});
  a(!r.added.includes("c_a"),"most frequent dropped: "+r.added);
  a(r.added.length===2,"2 remain");
});
t("OHE topN caps and reports truncation",()=>{
  const rows=Array.from({length:30},(_,i)=>["v"+i]);
  const r=oneHotEncode(DS(["c"],rows),0,{topN:5});
  a(r.added.length===5,"capped at 5, got "+r.added.length);
  a(r.truncated===true,"flagged truncated");
});
t("OHE keepOriginal retains source column",()=>{
  const r=oneHotEncode(DS(["c"],[["x"],["y"]]),0,{keepOriginal:true});
  a(r.columns[0]==="c","original kept: "+r.columns);
});
t("OHE handles blanks as (missing)",()=>{
  const r=oneHotEncode(DS(["c"],[["a"],[""],[null]]),0);
  a(r.added.some(n=>n.includes("missing")),"missing level: "+r.added);
});

/* ---------- scaling ---------- */
t("min-max maps to [0,1]",()=>{
  const {rows}=scaleColumn(DS(["v"],[[10],[20],[30]]),0,"minmax");
  a(near(rows[0][0],0)&&near(rows[2][0],1)&&near(rows[1][0],0.5),JSON.stringify(rows));
});
t("z-score has mean 0",()=>{
  const {rows,stats}=scaleColumn(DS(["v"],[[2],[4],[6]]),0,"zscore");
  const m=rows.reduce((s,r)=>s+r[0],0)/3;
  a(near(m,0,1e-9),"mean "+m);
  a(near(stats.mean,4),"reported mean");
});
t("constant column scales to 0 not NaN",()=>{
  const {rows}=scaleColumn(DS(["v"],[[5],[5]]),0,"minmax");
  a(rows.every(r=>r[0]===0),"got "+JSON.stringify(rows));
});
t("scaling leaves non-numeric cells alone",()=>{
  const {rows}=scaleColumn(DS(["v"],[[10],["n/a"],[30]]),0,"minmax");
  a(rows[1][0]==="n/a","preserved: "+rows[1][0]);
});

/* ---------- binning ---------- */
t("equal-width bins",()=>{
  const r=binColumn(DS(["v"],[[0],[5],[10]]),0,{bins:2});
  a(r.edges.length===3,"3 edges");
  a(r.rows[0][1]!==r.rows[2][1],"different bins");
});
t("quantile bins split evenly",()=>{
  const rows=Array.from({length:100},(_,i)=>[i]);
  const r=binColumn(DS(["v"],rows),0,{bins:4,method:"quantile"});
  const counts={};
  for(const x of r.rows) counts[x[1]]=(counts[x[1]]||0)+1;
  a(Object.values(counts).every(c=>c>=20&&c<=30),"roughly even: "+JSON.stringify(counts));
});
t("max value lands in last bin, not outside",()=>{
  const r=binColumn(DS(["v"],[[0],[50],[100]]),0,{bins:2});
  a(r.rows[2][1]!=="","max assigned: "+r.rows[2][1]);
});
t("constant column can't be binned",()=>{
  a(binColumn(DS(["v"],[[7],[7]]),0,{bins:3})===null,"returns null");
});

/* ---------- regex ---------- */
t("regex extract pulls groups",()=>{
  const ds=DS(["email"],[["a@b.com"],["c@d.org"]]);
  const r=regexColumn(ds,0,"(\\w+)@(\\w+)",{mode:"extract"});
  a(r.added.length===2,"2 groups: "+JSON.stringify(r.added));
  a(r.rows[0][1]==="a"&&r.rows[0][2]==="b","values: "+JSON.stringify(r.rows[0]));
});
t("regex with no groups errors helpfully",()=>{
  const r=regexColumn(DS(["c"],[["x"]]),0,"\\w+",{mode:"extract"});
  a(r.error&&r.error.includes("capture group"),"got "+r.error);
});
t("invalid regex is caught",()=>{
  const r=regexColumn(DS(["c"],[["x"]]),0,"([unclosed",{mode:"extract"});
  a(r.error&&r.error.includes("isn't valid"),"got "+r.error);
});
t("regex match writes 1/0",()=>{
  const r=regexColumn(DS(["c"],[["cat"],["dog"]]),0,"^c",{mode:"match"});
  a(r.rows[0][1]===1&&r.rows[1][1]===0,JSON.stringify(r.rows));
});
t("regex replace rewrites in place",()=>{
  const r=regexColumn(DS(["c"],[["a-b"]]),0,"-",{mode:"replace",replacement:"_"});
  a(r.rows[0][0]==="a_b","got "+r.rows[0][0]);
});

/* ---------- outliers ---------- */
t("Tukey bounds",()=>{
  const b=outlierBounds(DS(["v"],[[1],[2],[3],[4],[100]].map(x=>x)),0);
  a(b.hi<100,"100 is outside: hi="+b.hi);
});
t("clip clamps to fences",()=>{
  const ds=DS(["v"],[[1],[2],[3],[4],[100]]);
  const r=handleOutliers(ds,0,"clip");
  a(r.affected===1,"one affected");
  a(r.rows[4][0]<100,"clamped to "+r.rows[4][0]);
});
t("nullify blanks the outlier",()=>{
  const r=handleOutliers(DS(["v"],[[1],[2],[3],[4],[100]]),0,"null");
  a(r.rows[4][0]==="","blanked");
});
t("filter drops the row",()=>{
  const r=handleOutliers(DS(["v"],[[1],[2],[3],[4],[100]]),0,"filter");
  a(r.rows.length===4,"dropped one, got "+r.rows.length);
});
t("filter keeps blank cells (missing != outlier)",()=>{
  const r=handleOutliers(DS(["v"],[[1],[2],[3],[4],[""],[100]]),0,"filter");
  a(r.rows.some(x=>x[0]===""),"blank retained");
});

/* ---------- fuzzy clustering ---------- */
t("fingerprint is order and case insensitive",()=>{
  a(fingerprint("New York")===fingerprint("york new "),"same");
  a(fingerprint("A.B.C")===fingerprint("a b c"),"punctuation");
});
t("levenshtein basics",()=>{
  a(levenshtein("kitten","sitting")===3,"classic = 3");
  a(levenshtein("abc","abc")===0,"identical");
});
t("clusters typos together",()=>{
  const c=clusterValues(["Apple","apple","aple","Banana","Banana"]);
  const apple=c.find(x=>x.members.some(m=>m.toLowerCase().startsWith("app")));
  a(apple&&apple.members.length>=2,"grouped: "+JSON.stringify(c.map(x=>x.members)));
});
t("canonical is the most frequent spelling",()=>{
  const c=clusterValues(["USA","USA","USA","usa"]);
  a(c[0].canonical==="USA","got "+c[0].canonical);
});
t("distinct values are not clustered",()=>{
  const c=clusterValues(["cat","dog","bird","fish"]);
  a(c.length===0,"no false clusters: "+JSON.stringify(c));
});
t("merge rewrites values",()=>{
  const r=mergeValues(DS(["c"],[["aple"],["Apple"]]),0,{aple:"Apple"});
  a(r.affected===1&&r.rows[0][0]==="Apple","merged");
});

/* ---------- diagnostics ---------- */
t("pearson r",()=>{
  a(near(pearson([1,2,3,4],[2,4,6,8]),1,1e-9),"perfect +");
  a(near(pearson([1,2,3,4],[4,3,2,1]),-1,1e-9),"perfect -");
});
t("flags high missingness",()=>{
  const rows=Array.from({length:10},(_,i)=>[i<7?"":"x", i]);
  const f=redFlags(DS(["sparse","n"],rows));
  a(f.some(x=>x.kind==="missing"),"flagged: "+JSON.stringify(f.map(x=>x.kind)));
});
t("flags constant column with a fix",()=>{
  const f=redFlags(DS(["c","n"],[["x",1],["x",2],["x",3]]));
  const c=f.find(x=>x.kind==="constant");
  a(c&&c.fix.op==="drop","fix offered: "+JSON.stringify(c&&c.fix));
});
t("flags collinearity",()=>{
  const rows=Array.from({length:20},(_,i)=>[i,i*2+0.001*i]);
  const f=redFlags(DS(["a","b"],rows));
  a(f.some(x=>x.kind==="collinear"),"flagged: "+JSON.stringify(f.map(x=>x.kind)));
});
t("flags pseudo-ID",()=>{
  const rows=Array.from({length:40},(_,i)=>["id-"+i,1]);
  const f=redFlags(DS(["uid","c"],rows));
  a(f.some(x=>x.kind==="pseudoid"),"flagged");
});
t("clean data raises no warnings",()=>{
  const rows=Array.from({length:30},(_,i)=>[i%7, (i*13)%11, "cat"+(i%4)]);
  const f=redFlags(DS(["a","b","c"],rows));
  a(!f.some(x=>x.level==="warn"),"no false alarms: "+JSON.stringify(f.map(x=>x.title)));
});
t("quality score: perfect data ~100",()=>{
  const rows=Array.from({length:20},(_,i)=>[i,"v"+i]);
  const q=qualityScore(DS(["a","b"],rows));
  a(q.score>=95,"got "+q.score+" "+JSON.stringify(q.parts));
});
t("quality score punishes missing + dupes",()=>{
  const rows=[["",""],["",""],["",""],["a","b"]];
  const q=qualityScore(DS(["x","y"],rows));
  a(q.score<70,"got "+q.score);
  a(q.dupes>=2,"dupes counted: "+q.dupes);
});
t("narrative mentions size and score",()=>{
  const n=edaNarrative(DS(["a","b"],[[1,2],[3,4],[5,6]])).join(" ");
  a(n.includes("3 rows")&&n.includes("2 columns"),"size: "+n.slice(0,80));
  a(/\d+\/100/.test(n),"score present");
});

/* ---------- LaTeX ---------- */
t("latex escapes specials",()=>{
  const e=latexEscape("50% & $5_x");
  a(e.includes("\\%")&&e.includes("\\&")&&e.includes("\\$")&&e.includes("\\_"),"got "+e);
});
t("booktabs table structure",()=>{
  const x=toLatexTable(DS(["a","b"],[[1,2]]),{caption:"Cap",label:"t1"});
  a(x.includes("\\toprule")&&x.includes("\\midrule")&&x.includes("\\bottomrule"),"rules");
  a(x.includes("\\caption{Cap}")&&x.includes("\\label{tab:t1}"),"caption/label");
  a(x.includes("\\begin{tabular}{rr}"),"numeric right-aligned");
});
t("latex bolds the max",()=>{
  const x=toLatexTable(DS(["v"],[[1],[9]]),{boldExtreme:"max",precision:0});
  a(x.includes("\\textbf{9}"),"bolded: "+x);
});
t("latex respects precision",()=>{
  const x=toLatexTable(DS(["v"],[[3.14159]]),{precision:3});
  a(x.includes("3.142"),"got "+x);
});
t("parse latex round-trips",()=>{
  const src=toLatexTable(DS(["name","score"],[["a",1],["b",2]]),{precision:0});
  const back=parseLatexTable(src);
  a(back.columns.length===2,"cols: "+JSON.stringify(back.columns));
  a(back.rows.length===2,"rows: "+JSON.stringify(back.rows));
  a(back.rows[0][0]==="a","value: "+back.rows[0][0]);
});
t("parse strips textbf and rules",()=>{
  const r=parseLatexTable(`\\begin{tabular}{ll}\\toprule \\textbf{A} & \\textbf{B} \\\\ \\midrule x & y \\\\ \\bottomrule\\end{tabular}`);
  a(r.columns[0]==="A"&&r.rows[0][1]==="y",JSON.stringify(r));
});
t("parse handles escaped ampersand",()=>{
  const r=parseLatexTable(`\\begin{tabular}{ll} A & B \\\\ R\\&D & x \\\\ \\end{tabular}`);
  a(r.rows[0][0]==="R&D","got "+JSON.stringify(r.rows[0]));
});
t("parse rejects non-tables",()=>{
  a(parseLatexTable("just some prose").error,"errors");
});
t("pgfplots scatter",()=>{
  const c=toPgfPlots({kind:"scatter",data:[{x:1,y:2},{x:3,y:4}],xlabel:"X"});
  a(c.includes("\\begin{tikzpicture}")&&c.includes("\\begin{axis}"),"structure");
  a(c.includes("(1,2)"),"coords");
  a(c.includes("only marks"),"scatter style");
});
t("pgfplots bar with text categories",()=>{
  const c=toPgfPlots({kind:"bar",data:[{label:"a",value:3},{label:"b",value:5}]});
  a(c.includes("symbolic x coords"),"symbolic axis");
  a(c.includes("ybar"),"bar style");
});
t("pgfplots escapes labels",()=>{
  const c=toPgfPlots({kind:"scatter",data:[],title:"50% of R&D"});
  a(c.includes("\\%")&&c.includes("\\&"),"escaped: "+c.slice(0,200));
});

/* ---------- codegen ---------- */
const RECIPE=[
  {text:"Dropped column x",spec:{op:"drop",col:"x"}},
  {text:"Renamed a to b",spec:{op:"rename",col:"a",to:"b"}},
  {text:"Scaled v",spec:{op:"scale",col:"v",method:"zscore"}},
  {text:"Something manual",spec:null},
];
t("pandas codegen",()=>{
  const c=toPython(RECIPE);
  a(c.includes("import pandas as pd"),"import");
  a(c.includes('drop(columns=["x"])'),"drop");
  a(c.includes('rename(columns={"a": "b"})'),"rename");
  a(c.includes(".mean()")&&c.includes(".std()"),"zscore");
});
t("codegen comments unsupported steps rather than lying",()=>{
  const c=toPython(RECIPE);
  a(c.includes("# Something manual"),"commented");
  a(c.includes("could not be expressed"),"warned: "+c.slice(0,300));
});
t("polars codegen",()=>{
  const c=toPython(RECIPE,{flavour:"polars"});
  a(c.includes("import polars as pl"),"import");
  a(c.includes('.drop("x")'),"drop");
});
t("SQL codegen",()=>{
  const s=toSQL(RECIPE,{table:"t"});
  a(s.includes("SELECT"),"select");
  a(s.includes('FROM "t"'),"from");
  a(s.includes("dropped"),"drop noted");
});
t("SQL where clauses",()=>{
  const s=toSQL([{text:"",spec:{op:"dropna",col:"e"}},{text:"",spec:{op:"filter",col:"n",cmp:">",value:5}}]);
  a(s.includes('"e" IS NOT NULL'),"not null");
  a(s.includes('"n" > 5'),"filter");
});
t("SQL escapes quotes in identifiers and strings",()=>{
  const s=toSQL([{text:"",spec:{op:"filter",col:'we"ird',cmp:"=",value:"O'Brien"}}]);
  a(s.includes('we""ird'),"identifier escaped");
  a(s.includes("O''Brien"),"string escaped");
});

/* ---------- clipboard ---------- */
t("markdown table escapes pipes",()=>{
  const m=toMarkdownTable(["a"],[["x|y"]]);
  a(m.includes("x\\|y"),"escaped: "+m);
});
t("sql inserts quote correctly",()=>{
  const s=toSqlInserts("t",["n","s"],[[1,"O'Brien"],[2,""]]);
  a(s.includes("(1, 'O''Brien')"),"numeric bare, string escaped");
  a(s.includes("(2, NULL)"),"blank -> NULL: "+s);
});
t("json rows keyed by column",()=>{
  const j=JSON.parse(toJSONRows(["a","b"],[[1,2]]));
  a(j[0].a===1&&j[0].b===2,JSON.stringify(j));
});

/* ---------- pipelines ---------- */
t("pipeline round-trips",()=>{
  const j=exportPipeline(RECIPE,{name:"P",columns:["x","a"]});
  const p=parsePipeline(j);
  a(!p.error,"parsed");
  a(p.name==="P"&&p.steps.length===4,"content");
  a(p.runnable===3&&p.skipped===1,"counts: "+p.runnable+"/"+p.skipped);
});
t("pipeline rejects foreign json",()=>{
  a(parsePipeline('{"hello":1}').error,"rejected");
  a(parsePipeline("not json").error,"bad json rejected");
});
t("plan flags columns that don't exist here",()=>{
  const p=parsePipeline(exportPipeline(RECIPE));
  const plan=planPipeline(p,["a","v"]);
  a(plan[0].status==="missing","x absent: "+JSON.stringify(plan[0]));
  a(plan[1].status==="ready","a present");
  a(plan[3].status==="skip","no spec");
});
t("uniqueName avoids collisions",()=>{
  a(uniqueName("a",["a"])==="a_2","got "+uniqueName("a",["a"]));
  a(uniqueName("a",["a","a_2"])==="a_3","chains");
});
console.log(`\n${pass} passed, ${fail} failed`);
