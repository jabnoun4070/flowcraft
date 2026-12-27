/* ============================================================
 * flowcraft-transform.js — Illustrator's duplication muscle memory
 *
 * The single most-missed shortcut from Illustrator is Transform Again
 * (Cmd/Ctrl+D): move something once, then repeat that exact move as many
 * times as you like. Combined with Alt+drag it's how you build a row of
 * evenly spaced items in two seconds instead of twenty.
 *
 * This module is deliberately tool-agnostic. Each tool hands it a small
 * adapter describing how to duplicate a selection and how to move it;
 * everything else — remembering the last delta, repeating it, the
 * step-and-repeat dialog, mirroring — lives here.
 *
 * Adapter shape:
 *   {
 *     hasSelection() -> bool
 *     selection()    -> ids[]      (current selection, for non-copy repeats)
 *     select(ids)                  (re-select; needed so step-and-repeat
 *                                   clones the original each time)
 *     duplicate()    -> newIds[]   (clone selection, select the clones)
 *     move(ids, dx, dy)            (move by canvas units)
 *     bounds(ids)    -> {x,y,w,h}  (optional, for mirroring)
 *     mirror(ids, axis, cx, cy)    (optional)
 *     pushHistory()                (optional but strongly advised)
 *     commit()                     (re-render + mark dirty)
 *     toast(msg)                   (optional)
 *   }
 * ============================================================ */

