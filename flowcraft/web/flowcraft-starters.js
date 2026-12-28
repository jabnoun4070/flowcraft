/* ============================================================
 * flowcraft-starters.js — the first sixty seconds
 *
 * A blank canvas is the worst possible first screen. This shows a
 * starter gallery whenever a document is new or empty, so the tools'
 * existing capabilities are reachable at the moment they're needed.
 *
 * Each tool registers a set of starters; picking one builds a real
 * document. "Blank canvas" is always available and just dismisses.
 * ============================================================ */

const esc = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* Read when the page opens: the first save cleans the address, and that is
   before the example is built. */
const WANTED = new URLSearchParams(location.search).get("starter");

const LOOK = `
#fcStart{position:fixed;inset:0;background:rgba(23,26,33,.45);z-index:99996;display:grid;place-items:center;padding:16px;backdrop-filter:blur(2px)}
#fcStart .gal{width:1080px;max-width:100%;height:760px;max-height:calc(100vh - 32px);display:flex;flex-direction:column;background:#fff;color:#171A21;border-radius:18px;box-shadow:0 24px 60px rgba(23,26,33,.3);overflow:hidden;font-family:Inter,system-ui,sans-serif}
#fcStart button{font:inherit;color:inherit;cursor:pointer;border:none;background:none}
#fcStart .gh{display:flex;align-items:center;gap:14px;padding:18px 20px 14px;border-bottom:1px solid #EEF0F5}
#fcStart h2{margin:0;font-size:20px;font-weight:700;flex:1}
#fcStart .gh input{width:270px;max-width:45vw;height:38px;padding:0 13px;border:1px solid #D3D8E3;border-radius:10px;font:inherit;font-size:14px;background:#fff;color:inherit}
#fcStart #fcStartX{width:36px;height:36px;border-radius:9px;font-size:15px;color:#5A6270} #fcStart #fcStartX:hover{background:#F2F4F8}
#fcStart .gb{flex:1;min-height:0;display:flex}
#fcStart nav{flex:0 0 168px;padding:14px 10px;display:flex;flex-direction:column;gap:2px;overflow:auto;border-right:1px solid #EEF0F5}
#fcStart nav button{display:flex;justify-content:space-between;gap:8px;padding:9px 12px;border-radius:9px;font-size:14px;font-weight:550;text-align:left}
#fcStart nav button:hover{background:#F2F4F8} #fcStart nav button.on{background:#EAF0FF;color:#2C50CC} #fcStart nav i{font-style:normal;font-size:12px;color:#8B93A5}
#fcStart .gg{flex:1;overflow:auto;padding:18px 20px 24px;display:grid;grid-template-columns:repeat(auto-fill,minmax(204px,1fr));gap:18px 16px;align-content:start}
#fcStart .gg p{grid-column:1/-1;color:#5A6270;font-size:14px}
#fcStart .fcStartCard{display:flex;flex-direction:column;text-align:left;padding:0;border-radius:12px;min-width:0}
#fcStart .gp{height:146px;margin-bottom:9px;border:1px solid #E3E6EE;border-radius:12px;background:#F3F5F9;display:grid;place-items:center;overflow:hidden;padding:7px;color:#8B93A5;font-size:34px;font-weight:300}
#fcStart .gp img{max-width:100%;max-height:130px;display:block;border-radius:3px;box-shadow:0 1px 5px rgba(23,26,33,.16)}
#fcStart .fcStartCard:hover .gp,#fcStart .fcStartCard:focus-visible .gp{border-color:#3D6BFF;box-shadow:0 0 0 2px rgba(61,107,255,.25)} #fcStart button:focus-visible{outline:none} #fcStart nav button:focus-visible,#fcStart .gf button:focus-visible,#fcStart #fcStartX:focus-visible{outline:2px solid #3D6BFF}
#fcStart b{font-size:13.5px;font-weight:650} #fcStart small{font-size:12px;color:#6B7385;margin-top:2px;line-height:1.35}
#fcStart .gf{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:12px 20px;border-top:1px solid #EEF0F5} #fcStart .gf button{padding:8px 13px;border:1px solid #D3D8E3;border-radius:9px;font-size:13px;font-weight:600} #fcStart .gf button:hover{border-color:#3D6BFF}
#fcStart .gf span{margin-left:auto;font-size:12px;color:#6B7385} #fcStart kbd{background:#F2F4F8;border:1px solid #E3E6EE;border-radius:4px;padding:1px 5px;font:inherit}
.dark #fcStart .gal{background:#1B1E27;color:#E7EAF1} .dark #fcStart .gh,.dark #fcStart .gf,.dark #fcStart nav{border-color:#2C3242} .dark #fcStart .gh input,.dark #fcStart .gf button{background:#232733;border-color:#3A4256} .dark #fcStart .gp{background:#262B38;border-color:#333A4B} .dark #fcStart nav button:hover,.dark #fcStart #fcStartX:hover{background:#262B38} .dark #fcStart nav button.on{background:#25345E;color:#C5D4FF} .dark #fcStart small,.dark #fcStart .gf span,.dark #fcStart nav i{color:#A3ABBD} .dark #fcStart kbd{background:#262B38;border-color:#3A4256}
@media (max-width:720px){ #fcStart .gb{flex-direction:column} #fcStart nav{flex:0 0 auto;flex-direction:row;border-right:none;border-bottom:1px solid #EEF0F5} #fcStart .gf span{display:none} }
`;

