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

export const FCStarters = {
  _sets: {},
  _tool: null,
  _onPick: null,
  _shown: false,

  /** register(tool, [{id,name,note,svg,build}]) */
  register(tool, list) {
    this._sets[tool] = list;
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
    const s = (this._sets[this._tool] || []).find(x => x.id === want);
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

    const w = document.createElement("div");
    w.id = "fcStart";
    w.style.cssText = `position:fixed;inset:0;background:rgba(23,26,33,.45);z-index:99996;
      display:grid;place-items:center;padding:20px;backdrop-filter:blur(2px)`;
    w.innerHTML = `
      <div style="width:660px;max-width:94vw;max-height:88vh;overflow:auto;background:#fff;
                  border:1px solid #E3E6EE;border-radius:18px;box-shadow:0 24px 60px rgba(23,26,33,.3);padding:26px">
        <div style="display:flex;align-items:flex-start;gap:14px;margin-bottom:20px">
          <div style="flex:1">
            <h2 style="margin:0 0 5px;font-size:20px;color:#171A21;font-weight:700">Start with…</h2>
            <p style="margin:0;font-size:13.5px;color:#6B7385;line-height:1.5">
              Pick a starting point, or begin from a blank canvas. You can change anything later.
            </p>
          </div>
          <button id="fcStartX" aria-label="Close"
            style="width:32px;height:32px;border:1px solid #E3E6EE;border-radius:9px;background:#fff;
                   cursor:pointer;font-size:15px;color:#6B7385;flex-shrink:0">&#10005;</button>
        </div>

        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:12px">
          ${list.map(s => `
            <button class="fcStartCard" data-id="${esc(s.id)}"
              style="text-align:left;padding:0;border:1px solid #E3E6EE;border-radius:13px;background:#fff;
                     cursor:pointer;overflow:hidden;transition:border-color .15s,box-shadow .15s">
              <div style="height:96px;background:#F7F9FC;border-bottom:1px solid #EEF0F5;
                          display:grid;place-items:center;overflow:hidden">
                ${s.svg || `<span style="font-size:30px">${s.icon || "◻"}</span>`}
              </div>
              <div style="padding:11px 12px">
                <div style="font-size:13.5px;font-weight:650;color:#171A21">${esc(s.name)}</div>
                ${s.note ? `<div style="font-size:11.5px;color:#8B93A5;margin-top:3px;line-height:1.4">${esc(s.note)}</div>` : ""}
              </div>
            </button>`).join("")}
        </div>

        <div style="display:flex;align-items:center;gap:10px;margin-top:20px;padding-top:16px;border-top:1px solid #EEF0F5">
          <button class="fcStartCard" data-id="__blank"
            style="padding:9px 16px;border:1px solid #D3D8E3;border-radius:10px;background:#fff;
                   cursor:pointer;font-size:13.5px;font-weight:600;color:#171A21">
            Blank canvas
          </button>
          <span style="flex:1"></span>
          <span style="font-size:11.5px;color:#8B93A5">
            Press <kbd style="background:#F2F4F8;border:1px solid #E3E6EE;border-radius:4px;padding:1px 5px">Ctrl</kbd>
            <kbd style="background:#F2F4F8;border:1px solid #E3E6EE;border-radius:4px;padding:1px 5px">K</kbd>
            any time to search every command
          </span>
        </div>
      </div>`;
    document.body.appendChild(w);

    w.querySelectorAll(".fcStartCard").forEach(b => {
      b.addEventListener("mouseenter", () => {
        b.style.borderColor = "#3D6BFF";
        b.style.boxShadow = "0 4px 14px rgba(61,107,255,.14)";
      });
      b.addEventListener("mouseleave", () => {
        b.style.borderColor = "#E3E6EE";
        b.style.boxShadow = "none";
      });
      b.onclick = () => {
        const id = b.dataset.id;
        this.close();
        if (id === "__blank") return;
        const s = (this._sets[this._tool] || []).find(x => x.id === id);
        if (s && s.build) {
          try { s.build(); this._onPick && this._onPick(s); }
          catch (e) { console.warn("starter failed", e); }
        }
      };
    });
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
  open() { this._shown = true; this.show(); }
};

window.FCStarters = FCStarters;
