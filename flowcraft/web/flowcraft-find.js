/* ============================================================
 * FCFind — Ctrl/Cmd+F across the current document.
 * With 60 shapes on a canvas, finding "auth service" by eye is
 * hopeless. Uses the collab adapter's element list + hit boxes.
 * ============================================================ */
export const FCFind = {
  _hits: [], _i: 0, _el: null, _adapter: null, _textOf: null,

  init({ adapter, textOf, focus }){
    this._adapter = adapter;
    this._textOf = textOf || (el => el.text || el.name || (el.props && el.props.text) || "");
    this._focus = focus;
    document.addEventListener("keydown", e => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f"){
        const t = e.target.tagName;
        if (t === "INPUT" || t === "TEXTAREA") return;   // let the field have it
        e.preventDefault(); e.stopPropagation();
        this.open();
      }
    }, true);
    return this;
  },

  open(){
    if (this._el){ this._el.style.display = "flex"; this._el.querySelector("input").focus(); return; }
    const w = document.createElement("div");
    w.id = "fcFind";
    w.style.cssText = `position:fixed;top:64px;right:18px;z-index:99995;display:flex;align-items:center;
      gap:8px;background:#fff;border:1px solid #E3E6EE;border-radius:11px;padding:7px 9px;
      box-shadow:0 8px 24px rgba(23,26,33,.16)`;
    w.innerHTML = `
      <input placeholder="Find in document…" aria-label="Find in document"
        style="width:190px;height:30px;padding:0 9px;border:1px solid #E3E6EE;border-radius:8px;font-size:13px;outline:none">
      <span id="fcFindN" style="font-size:11.5px;color:#8B93A5;min-width:44px;text-align:center">—</span>
      <button id="fcFindP" title="Previous" style="width:26px;height:26px;border:1px solid #E3E6EE;border-radius:7px;background:#fff;cursor:pointer">&#8593;</button>
      <button id="fcFindNx" title="Next" style="width:26px;height:26px;border:1px solid #E3E6EE;border-radius:7px;background:#fff;cursor:pointer">&#8595;</button>
      <button id="fcFindX" title="Close" style="width:26px;height:26px;border:1px solid #E3E6EE;border-radius:7px;background:#fff;cursor:pointer">&#10005;</button>`;
    document.body.appendChild(w);
    this._el = w;
    const inp = w.querySelector("input");
    inp.addEventListener("input", () => this.search(inp.value));
    inp.addEventListener("keydown", e => {
      e.stopPropagation();
      if (e.key === "Enter") this.step(e.shiftKey ? -1 : 1);
      if (e.key === "Escape") this.close();
    });
    w.querySelector("#fcFindNx").onclick = () => this.step(1);
    w.querySelector("#fcFindP").onclick  = () => this.step(-1);
    w.querySelector("#fcFindX").onclick  = () => this.close();
    inp.focus();
  },

  search(q){
    const els = this._adapter ? this._adapter.list() : [];
    const needle = String(q || "").trim().toLowerCase();
    this._hits = !needle ? [] :
      els.filter(el => String(this._textOf(el) || "").toLowerCase().includes(needle));
    this._i = 0;
    this._paintCount();
    if (this._hits.length) this._go(0);
  },

  step(d){
    if (!this._hits.length) return;
    this._i = (this._i + d + this._hits.length) % this._hits.length;
    this._paintCount();
    this._go(this._i);
  },

  _go(i){
    const el = this._hits[i];
    if (el && this._focus) { try { this._focus(el); } catch(e){} }
  },

  _paintCount(){
    const n = this._el && this._el.querySelector("#fcFindN");
    if (n) n.textContent = this._hits.length ? `${this._i+1} / ${this._hits.length}` : "none";
  },

  close(){ if (this._el){ this._el.style.display = "none"; } }
};
window.FCFind = FCFind;
