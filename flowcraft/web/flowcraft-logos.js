/* ============================================================
 * flowcraft-logos.js — "Logo from my folder"
 *
 * Papershelf cuts logos out of documents, cleans them and keeps them as
 * pictures in the folder "Logos and brands" (docs/TOGETHER.md, part 6a).
 * This window shows that folder. Without Papershelf it still works with
 * any pictures the reader puts there.
 * ============================================================ */
const css = `#fcLogos{border:0;padding:20px;border-radius:16px;width:min(720px,94vw);height:min(620px,88vh);background:var(--panel,var(--card,#fff));color:var(--ink,#171A21);box-shadow:0 24px 80px rgba(23,26,33,.35);font:14px/1.5 Inter,system-ui,sans-serif}
#fcLogos[open]{display:flex;flex-direction:column;gap:10px}#fcLogos::backdrop{background:rgba(23,26,33,.45)}#fcLogos h3{margin:0;font-size:17px}#fcLogos p{margin:0;color:var(--ink-2,#4A5160);overflow-wrap:anywhere}
#fcLogos input{height:38px;border:1px solid var(--line,#D3D8E3);border-radius:9px;padding:0 12px;background:var(--field,transparent);color:inherit;font:inherit}
#fcLogos .all{flex:1;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(128px,1fr));gap:10px;align-content:start;padding:2px}
#fcLogos .one{display:flex;flex-direction:column;gap:6px;align-items:center;padding:8px;border:1px solid var(--line,#E3E6EE);border-radius:11px;background:none;color:inherit;font:12.5px/1.3 inherit;font-family:inherit;cursor:pointer}
#fcLogos .one:hover,#fcLogos .one:focus-visible{border-color:#2F5BD8;outline:2px solid #2F5BD833}#fcLogos .one span.p{width:100%;height:78px;display:grid;place-items:center;border-radius:7px;background:#fff}#fcLogos .dark .one span.p{background:#17324a}
#fcLogos .one img{max-width:88%;max-height:66px}#fcLogos .one b{font-weight:500;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#fcLogos .bar{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;align-items:center}#fcLogos .bar label{margin-right:auto;display:flex;gap:7px;align-items:center}#fcLogos .bar input{height:auto}
#fcLogos .bar button{font:600 13.5px/1 inherit;font-family:inherit;min-height:38px;padding:0 15px;border-radius:9px;border:1px solid var(--line,#D3D8E3);background:none;color:inherit;cursor:pointer}`;
const fold = t => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** put(file): the picture goes onto the page as a file that was dropped would. */
export async function openLogos(put, toast = () => {}) {
  if (!document.getElementById("fcLogosCss")) { const s = document.createElement("style"); s.id = "fcLogosCss"; s.textContent = css; document.head.append(s); }
  document.getElementById("fcLogos")?.remove();
  const d = document.createElement("dialog"); d.id = "fcLogos"; d.setAttribute("aria-labelledby", "fcLogosT");
  d.innerHTML = `<h3 id="fcLogosT">Logo from my folder</h3><p data-say role="status">Looking…</p><input type="search" placeholder="Find a logo" aria-label="Find a logo"><div class="all"></div><div class="bar"><label><input type="checkbox"> On a dark ground</label><button data-again>Look again</button><button data-no>Close</button></div>`;
  document.body.append(d); const $ = s => d.querySelector(s), all = $(".all"), say = $("[data-say]"), q = $("input[type=search]"); let S = { rows: [], folder: "" };
  for (const t of ["keydown", "pointerdown", "wheel", "paste"]) d.addEventListener(t, e => e.stopPropagation());
  d.addEventListener("close", () => d.remove()); $("[data-no]").onclick = () => d.close(); $("input[type=checkbox]").onchange = e => all.classList.toggle("dark", e.target.checked);
  const draw = () => {
    const w = fold(q.value).split(/\s+/).filter(Boolean), rows = S.rows.filter(r => w.every(x => fold(r.name).includes(x)));
    all.replaceChildren(...rows.slice(0, 300).map(r => { const b = document.createElement("button"), p = document.createElement("span"), i = new Image(), n = document.createElement("b"); b.className = "one"; b.type = "button"; b.title = r.name; p.className = "p"; i.loading = "lazy"; i.alt = ""; i.src = `/logo/${encodeURIComponent(r.file)}?${r.at}`; p.append(i); n.textContent = r.name; n.dir = "auto"; b.append(p, n);
      b.onclick = async () => { b.disabled = true; try { const f = await fetch(i.src), x = await f.blob(); if (!f.ok) throw 0; await put(new File([x], r.file, { type: x.type || "image/png" })); d.close(); } catch { toast("This logo could not be opened"); b.disabled = false; } }; return b; }));
    say.textContent = S.rows.length ? rows.length ? `${rows.length} of ${S.rows.length} logos. Press one to put it on the page.` : "No logo has this name." : S.folder ? `The folder is empty: ${S.folder}. In Papershelf, open “Inside them”, then “Logos”, and let it look. You can also put pictures into the folder yourself.` : "There is no folder of logos yet. Papershelf makes it: open “Inside them”, then “Logos”.";
  };
  const load = async () => { try { S = await (await fetch("/api/logos", { cache: "no-store" })).json(); } catch { say.textContent = "FlowCraft does not answer. Start it again."; return; } draw(); };
  $("[data-again]").onclick = load; q.oninput = draw; d.showModal(); q.focus(); await load(); return d;
}
export const FCLogos = { open: openLogos }; if (typeof window !== "undefined") window.FCLogos = FCLogos;
