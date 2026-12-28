/* ============================================================
 * flowcraft-shelf.js — "Put on my shelves"
 *
 * Papershelf is the library beside this program (docs/TOGETHER.md).
 * The project stays a file in the folder of projects; Papershelf reads
 * it there and shows it as a book. A PDF, a picture or a PowerPoint of it
 * can stand beside it.
 * ============================================================ */
import { FCExport } from "./flowcraft-export.js";
import { ask } from "./flowcraft-local.js";

const css = `#fcShelf{border:0;padding:20px;border-radius:16px;width:min(460px,92vw);max-height:90vh;overflow:auto;background:var(--panel,var(--card,#fff));color:var(--ink,#171A21);box-shadow:0 24px 80px rgba(23,26,33,.35);font:14px/1.5 Inter,system-ui,sans-serif}
#fcShelf [hidden]{display:none!important}
#fcShelf::backdrop{background:rgba(23,26,33,.45)}#fcShelf h3{margin:0 0 6px;font-size:17px}#fcShelf p{margin:0 0 12px;color:var(--ink-2,#4A5160)}#fcShelf .where{font-size:12.5px;overflow-wrap:anywhere;color:var(--ink-3,#6B7280)}
#fcShelf label{display:flex;gap:10px;align-items:flex-start;margin:0;padding:9px 0;cursor:pointer;border-top:1px solid var(--line,#E3E6EE)}#fcShelf label:first-of-type{border-top:0}#fcShelf label span{display:block;font-size:12.5px;color:var(--ink-3,#6B7280)}#fcShelf input{margin:4px 0 0;width:16px;height:16px;flex:none}
#fcShelf .bar{display:flex;flex-wrap:wrap;gap:8px;justify-content:flex-end;margin-top:16px}#fcShelf button,#fcShelf a.b{font:600 13.5px/1 inherit;font-family:inherit;min-height:38px;padding:0 15px;border-radius:9px;border:1px solid var(--line,#D3D8E3);background:transparent;color:inherit;cursor:pointer;display:inline-flex;align-items:center;text-decoration:none}
#fcShelf .go{background:#2F5BD8;border-color:#2F5BD8;color:#fff}#fcShelf button:disabled{opacity:.6;cursor:default}#fcShelf .say{min-height:1.5em;margin:12px 0 0;color:var(--ink,#171A21)}#fcShelf .bad{color:#B42318}`;
const esc = t => String(t ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

/** One export of what is on the screen, as a file that Papershelf can read. */
async function made(kind, app, title) {
  if (cfg.blob) return cfg.blob(kind);
  if (kind === "pptx") {
    const m = await import("./flowcraft-pptx-make.js");
    return (await m.makePptx({ app, fonts: "office", title, pages: app === "pro" ? window.doc.pages.map((_, i) => i) : null, tell() {} })).blob;
  }
  return FCExport.blob(kind);
}

let cfg = null;
export const FCShelf = {
  /** { tool, id(): string|null, title(): string, save(): Promise, blob?(kind): Promise<Blob>, only?: [kinds] } */
  init(c) { cfg = c; window.FCShelf = FCShelf; return this; },

  async open() {
    if (!document.getElementById("fcShelfCss")) { const s = document.createElement("style"); s.id = "fcShelfCss"; s.textContent = css; document.head.append(s); }
    let s; try { s = await ask("shelf"); } catch (e) { s = { found: false, bad: e.message }; }
    const d = document.createElement("dialog"); d.id = "fcShelf"; d.setAttribute("aria-labelledby", "fcShelfT");
    const one = cfg && cfg.id, deck = one && (cfg.tool === "pro" || cfg.tool === "poster"), pic = one && !!window.FC_EXPORT_SOURCE;
    let was = {}; try { was = JSON.parse(localStorage.getItem("fc-shelf") || "{}"); } catch { /* storage is off */ }
    const box = (k, name, say, on) => `<label><input type="checkbox" value="${k}" ${on ? "checked" : ""}><div>${name}<span>${say}</span></div></label>`;
    d.innerHTML = !s.found
      ? `<h3 id="fcShelfT">Put on my shelves</h3><p>Papershelf is a separate, free program: a library for all your documents, by the same author. It was not found on this computer.</p><p>With it, your drawings stand among your books, are found by their words, and open here again with one press.</p><div class="bar"><button data-no>Close</button><a class="b go" href="${esc(s.site || "https://github.com/jabnoun4070/papershelf")}" target="_blank" rel="noopener">See Papershelf</a></div>`
      : `<h3 id="fcShelfT">Put on my shelves</h3><p>${s.on ? (one ? "Your projects already stand in Papershelf, and their books are renewed after each change. Add a copy in another form if you want:" : "Your projects stand in Papershelf, and their books are renewed after each change.") : "All your FlowCraft projects will stand in Papershelf as books, and their books are renewed after each change. The files stay where they are."}</p>
        ${pic ? (cfg.only ? "" : box("pdf", "Also a PDF", "Words can be searched and marked", was.pdf)) + (deck ? box("pptx", "Also a PowerPoint", "Shapes stay editable", was.pptx) : "") + box("png", "Also a picture", "PNG, for documents and sheets", was.png) : ""}
        <p class="where">${esc(s.projects)}</p><p class="say" role="status"></p><div class="bar"><button data-no>Close</button>${s.opens ? "<button data-lib hidden>Open Papershelf</button>" : ""}${s.on && !pic ? "" : `<button class="go" data-ok>${s.on ? "Add these" : "Put on my shelves"}</button>`}</div>`;
    document.body.append(d);
    for (const t of ["keydown", "pointerdown", "wheel", "paste"]) d.addEventListener(t, e => e.stopPropagation());
    d.addEventListener("close", () => d.remove());
    d.querySelector("[data-no]").onclick = () => d.close();
    const say = d.querySelector(".say"), ok = d.querySelector("[data-ok]"), lib = d.querySelector("[data-lib]"), tell = (t, bad) => { say.textContent = t; say.classList.toggle("bad", !!bad); };
    if (lib) lib.onclick = async () => { try { await ask("shelf", { do: "open" }); d.close(); } catch (e) { tell(e.message, true); } };
    if (s.on && !pic && lib) lib.hidden = false;
    d.showModal(); (ok || d.querySelector("[data-no]")).focus();
    if (!ok) return d;
    ok.onclick = async () => {
      const kinds = [...d.querySelectorAll("input:checked")].map(i => i.value);
      if (pic) try { localStorage.setItem("fc-shelf", JSON.stringify(Object.fromEntries(kinds.map(k => [k, 1])))); } catch { /* storage is off */ }
      if (s.on && !kinds.length) return tell("Choose a form first. The project itself is already there.");
      ok.disabled = true;
      try {
        if (one) { tell("Saving the project…"); await cfg.save(); for (let n = 0; n < 20 && !cfg.id(); n++) await new Promise(r => setTimeout(r, 200)); if (!cfg.id()) throw new Error("The project could not be saved."); }
        for (const k of kinds) {
          tell({ pdf: "Making the PDF…", pptx: "Making the PowerPoint file…", png: "Making the picture…" }[k]);
          const b = await made(k, cfg.tool, cfg.title());
          if (!b) throw new Error("There is nothing to export yet.");
          const r = await fetch(`/api/shelf/${k}/${cfg.id()}`, { method: "POST", headers: { "Content-Type": "application/octet-stream", "X-FlowCraft": "1" }, body: b });
          if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The file could not be written.");
        }
        tell("Asking Papershelf…");
        const a = await ask("shelf", { do: "ask" });
        if (!a.ok) throw new Error(a.say || "Papershelf could not do it.");
        tell(a.hand ? "This Papershelf is an older version. Open it, go to Files, then Folders of the library, and add this folder: " + a.projects
          : a.later ? "Done. Papershelf is closed: the books come when it opens." : kinds.length || !s.on ? "Done. They stand on your shelves in a moment." : "Done.");
        if (lib) lib.hidden = false;
        ok.hidden = true;
      } catch (e) { console.warn("shelf", e); tell(e.message || String(e), true); ok.disabled = false; }
    };
    return d;
  }
};
