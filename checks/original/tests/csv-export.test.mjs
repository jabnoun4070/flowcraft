function toCSV(cols, rows, delim=","){
  const q = v => {
    const t = v===null||v===undefined ? "" : String(v);
    return /["\n\r]|^\s|\s$/.test(t) || t.includes(delim) ? '"'+t.replace(/"/g,'""')+'"' : t;
  };
  return [cols.map(q).join(delim), ...rows.map(r=>r.map(q).join(delim))].join("\r\n");
}
let p=0,f=0;const t=(n,fn)=>{try{fn();console.log("PASS",n);p++}catch(e){console.log("FAIL",n,"->",e.message);f++}};
const a=(c,m)=>{if(!c)throw new Error(m)};

t("commas quoted",()=>{const o=toCSV(["a"],[["x,y"]]);a(o.includes('"x,y"'),o);});
t("quotes doubled",()=>{const o=toCSV(["a"],[['say "hi"']]);a(o.includes('"say ""hi"""'),o);});
t("newlines quoted",()=>{const o=toCSV(["a"],[["line1\nline2"]]);a(o.includes('"line1\nline2"'),JSON.stringify(o));});
t("leading/trailing space preserved",()=>{const o=toCSV(["a"],[["  pad  "]]);a(o.includes('"  pad  "'),o);});
t("null/undefined -> empty",()=>{const o=toCSV(["a","b"],[[null,undefined]]);a(o.split("\r\n")[1]===",",JSON.stringify(o));});
t("plain values unquoted",()=>{const o=toCSV(["a"],[["plain"]]);a(o.split("\r\n")[1]==="plain",o);});
t("TSV: comma not quoted, tab is",()=>{
  const o=toCSV(["a"],[["x,y"]],"\t"); a(!o.includes('"x,y"'),"comma fine in tsv: "+o);
  const o2=toCSV(["a"],[["x\ty"]],"\t"); a(o2.includes('"x\ty"'),"tab quoted");});
t("CRLF row separator",()=>{a(toCSV(["a"],[["1"],["2"]]).split("\r\n").length===3,"3 lines");});
t("round-trips through a naive parser",()=>{
  const csv=toCSV(["n","note"],[["1",'has "quotes", and commas']]);
  // minimal RFC4180 parser
  const parse=s=>{const out=[];let row=[],cur="",q=false;
    for(let i=0;i<s.length;i++){const c=s[i];
      if(q){ if(c==='"'){ if(s[i+1]==='"'){cur+='"';i++;} else q=false; } else cur+=c; }
      else if(c==='"') q=true;
      else if(c===","){row.push(cur);cur="";}
      else if(c==="\r"&&s[i+1]==="\n"){row.push(cur);out.push(row);row=[];cur="";i++;}
      else cur+=c;}
    if(cur!==""||row.length){row.push(cur);out.push(row);} return out;};
  const back=parse(csv);
  a(back[1][1]==='has "quotes", and commas',"round trip: "+JSON.stringify(back[1]));
});
console.log(`\n${p} passed, ${f} failed`);
