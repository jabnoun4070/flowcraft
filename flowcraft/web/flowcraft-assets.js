/* ============================================================
 * flowcraft-assets.js — images live in Storage, not in the document
 *
 * Documents used to carry images as base64 data URLs. A JSONB row is
 * capped at 2 MB by guard_project_row(), so three photos in a poster
 * would hard-fail the save with no way forward but "make it smaller".
 *
 * Now: the bytes go to a Supabase Storage bucket and the document keeps
 * a URL. The 2 MB ceiling stops mattering for artwork.
 *
 * Backwards compatible in both directions:
 *   - old documents full of data: URLs still open and render
 *   - migrate() rewrites them to Storage on demand
 *   - if upload fails (offline, no bucket), we fall back to the data URL
 *     so the user never loses their image
 * ============================================================ */

import { FlowCloud } from "./flowcraft-cloud.js";

const sb = FlowCloud.client;
const BUCKET = "project-assets";

const MAX_BYTES = 15 * 1024 * 1024;      // per image
const DOWNSCALE_OVER = 2400;             // px on the long edge

export const FCAssets = {
  _warned: false,

  /** Bytes of a data URL, without decoding it. */
  dataUrlBytes(u) {
    if (typeof u !== "string" || !u.startsWith("data:")) return 0;
    const i = u.indexOf(",");
    if (i < 0) return 0;
    const b64 = u.length - i - 1;
    return Math.floor(b64 * 0.75);       // base64 is 4/3 of the raw size
  },

  /** Shrink oversized images before they ever leave the browser. */
  async downscale(file, maxEdge = DOWNSCALE_OVER) {
    if (!/^image\//.test(file.type) || /svg/.test(file.type)) return file;
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => {
        const i = new Image();
        i.onload = () => res(i); i.onerror = rej; i.src = url;
      });
      const long = Math.max(img.width, img.height);
      if (long <= maxEdge) return file;
      const scale = maxEdge / long;
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const type = /png/.test(file.type) ? "image/png" : "image/jpeg";
      const blob = await new Promise(r => c.toBlob(r, type, 0.9));
      return new File([blob], file.name, { type });
    } catch (e) {
      return file;                        // never block on a resize failure
    } finally { URL.revokeObjectURL(url); }
  },

  /**
   * Upload a File/Blob and return a public URL.
   * Throws only on genuinely unusable input; callers treat any other
   * failure as "fall back to a data URL".
   */
  async upload(file, { projectId = "loose" } = {}) {
    if (!file) throw new Error("No file.");
    if (file.size > MAX_BYTES)
      throw new Error(`That image is ${(file.size / 1048576).toFixed(1)} MB — the limit is 15 MB.`);

    const { data: u } = await sb.auth.getUser();
    if (!u?.user) throw new Error("Not signed in.");

    const small = await this.downscale(file);
    const ext = (small.type.split("/")[1] || "png").replace("jpeg", "jpg").split("+")[0];
    const key = `${u.user.id}/${projectId}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

    const { error } = await sb.storage.from(BUCKET)
      .upload(key, small, { contentType: small.type, cacheControl: "31536000", upsert: false });
    if (error) throw error;

    const { data } = sb.storage.from(BUCKET).getPublicUrl(key);
    return { url: data.publicUrl, key, bytes: small.size };
  },

  /**
   * The path every tool's file picker should call.
   * Returns a URL that is either a Storage link (good) or a data URL
   * (fallback) — either way the caller just sets it as the image src.
   */
  async put(file, { projectId = "loose", onNote = null } = {}) {
    if (sb.here) return await this.toDataURL(file);      // on the desktop a picture lives in the project file: nothing is sent, so nothing can fail
    try {
      const r = await this.upload(file, { projectId });
      return r.url;
    } catch (e) {
      // Offline, bucket missing, or RLS blocked it. Keep the user working.
      if (onNote) onNote(this._explain(e));
      else if (!this._warned) {
        this._warned = true;
        console.warn("Asset upload failed, embedding inline instead:", e.message);
      }
      return await this.toDataURL(file);
    }
  },

  _explain(e) {
    const m = String(e?.message || "").toLowerCase();
    if (m.includes("bucket") || m.includes("not found"))
      return "Image storage isn't set up yet — embedding the image in the document instead. Run the setup SQL to enable Storage.";
    if (m.includes("row-level") || m.includes("policy"))
      return "Storage permissions blocked the upload — embedding the image instead.";
    if (m.includes("mb")) return e.message;
    return "Couldn't upload the image — embedding it in the document instead.";
  },

  toDataURL(file) {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = () => rej(new Error("Could not read that file."));
      r.readAsDataURL(file);
    });
  },

  /* ------------------------------------------------------------
   * Migration: pull embedded base64 out of an existing document.
   * ------------------------------------------------------------ */

  /** Every data: URL in the doc, with a setter to replace it in place. */
  _findEmbedded(doc) {
    const out = [];
    const walk = (obj) => {
      if (!obj || typeof obj !== "object") return;
      for (const k of Object.keys(obj)) {
        const v = obj[k];
        if (typeof v === "string" && v.startsWith("data:image/") && v.length > 2048) {
          out.push({ get: () => obj[k], set: nv => { obj[k] = nv; }, bytes: this.dataUrlBytes(v) });
        } else if (v && typeof v === "object") walk(v);
      }
    };
    walk(doc);
    return out;
  },

  /** How much of the document is embedded artwork? */
  audit(doc) {
    const hits = this._findEmbedded(doc);
    const bytes = hits.reduce((n, h) => n + h.bytes, 0);
    let total = 0;
    try { total = new Blob([JSON.stringify(doc)]).size; } catch (e) {}
    return { count: hits.length, bytes, total, mb: (bytes / 1048576).toFixed(1),
             totalMb: (total / 1048576).toFixed(1) };
  },

  async dataUrlToFile(u) {
    const res = await fetch(u);
    const blob = await res.blob();
    const ext = (blob.type.split("/")[1] || "png").replace("jpeg", "jpg");
    return new File([blob], `embedded.${ext}`, { type: blob.type });
  },

  /** Move every embedded image into Storage. Returns how many moved. */
  async migrate(doc, projectId, onProgress = null) {
    const hits = this._findEmbedded(doc);
    let moved = 0, failed = 0;
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (onProgress) onProgress(i + 1, hits.length);
      try {
        const file = await this.dataUrlToFile(h.get());
        const r = await this.upload(file, { projectId });
        h.set(r.url);
        moved++;
      } catch (e) { failed++; }
    }
    return { moved, failed, total: hits.length };
  }
};

window.FCAssets = FCAssets;
