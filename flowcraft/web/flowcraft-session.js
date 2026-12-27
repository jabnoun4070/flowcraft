/* ============================================================
 * flowcraft-session.js — don't lose work to an accidental refresh
 *
 * The Data explorer is deliberately stateless on the server: datasets
 * stay on the device. That's a privacy win and a "my 200 MB CSV isn't
 * going anywhere" win, but it means a stray Cmd-R used to wipe an hour
 * of cleaning.
 *
 * This keeps the working state in IndexedDB — big enough for real
 * datasets, unlike localStorage's ~5 MB — and offers it back on reload.
 * ============================================================ */

const DB = "flowcraft-session";
const STORE = "state";
const VERSION = 1;

function open() {
  return new Promise((res, rej) => {
    if (!("indexedDB" in globalThis)) return rej(new Error("IndexedDB unavailable"));
    const rq = indexedDB.open(DB, VERSION);
    rq.onupgradeneeded = () => {
      const db = rq.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    rq.onsuccess = () => res(rq.result);
    rq.onerror = () => rej(rq.error || new Error("Could not open the session store"));
  });
}

async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      const rq = fn(store);
      t.oncomplete = () => res(rq && rq.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error("Session write aborted"));
    });
  } finally { db.close(); }
}

export const FCSession = {
  _timer: null,
  _dirty: false,
  _key: "data",

  /** Cheap size estimate so we can refuse to persist something absurd. */
  _tooBig(state) {
    try {
      const rows = state?.ds?.rows?.length || 0;
      const cols = state?.ds?.columns?.length || 0;
      return rows * cols > 4_000_000;         // ~4M cells
    } catch (e) { return false; }
  },

  async save(state, { key = this._key } = {}) {
    if (!state || !state.ds) return false;
    if (this._tooBig(state)) return false;    // silently skip; too large to be useful
    try {
      await tx("readwrite", s => s.put({
        savedAt: Date.now(),
        name: state.ds.name || "dataset",
        rows: state.ds.rows.length,
        cols: state.ds.columns.length,
        state
      }, key));
      return true;
    } catch (e) { return false; }
  },

  async load({ key = this._key } = {}) {
    try { return await tx("readonly", s => s.get(key)) || null; }
    catch (e) { return null; }
  },

  async clear({ key = this._key } = {}) {
    try { await tx("readwrite", s => s.delete(key)); return true; }
    catch (e) { return false; }
  },

  /**
   * Debounced autosave. Cleaning a big column fires many changes in a
   * row; we only want the last one.
   */
  schedule(getState, ms = 2500) {
    this._dirty = true;
    if (this._timer) clearTimeout(this._timer);
    this._timer = setTimeout(async () => {
      this._timer = null;
      if (!this._dirty) return;
      this._dirty = false;
      try { await this.save(getState()); } catch (e) {}
    }, ms);
  },

  /** Human-friendly age for the restore banner. */
  ago(ts) {
    const s = (Date.now() - ts) / 1000;
    if (s < 90) return "just now";
    if (s < 3600) return Math.round(s / 60) + " minutes ago";
    if (s < 86400) return Math.round(s / 3600) + " hours ago";
    return new Date(ts).toLocaleDateString();
  },

  /**
   * Show the restore prompt if a session exists and the page is empty.
   * onRestore(state) applies it; the banner removes itself either way.
   */
  async offerRestore({ onRestore, isEmpty }) {
    const rec = await this.load();
    if (!rec || !rec.state) return false;
    try { if (isEmpty && !isEmpty()) return false; } catch (e) { return false; }

    const bar = document.createElement("div");
    bar.id = "fcRestoreBar";
    bar.setAttribute("role", "status");
    bar.style.cssText = `position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:99997;
      display:flex;align-items:center;gap:14px;background:var(--card,#fff);
      border:1px solid var(--line,#E3E6EE);border-radius:13px;padding:12px 14px;
      box-shadow:0 10px 34px rgba(21,24,35,.16);max-width:min(560px,94vw);font-size:13.5px`;
    bar.innerHTML = `
      <div style="flex:1;line-height:1.45">
        <div style="font-weight:650;margin-bottom:2px">Restore your last session?</div>
        <div style="color:var(--ink-3,#8B93A5);font-size:12.5px">
          ${esc(rec.name)} — ${rec.rows.toLocaleString()} rows × ${rec.cols} columns, ${this.ago(rec.savedAt)}
        </div>
      </div>
      <button id="fcResNo" style="height:32px;padding:0 12px;border:1px solid var(--line,#E3E6EE);
        border-radius:9px;background:transparent;color:var(--ink-2,#4A5160);cursor:pointer;font-size:13px">Discard</button>
      <button id="fcResYes" style="height:32px;padding:0 14px;border:none;border-radius:9px;
        background:#3D6BFF;color:#fff;cursor:pointer;font-size:13px;font-weight:600">Restore</button>`;
    document.body.appendChild(bar);

    return new Promise(resolve => {
      bar.querySelector("#fcResYes").onclick = async () => {
        bar.remove();
        try { onRestore(rec.state); } catch (e) { console.warn("restore failed", e); }
        resolve(true);
      };
      bar.querySelector("#fcResNo").onclick = async () => {
        bar.remove();
        await this.clear();
        resolve(false);
      };
      // Don't nag forever.
      setTimeout(() => { if (document.body.contains(bar)) { bar.remove(); resolve(false); } }, 30000);
    });
  }
};

const esc = t => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

globalThis.FCSession = FCSession;