export const FCTransform = {
  _a: null,
  /** The last movement worth repeating: {dx, dy, duplicated}. */
  _last: null,

  init(adapter) {
    this._a = adapter;
    this._bindKeys();
    return this;
  },

  /**
   * Tools call this after any drag that moved a selection, so Ctrl+D
   * knows what "again" means. `duplicated` records whether the drag was
   * an Alt+drag copy — repeating a copy should also copy.
   */
  record(dx, dy, duplicated = false) {
    if (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) return;
    this._last = { dx, dy, duplicated };
  },

  clear() { this._last = null; },

  /* The last recorded move, or null. Read by Pro's own Duplicate so that
     Ctrl+D steps by the distance and direction you last dragged rather than a
     fixed 24px — which is what makes a duplicate repeat a spacing instead of
     needing to be nudged into place every time. Exposed as a method rather
     than letting callers reach into `_last`, so the shape of the record stays
     this module's business. */
  lastMove() { return this._last ? { ...this._last } : null; },

  /** Ctrl/Cmd+D — do the last move again, duplicating if it was a copy. */
  again() {
    const a = this._a;
    if (!a || !a.hasSelection()) return false;
    if (!this._last) {
      a.toast && a.toast("Move or Alt-drag something first, then Ctrl+D repeats it");
      return false;
    }
    const { dx, dy, duplicated } = this._last;
    a.pushHistory && a.pushHistory();
    // A plain repeat moves what's already selected; the adapter needs a
    // concrete id list either way, so ask for the current selection rather
    // than handing it null.
    const ids = duplicated ? a.duplicate() : (a.selection ? a.selection() : null);
    if (duplicated && (!ids || !ids.length)) return false;
    if (!ids || !ids.length){
      a.toast && a.toast("Nothing selected to repeat");
      return false;
    }
    a.move(ids, dx, dy);
    a.commit();
    return true;
  },

  /**
   * Step and repeat — Illustrator's Transform > Move with a copy count,
   * which is the dialog people actually reach for when they want a grid.
   */
  stepRepeat({ count = 3, dx = 40, dy = 0, rows = 1, rowGap = 0 } = {}) {
    const a = this._a;
    if (!a || !a.hasSelection()) return false;
    a.pushHistory && a.pushHistory();
    /* `count` is the number of COPIES, matching the dialog's "Copies" label
       and Illustrator's Step and Repeat.

       Every copy must be cloned from the ORIGINAL selection. duplicate()
       leaves the clones selected, so duplicating again would copy the copy
       and the offsets would compound (25, 75, 150 instead of 25, 50, 75).
       Restore the original selection before each clone. */
    const source = a.selection ? a.selection() : null;
    const reselect = () => { if (source && a.select) a.select(source); };

    let made = 0;
    for (let r = 0; r < Math.max(1, rows); r++) {
      for (let c = 0; c < count; c++) {
        if (r > 0 && c === 0 && rowGap === 0) continue;
        const step = r === 0 ? c + 1 : c;          // row 0 starts past the original
        reselect();
        const ids = a.duplicate();
        if (!ids || !ids.length) continue;
        a.move(ids, dx * step, dy * step + rowGap * r);
        made++;
      }
    }
    reselect();
    a.commit();
    a.toast && a.toast(`Created ${made} cop${made === 1 ? "y" : "ies"}`);
    // Leave a sensible "again" so Ctrl+D continues the pattern.
    this.record(dx, dy, true);
    return true;
  },

  /** Mirror in place, or mirror a copy — the Reflect tool's two modes. */
  reflect(axis = "h", copy = false) {
    const a = this._a;
    if (!a || !a.hasSelection() || !a.mirror) return false;
    a.pushHistory && a.pushHistory();
    let ids = null;
    if (copy) {
      ids = a.duplicate();
      if (!ids || !ids.length) return false;
    }
    const b = a.bounds ? a.bounds(ids) : null;
    a.mirror(ids, axis, b ? b.x + b.w / 2 : 0, b ? b.y + b.h / 2 : 0);
    a.commit();
    return true;
  },

  _bindKeys() {
    if (typeof window === "undefined") return;   // unit tests run headless
    if (this._bound) return;                     // init() is safe to call again
    this._bound = true;
    window.addEventListener("keydown", (e) => {
      const t = e.target;
      // Never steal keys from a text field.
      if (t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable)) return;

      const meta = e.ctrlKey || e.metaKey;
      /* Transform Again is Ctrl+ALT+D, not Ctrl+D.
       *
       * It used to take plain Ctrl+D on the capture phase, which broke
       * Duplicate outright and was reported as "Ctrl+D doesn't duplicate, it
       * just moves an object". That report was exactly right, and the cause is
       * worth writing down because the previous fix here treated the symptom:
       *
       *   `_last` records the last drag INCLUDING a plain move, with
       *   `duplicated:false`. again() then repeats that move — on the existing
       *   selection, making no copy — and stopPropagation()s, so the host's own
       *   Duplicate never ran. Move a shape once, and Ctrl+D stopped
       *   duplicating for the rest of the session.
       *
       * Gating on `duplicated` would have made the key's meaning depend on
       * what you happened to drag last, which is worse: the same key silently
       * doing one of two things. So the two commands get two keys.
       *
       *   Ctrl+D        Duplicate            (the host tool's, untouched)
       *   Ctrl+Alt+D    Transform Again      (here)
       *   Ctrl+Shift+D  Step and repeat      (here)
       */
      if (meta && e.altKey && !e.shiftKey && (e.key === "d" || e.key === "D")) {
        if (!this._last) {
          const a = this._a;
          a && a.toast && a.toast("Move or Alt-drag something first, then Ctrl+Alt+D repeats it");
          e.preventDefault(); e.stopPropagation();
          return;
        }
        if (this.again()) { e.preventDefault(); e.stopPropagation(); }
        return;
      }
      if (meta && e.shiftKey && (e.key === "d" || e.key === "D")) {
        e.preventDefault();
        e.stopPropagation();
        this.openStepRepeat();
      }
    }, true);
  },

  /* ---------- step-and-repeat dialog ---------- */
  openStepRepeat() {
    const a = this._a;
    if (!a || !a.hasSelection()) { a && a.toast && a.toast("Select something first"); return; }

    const host = document.createElement("div");
    host.id = "fcStepRepeat";
    host.style.cssText = `position:fixed;inset:0;z-index:99996;background:rgba(12,14,20,.36);
      display:grid;place-items:center;padding:20px`;
    host.innerHTML = `
      <div role="dialog" aria-modal="true" aria-label="Step and repeat" style="background:var(--card,#fff);
        border:1px solid var(--line,#E3E6EE);border-radius:15px;box-shadow:0 20px 60px rgba(10,12,20,.28);
        width:min(400px,94vw);padding:18px;font:14px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;
        color:var(--ink,#151823)">
        <div style="font-size:15.5px;font-weight:650;margin-bottom:3px">Step and repeat</div>
        <div style="font-size:12.5px;color:var(--ink-3,#8B93A5);margin-bottom:14px">
          Duplicates the selection along a repeating offset.</div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
          <label style="font-size:12px;color:var(--ink-2,#4A5160)">Copies
            <input id="srN" type="number" value="3" min="1" max="200" style="${FIELD}"></label>
          <label style="font-size:12px;color:var(--ink-2,#4A5160)">Rows
            <input id="srRows" type="number" value="1" min="1" max="50" style="${FIELD}"></label>
          <label style="font-size:12px;color:var(--ink-2,#4A5160)">Move X
            <input id="srDX" type="number" value="40" style="${FIELD}"></label>
          <label style="font-size:12px;color:var(--ink-2,#4A5160)">Move Y
            <input id="srDY" type="number" value="0" style="${FIELD}"></label>
          <label style="font-size:12px;color:var(--ink-2,#4A5160);grid-column:1/-1">Row spacing
            <input id="srGap" type="number" value="60" style="${FIELD}"></label>
        </div>
        <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
          <button id="srNo" style="${BTN}">Cancel</button>
          <button id="srGo" style="${BTN};background:#3D6BFF;color:#fff;border-color:#3D6BFF">Create</button>
        </div>
      </div>`;
    document.body.appendChild(host);
    const close = () => host.remove();
    host.addEventListener("click", e => { if (e.target === host) close(); });
    host.querySelector("#srNo").onclick = close;
    host.querySelector("#srGo").onclick = () => {
      const n  = +host.querySelector("#srN").value || 1;
      const rw = +host.querySelector("#srRows").value || 1;
      this.stepRepeat({
        // stepRepeat's `count` IS the number of copies — the original stays
        // put and isn't one of them. Adding 1 here made "Copies: 3" produce
        // four copies and five shapes.
        count: n,
        dx: +host.querySelector("#srDX").value || 0,
        dy: +host.querySelector("#srDY").value || 0,
        rows: rw,
        rowGap: +host.querySelector("#srGap").value || 0
      });
      close();
    };
    host.querySelector("#srN").focus();
    host.addEventListener("keydown", e => {
      if (e.key === "Escape") close();
      if (e.key === "Enter") host.querySelector("#srGo").click();
    });
  }
};

const FIELD = `display:block;width:100%;margin-top:4px;height:34px;padding:0 9px;
  border:1px solid var(--line,#D3D8E3);border-radius:8px;background:var(--field,#fff);
  color:inherit;font:inherit;font-size:13px`;
const BTN = `height:34px;padding:0 14px;border:1px solid var(--line,#D3D8E3);border-radius:9px;
  background:transparent;color:var(--ink-2,#4A5160);cursor:pointer;font:inherit;font-size:13px`;

// Guarded: this module is unit-tested outside a browser.
if (typeof window !== "undefined") window.FCTransform = FCTransform;