export const FCStarters = {
  _sets: {},
  _tool: null,
  _onPick: null,
  _shown: false,

  /** register(tool, [{id,name,note,svg,build}]) */
  register(tool, list, blank) {
    this._sets[tool] = list;
    if (blank) this._blank = blank;      // other ways to begin with nothing: a page of some size
    return this;
  },

  init({ tool, onPick, isEmpty }) {
    this._tool = tool;
    this._onPick = onPick;
    this._isEmpty = isEmpty;
    return this;
  },

  /**
   * Deep link from the hub: ?starter=<id> builds that starter directly,
   * skipping the gallery. Returns true if it handled things.
   */
  fromURL() {
    const want = WANTED || new URLSearchParams(location.search).get("starter");
    if (!want) return false;
    const now = { academic: "research", tabs: "shop", checkout: "shop" }[want] || want;      // names of earlier versions
    const s = (this._sets[this._tool] || []).find(x => x.id === want) || (this._sets[this._tool] || []).find(x => x.id === now);
    if (!s || !s.build) return false;
    this._shown = true;                     // don't also pop the gallery
    try { s.build(); this._onPick && this._onPick(s); return true; }
    catch (e) { console.warn("starter failed", e); return false; }
  },

  /** Show only when the doc is genuinely empty, and only once per load. */
  maybeShow() {
    if (this._shown) return false;
    if (!this._sets[this._tool] || !this._sets[this._tool].length) return false;
    try { if (this._isEmpty && !this._isEmpty()) return false; } catch (e) { return false; }
    this._shown = true;
    this.show();
    return true;
  },

  show() {
    const list = this._sets[this._tool] || [];
    if (document.getElementById("fcStart")) return;
    const tool = this._tool, cats = [...new Set(list.map(s => s.cat || "Examples"))];
    let cat = "", word = "";

    const w = document.createElement("div");
    w.id = "fcStart";
    w.innerHTML = `<style>${LOOK}</style>
      <div class="gal" role="dialog" aria-modal="true" aria-label="Start with a template">
        <div class="gh"><h2>Start with…</h2>
          <input id="fcStartFind" type="search" placeholder="Find among ${list.length} templates" aria-label="Find a template">
          <button id="fcStartX" aria-label="Close">&#10005;</button></div>
        <div class="gb"><nav id="fcStartCats"></nav><div class="gg" id="fcStartGrid"></div></div>
        <div class="gf">${(this._blank || []).map((b, i) => `<button data-blank="${i}">${esc(b.name)}</button>`).join("")}
          <span>Everything in a template can be changed. <kbd>Ctrl</kbd> <kbd>K</kbd> finds every command.</span></div>
      </div>`;
    document.body.appendChild(w);

    const pick = f => {
      /* Pro puts it on a new page. The others have one sheet, so it takes the place of what is there. */
      if (this._asked && f && tool !== "pro" && !(this._isEmpty && this._isEmpty()) && !confirm("The template takes the place of what is here now. Ctrl+Z brings it back. Go on?")) return;
      this.close(); try { f && f.build && f.build(); f && this._onPick && this._onPick(f); } catch (e) { console.warn("starter failed", e); } };
    const card = s => `
      <button class="fcStartCard" data-id="${esc(s.id)}" title="${esc(s.note || s.name)}">
        <span class="gp">${s.svg || `<img src="./templates/${esc(tool)}-${esc(s.id)}.webp" alt="" loading="lazy">`}</span>
        <b>${esc(s.name)}</b><small>${esc(s.note || "")}</small></button>`;
    const flat = t => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const paint = () => {
      const q = flat(word).split(/\s+/).filter(Boolean), hit = list.filter(s => (!cat || (s.cat || "Examples") === cat) && q.every(k => flat(`${s.name} ${s.note} ${s.cat} ${s.id}`).includes(k)));
      const nav = document.getElementById("fcStartCats"), grid = document.getElementById("fcStartGrid"); if (!nav || !grid) return;
      nav.innerHTML = [["", "All"], ...cats.map(c => [c, c])].map(([k, n]) => `<button data-cat="${esc(k)}"${k === cat ? ' class="on" aria-current="true"' : ""}>${esc(n)}<i>${k ? list.filter(s => (s.cat || "Examples") === k).length : list.length}</i></button>`).join("");
      grid.innerHTML = (!word && !cat ? `<button class="fcStartCard blank" data-id="__blank"><span class="gp">+</span><b>Blank</b><small>Begin with nothing</small></button>` : "")
        + (hit.map(card).join("") || `<p>Nothing is called “${esc(word)}”. Try another word, or choose All.</p>`);
    };
    paint();

    w.addEventListener("click", e => {
      const t = e.target.closest && e.target.closest("[data-id],[data-cat],[data-blank]"); if (!t) return;
      if (t.dataset.cat != null) { cat = t.dataset.cat; paint(); }
      else if (t.dataset.blank != null) pick(this._blank[+t.dataset.blank]);
      else if (t.dataset.id === "__blank") this.close();
      else pick(list.find(s => s.id === t.dataset.id));
    });
    const find = document.getElementById("fcStartFind");
    if (find) { find.addEventListener("input", () => { word = find.value; if (word) cat = ""; paint(); }); find.addEventListener("keydown", e => { if (e.key !== "Escape") e.stopPropagation(); }); }
    document.getElementById("fcStartX").onclick = () => this.close();
    w.addEventListener("mousedown", e => { if (e.target === w) this.close(); });
    document.addEventListener("keydown", this._escHandler = e => {
      if (e.key === "Escape") this.close();
    });
  },

  close() {
    const w = document.getElementById("fcStart");
    if (w) w.remove();
    if (this._escHandler) {
      document.removeEventListener("keydown", this._escHandler);
      this._escHandler = null;
    }
  },

  /** Re-open from the palette even when the doc isn't empty. */
  open() { this._shown = true; this._asked = true; this.show(); }
};

window.FCStarters = FCStarters;
