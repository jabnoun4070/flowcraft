/* ============================================================
 * flowcraft-picture.js — Remove background, and Picture to shapes
 *
 * One pair of dialogs for every FlowCraft app. The app hands over a picture and
 * gets a result back; it decides itself what to do with it.
 *
 *   FCPicture.cutout({ src, other })   → { href, width, height, mask } or null
 *   FCPicture.vectorize({ src })       → { width, height, layers, as } or null
 *   FCPicture.trace(img, opts), FCPicture.cut(img)      the same without a dialog
 *
 * The work is done by flowcraft-picture-worker.js, so the page never freezes.
 * ============================================================ */
import { shape, dab } from "./flowcraft-cut.js";
import { PRESETS } from "./flowcraft-trace.js";

/* ---------------------------------------------------------------- the worker */

let worker = null, next = 1, rest = 0; const waiting = new Map();
function send(job, extra, onSay) {
  clearTimeout(rest);
  if (!worker) {
    worker = new Worker(new URL("./flowcraft-picture-worker.js", import.meta.url), { type: "module" });
    worker.onmessage = ({ data: m }) => { const w = waiting.get(m.id); if (!w) return; if (m.say) return w.say && w.say(m.say); waiting.delete(m.id); idle(); m.error ? w.no(new Error(m.error)) : w.yes(m.ok); };
    worker.onerror = e => { for (const w of waiting.values()) w.no(new Error(e.message || "The picture tool stopped.")); waiting.clear(); stop(); };
  }
  const id = next++; return new Promise((yes, no) => { waiting.set(id, { yes, no, say: onSay }); worker.postMessage({ id, job, ...extra }); });
}
function stop() { if (worker) worker.terminate(); worker = null; for (const w of waiting.values()) w.no(new Error("STOPPED")); waiting.clear(); }
/* The open model takes several hundred MB of memory. It goes when nobody has used it for two minutes. */
function idle() { clearTimeout(rest); if (!waiting.size) rest = setTimeout(stop, 120000); }

const api = async (path, body) => {
  const r = await fetch("/api/" + path, body ? { method: "POST", headers: { "Content-Type": "application/json", "X-FlowCraft": "1" }, body: JSON.stringify(body) } : {}), d = await r.json();
  if (!r.ok) throw new Error(d.error || "FlowCraft did not answer."); return d;
};
export const model = () => api("model/isnet");
export const cut = (img, onSay) => send("cut", { img }, onSay);
export const plain = (img, inside = true) => send("plain", { img, inside });
export const look = img => send("look", { img });
export const trace = (img, opts) => send("trace", { img, opts });
export const kindOf = img => send("kind", { img });

/* ---------------------------------------------------------------- small things */

export async function read(src, most) {
  const im = new Image(); im.crossOrigin = "anonymous"; im.src = src;
  await im.decode().catch(() => new Promise((y, n) => { if (im.complete && im.naturalWidth) y(); else { im.onload = y; im.onerror = () => n(new Error("This picture could not be opened.")); } }));
  // a drawing file may have no size of its own
  const W = im.naturalWidth || 1000, H = im.naturalHeight || 1000, k = Math.min(1, most / Math.max(W, H)), c = document.createElement("canvas"); c.width = Math.max(1, Math.round(W * k)); c.height = Math.max(1, Math.round(H * k));
  const x = c.getContext("2d", { willReadFrequently: true }); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height);
  return { img: { data: d.data, width: c.width, height: c.height }, full: [W, H], im };
}
export const svgOf = (res, colour = c => c, line = false) => `<svg xmlns="http://www.w3.org/2000/svg" width="${res.width}" height="${res.height}" viewBox="0 0 ${res.width} ${res.height}">${res.layers.map(l => line ? `<path d="${l.d}" fill="none" stroke="#2F5BD8" stroke-width="1" vector-effect="non-scaling-stroke"/>` : `<path d="${l.d}" fill="${colour(l.color)}" fill-rule="evenodd"/>`).join("")}</svg>`;

const CSS = `
dialog.fcp{border:0;padding:0;border-radius:14px;background:var(--panel,#fff);color:var(--ink,#171A21);box-shadow:0 24px 70px rgba(10,14,25,.35);width:min(1080px,96vw);height:min(760px,94vh);max-width:none;max-height:none;font:13px/1.45 Inter,"Segoe UI",system-ui,sans-serif;overflow:hidden}
dialog.fcp:focus{outline:none}
dialog.fcp::backdrop{background:rgba(17,20,28,.5)}
.fcp *{box-sizing:border-box}
.fcp [hidden]{display:none!important}
.fcp form{display:grid;grid-template:52px minmax(0,1fr) 60px/280px minmax(0,1fr);height:100%;margin:0}
.fcp header{grid-column:1/3;display:flex;align-items:center;gap:12px;padding:0 12px 0 18px;border-bottom:1px solid var(--border,#E3E7EF)}
.fcp header h3{margin:0;font-size:15px;font-weight:600;flex:1}
.fcp aside{overflow:auto;padding:14px 18px 18px;border-right:1px solid var(--border,#E3E7EF)}
.fcp h6{margin:18px 0 7px;font-size:12px;font-weight:600;color:var(--ink-2,#4A5160)}
.fcp h6:first-child{margin-top:0}
.fcp footer{grid-column:1/3;display:flex;align-items:center;gap:8px;padding:0 16px 0 18px;border-top:1px solid var(--border,#E3E7EF)}
.fcp footer .say{flex:1;color:var(--ink-3,#6B7383);min-width:0}
.fcp button{font:inherit;color:inherit;cursor:pointer;border:1px solid var(--border-2,#D3D8E3);background:var(--field,#fff);border-radius:8px;height:34px;padding:0 13px}
.fcp button:hover{background:var(--hover,#F2F4F8)}
.fcp button:disabled{opacity:.45;cursor:default}
.fcp :focus-visible{outline:2px solid var(--accent,#2F5BD8);outline-offset:2px}
.fcp button.go{background:var(--accent,#2F5BD8);border-color:var(--accent,#2F5BD8);color:#fff;font-weight:600}
.fcp button.go:hover{filter:brightness(1.08)}
.fcp button.bare{border-color:transparent;background:none;padding:0 9px}
.fcp .seg{display:flex;border:1px solid var(--border-2,#D3D8E3);border-radius:8px;overflow:hidden}
.fcp .seg button{flex:1;border:0;border-radius:0;height:32px;padding:0 8px;white-space:nowrap}
.fcp .seg button+button{border-left:1px solid var(--border-2,#D3D8E3)}
.fcp button[aria-pressed=true]{background:var(--accent,#2F5BD8);color:#fff}
.fcp .kinds{display:grid;gap:6px}
.fcp .kinds button{height:auto;text-align:left;padding:8px 11px;line-height:1.35}
.fcp .kinds b{display:block;font-weight:600}
.fcp .kinds span{color:var(--ink-3,#6B7383);font-size:12px}
.fcp .kinds button[aria-pressed=true]{background:var(--field,#fff);color:inherit;border-color:var(--accent,#2F5BD8);box-shadow:inset 0 0 0 1px var(--accent,#2F5BD8)}
.fcp .row{display:grid;grid-template-columns:78px 1fr 30px;align-items:center;gap:9px;min-height:30px}
.fcp .row output{text-align:right;font-variant-numeric:tabular-nums;color:var(--ink-3,#6B7383)}
.fcp input[type=range]{width:100%;accent-color:var(--accent,#2F5BD8);margin:0}
.fcp label.tick{display:flex;gap:8px;align-items:flex-start;padding:4px 0;cursor:pointer}
.fcp label.tick input{margin:2px 0 0;accent-color:var(--accent,#2F5BD8)}
.fcp select{font:inherit;color:inherit;width:100%;height:34px;border:1px solid var(--border-2,#D3D8E3);border-radius:8px;background:var(--field,#fff);padding:0 8px}
.fcp .hint{color:var(--ink-3,#6B7383);font-size:12px;margin:7px 0 0}
.fcp .stage{position:relative;overflow:auto;background:var(--canvas,#EEF1F6);display:grid;padding:20px;touch-action:none}
.fcp .paper{margin:auto;position:relative;line-height:0;box-shadow:0 1px 6px rgba(10,14,25,.18)}
.fcp .check{background:repeating-conic-gradient(#D9DDE5 0 25%,#fff 0 50%) 0 0/18px 18px}
.fcp .paper canvas,.fcp .paper img,.fcp .paper svg{display:block;width:100%;height:100%}
.fcp .ring{position:absolute;border:1.5px solid #fff;box-shadow:0 0 0 1.5px #171A21;border-radius:50%;pointer-events:none;transform:translate(-50%,-50%);display:none}
.fcp .busy{position:absolute;inset:0;display:none;place-items:center;background:color-mix(in srgb,var(--canvas,#EEF1F6) 72%,transparent);z-index:2;font-weight:600}
.fcp.works .busy{display:grid}
.fcp .bar{width:220px;height:6px;border-radius:3px;background:var(--border-2,#D3D8E3);overflow:hidden;margin-top:12px}
.fcp .bar i{display:block;height:100%;width:0;background:var(--accent,#2F5BD8)}
.fcp .bar.wait i{width:35%;animation:fcpw 1.3s ease-in-out infinite alternate}
@keyframes fcpw{to{transform:translateX(186%)}}
@media (prefers-reduced-motion:reduce){.fcp .bar.wait i{animation:none;width:100%;opacity:.5}}
.fcp .swatches{display:flex;flex-wrap:wrap;gap:6px}
.fcp .swatches input{width:30px;height:30px;padding:0;border:1px solid var(--border-2,#D3D8E3);border-radius:7px;background:none;cursor:pointer}
.fcp .swatches input::-webkit-color-swatch-wrapper{padding:2px}
.fcp .swatches input::-webkit-color-swatch{border:0;border-radius:5px}
.fcp .ask{margin:auto;max-width:400px;padding:26px;background:var(--panel,#fff);border-radius:12px;box-shadow:0 1px 6px rgba(10,14,25,.18)}
.fcp .ask h4{margin:0 0 8px;font-size:16px}.fcp .ask p{margin:0 0 14px;color:var(--ink-2,#4A5160)}
.fcp .ask .two{display:flex;gap:8px;flex-wrap:wrap}
@media (max-width:760px){.fcp form{grid-template:52px minmax(0,1fr) minmax(0,42%) 60px/minmax(0,1fr)}.fcp header,.fcp footer{grid-column:1}.fcp aside{grid-row:3;border-right:0;border-top:1px solid var(--border,#E3E7EF)}.fcp .stage{grid-row:2}}`;

function dialog(title, aside, footer) {
  if (!document.getElementById("fcpCSS")) document.head.append(Object.assign(document.createElement("style"), { id: "fcpCSS", textContent: CSS }));
  const d = document.createElement("dialog"); d.className = "fcp"; d.setAttribute("aria-label", title);
  d.innerHTML = `<form method="dialog"><header><h3>${title}</h3><button type="button" class="bare" data-close aria-label="Close">✕</button></header><aside>${aside}</aside><div class="stage"><div class="busy"><div><div data-busy>Working…</div><div class="bar wait"><i></i></div></div></div></div><footer><span class="say" role="status"></span>${footer}</footer></form>`;
  document.body.append(d);
  const $ = s => d.querySelector(s), $$ = s => [...d.querySelectorAll(s)];
  // the editor below has its own keys and its own mouse; nothing of this dialog may reach them
  for (const t of ["keydown", "keyup", "keypress", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "wheel", "paste", "copy", "contextmenu"]) d.addEventListener(t, e => e.stopPropagation());
  let done; const end = new Promise(y => done = y), close = v => { if (d.isConnected) { d.close(); d.remove(); done(v); } };
  d.addEventListener("cancel", e => { e.preventDefault(); close(null); }); $("form").addEventListener("submit", e => e.preventDefault()); $("[data-close]").onclick = () => close(null);
  d.tabIndex = -1; d.showModal(); d.focus();
  return { d, $, $$, end, close, say: t => $(".say").textContent = t || "", busy: t => { d.classList.toggle("works", !!t); if (t) $("[data-busy]").textContent = t; }, press: (group, v) => $$(`[data-${group}]`).forEach(b => b.setAttribute("aria-pressed", String(b.dataset[group] === String(v)))) };
}
const range = (id, name, lo, hi, v) => `<label class="row"><span>${name}</span><input type="range" data-r="${id}" min="${lo}" max="${hi}" value="${v}"><output>${v}</output></label>`;
const fit = (stage, w, h) => Math.min((stage.clientWidth - 44) / w, (stage.clientHeight - 44) / h);

/* ---------------------------------------------------------------- Remove background */

export async function cutout({ src, other, otherName = "Remove by colour or by box instead", most = 2600, exact = false } = {}) {
  const ui = dialog("Remove background", `
    <h6>What is behind it?</h6><div class="seg"><button type="button" data-how="find">Anything</button><button type="button" data-how="plain">One plain colour</button></div>
    <label class="tick" data-holes hidden style="margin-top:6px"><input type="checkbox" checked><span>Also inside the drawing (the holes of letters)</span></label>
    <div data-ready hidden>
      <h6 style="margin-top:18px">View</h6><div class="seg"><button type="button" data-view="cut">Result</button><button type="button" data-view="over">What goes</button><button type="button" data-view="orig">Original</button></div>
      <h6>Correct by hand</h6><div class="seg"><button type="button" data-tool="keep">Bring back</button><button type="button" data-tool="drop">Erase</button></div>
      <div style="height:6px"></div>${range("size", "Brush", 4, 200, 46)}
      <label class="tick"><input type="checkbox" data-like checked><span>Follow colours: touch only what looks like the middle of the brush</span></label>
      <div class="two" style="display:flex;gap:6px;margin-top:6px"><button type="button" data-undo disabled>Undo</button><button type="button" data-reset disabled>Start again</button></div>
      <h6>Edge</h6>${range("grow", "In / out", -8, 8, 0)}${range("soft", "Softer", 0, 12, 0)}
      <h6>Behind the subject</h6><div class="seg"><button type="button" data-back="none">Nothing</button><button type="button" data-back="white">White</button><button type="button" data-back="colour">Colour</button></div>
      <div class="swatches" style="margin-top:8px" hidden data-pick><input type="color" value="#F2F4F8" aria-label="Colour behind the subject"></div>
    </div><p class="hint" data-wait>The subject is found by itself. You can correct it afterwards with a brush.</p>
    ${other ? `<h6>Another way</h6><button type="button" data-other style="width:100%;height:auto;padding:7px 11px;text-align:left">${otherName}</button>` : ""}`,
    `<button type="button" class="bare" data-z="-" aria-label="Smaller">−</button><button type="button" class="bare" data-z="0">Fit</button><button type="button" class="bare" data-z="+" aria-label="Larger">+</button><button type="button" data-close2>Cancel</button><button type="button" class="go" data-apply disabled>Use this</button>`);
  const { $, $$, say, busy, close, press } = ui, stage = $(".stage"); $("[data-close2]").onclick = () => close(null);
  if (other) $("[data-other]").onclick = () => { close(null); other(); };
  let img, full, auto, M, rgb, view = "cut", tool = "keep", back = "none", zoom = 0, cv, cx, live = true, F, how = "find", whole = null; const undo = [];
  ui.end.then(() => { live = false; });

  const colour = () => back === "white" ? [255, 255, 255] : back === "colour" ? [1, 3, 5].map(i => parseInt($("[data-pick] input").value.slice(i, i + 2), 16)) : null;
  const val = id => +$(`[data-r=${id}]`).value;
  function paint(box) {                                       // the changed rectangle, or everything
    const W = img.width, H = img.height, p = shape(M, W, H, val("grow"), val("soft"), box || [0, 0, W, H]), o = cx.createImageData(p.w, p.h), D = o.data, bg = view === "cut" ? colour() : null;
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const i = (y + p.y) * W + x + p.x, q = i * 4, k = (y * p.w + x) * 4, a = p.data[y * p.w + x];
      if (F && !box) F[i] = a;
      if (view === "orig") { D[k] = img.data[q]; D[k + 1] = img.data[q + 1]; D[k + 2] = img.data[q + 2]; D[k + 3] = img.data[q + 3]; }
      else if (view === "over") { D[k] = img.data[q] * (0.35 + 0.65 * a) + 235 * 0.65 * (1 - a); D[k + 1] = img.data[q + 1] * (0.35 + 0.65 * a) + 40 * 0.65 * (1 - a); D[k + 2] = img.data[q + 2] * (0.35 + 0.65 * a) + 60 * 0.65 * (1 - a); D[k + 3] = 255; }
      else if (bg) { for (let c = 0; c < 3; c++) D[k + c] = rgb[q + c] * a + bg[c] * (1 - a); D[k + 3] = 255; }
      else { D[k] = rgb[q]; D[k + 1] = rgb[q + 1]; D[k + 2] = rgb[q + 2]; D[k + 3] = a * 255; }
    }
    cx.putImageData(o, p.x, p.y);
  }
  let asked = 0; const later = () => { cancelAnimationFrame(asked); asked = requestAnimationFrame(() => paint()); };
  const size = () => { const k = (zoom || 1) * Math.min(fit(stage, img.width, img.height), 4), p = $(".paper"); p.style.width = img.width * k + "px"; p.style.height = img.height * k + "px"; };
  $$("[data-z]").forEach(b => b.onclick = () => { if (!img || !cv) return; zoom = b.dataset.z === "0" ? 1 : Math.max(0.5, Math.min(12, (zoom || 1) * (b.dataset.z === "+" ? 1.4 : 1 / 1.4))); size(); });
  stage.addEventListener("wheel", e => { if (!e.ctrlKey || !cv) return; e.preventDefault(); zoom = Math.max(0.5, Math.min(12, (zoom || 1) * Math.exp(-e.deltaY / 400))); size(); }, { passive: false });
  $$("[data-view]").forEach(b => b.onclick = () => { press("view", view = b.dataset.view); paint(); });
  $$("[data-tool]").forEach(b => b.onclick = () => { press("tool", tool = b.dataset.tool); });
  $$("[data-back]").forEach(b => b.onclick = () => { press("back", back = b.dataset.back); $("[data-pick]").hidden = back !== "colour"; paint(); }); $("[data-pick] input").oninput = later;
  $$("[data-r]").forEach(r => r.oninput = () => { r.nextElementSibling.value = r.value; if (r.dataset.r !== "size") later(); });
  const keep = () => { undo.push({ M: Uint8Array.from(M, v => v * 255 + 0.5), rgb: null }); if (undo.length > 20) undo.shift(); $("[data-undo]").disabled = $("[data-reset]").disabled = false; };
  const goBack = () => { const u = undo.pop(); if (!u) return; for (let i = 0; i < M.length; i++) M[i] = u.M[i] / 255; $("[data-undo]").disabled = !undo.length; paint(); };
  $("[data-undo]").onclick = goBack; $("[data-reset]").onclick = () => { keep(); M.set(auto); paint(); };
  ui.d.addEventListener("keydown", e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); goBack(); } else if (e.key === "[" || e.key === "]") { const s = $("[data-r=size]"); s.value = +s.value + (e.key === "]" ? 6 : -6); s.oninput(); } });

  function ready() {
    $("[data-ready]").hidden = false; $("[data-wait]").hidden = true; press("view", view); press("tool", tool); press("back", back);
    undo.length = 0; $("[data-undo]").disabled = $("[data-reset]").disabled = true; $("[data-apply]").disabled = false;
    if (cv && cv.isConnected) return paint();
    const p = document.createElement("div"); p.className = "paper check"; p.innerHTML = `<canvas></canvas><div class="ring"></div>`; stage.append(p); cv = p.firstChild; cv.width = img.width; cv.height = img.height; cx = cv.getContext("2d"); size(); paint(); $("[data-apply]").disabled = false;
    const ring = p.lastChild, spot = e => { const r = cv.getBoundingClientRect(), k = img.width / r.width; return [(e.clientX - r.left) * k, (e.clientY - r.top) * k, k]; }; let last = null;
    const move = e => { const [x, y, k] = spot(e), s = val("size"); ring.style.cssText = `display:block;left:${x / k}px;top:${y / k}px;width:${s}px;height:${s}px`; return [x, y, s / 2 * k]; };
    const touch = (x, y, r) => { const b = dab(M, img, x, y, r, tool === "keep", $("[data-like]").checked); if (!b) return null; if (tool === "keep") for (let j = b[1]; j < b[3]; j++) for (let i = b[0]; i < b[2]; i++) { const q = (j * img.width + i) * 4; if (M[q / 4] > 0.6) for (let c = 0; c < 3; c++) rgb[q + c] = img.data[q + c]; } return b; };
    cv.style.cursor = "none"; cv.style.touchAction = "none";
    cv.onpointerdown = e => { if (e.button) return; e.preventDefault(); cv.setPointerCapture(e.pointerId); keep(); const [x, y, r] = move(e); last = [x, y]; const b = touch(x, y, r); if (b) paint(b); };
    cv.onpointermove = e => { const [x, y, r] = move(e); if (!last) return; const n = Math.max(1, Math.ceil(Math.hypot(x - last[0], y - last[1]) / Math.max(1, r * 0.4))); let u = null; for (let i = 1; i <= n; i++) { const b = touch(last[0] + (x - last[0]) * i / n, last[1] + (y - last[1]) * i / n, r); if (b) u = u ? [Math.min(u[0], b[0]), Math.min(u[1], b[1]), Math.max(u[2], b[2]), Math.max(u[3], b[3])] : b; } last = [x, y]; if (u) paint(u); };
    cv.onpointerup = cv.onpointercancel = () => { last = null; }; cv.onpointerleave = () => { if (!last) ring.style.display = "none"; };
    addEventListener("resize", size); ui.end.then(() => removeEventListener("resize", size));
  }
  let turn = 0;
  const offStage = () => stage.querySelectorAll(".ask").forEach(a => a.remove());
  async function start(h) {
    how = h; press("how", h); $("[data-holes]").hidden = h !== "plain"; offStage(); const me = ++turn;
    if (h === "find") { const s = await model(); if (!live || me !== turn) return; if (!s.here) { if (cv) { cv.parentElement.remove(); cv = null; } $("[data-ready]").hidden = true; $("[data-apply]").disabled = true; say(""); return offer(s); } }
    return find(me);
  }
  $$("[data-how]").forEach(b => b.onclick = () => img && start(b.dataset.how)); $("[data-holes] input").onchange = () => start("plain");
  async function find(me = ++turn) {
    busy(how === "plain" ? "Working…" : "Opening the model…");
    try {
      const r = how === "plain" ? await plain(img, $("[data-holes] input").checked) : await cut(img, t => live && me === turn && busy(t)); if (!live || me !== turn) return;
      ({ mask: auto, rgb } = r); M = auto.slice(); let n = 0; for (const v of M) n += v; n /= M.length;
      ready(); say(n < 0.004 ? "No clear subject was found. Paint it with “Bring back”, or try another way." : `${full[0]} × ${full[1]} px${full[0] !== img.width ? `, worked at ${img.width} × ${img.height}` : ""}. Done in ${(r.ms / 1000).toFixed(1)} s.`);
    } catch (e) {
      if (!live || e.message === "STOPPED") return;
      if (me !== turn) return;
      if (/NO_MODEL/.test(e.message)) return offer(await model());
      stop(); ask("It did not work", /memory|alloc|RangeError|Aborted/i.test(e.message) ? "This computer did not have enough free memory. Closing some programs or tabs may help." : `The reason given: ${e.message}`, [["Try again", () => find()]]);
    }
    if (live && me === turn) busy("");
  }
  function ask(title, text, buttons, extra = "") {
    offStage(); const a = document.createElement("div"); a.className = "ask"; a.innerHTML = `<h4></h4><p></p>${extra}<div class="two"></div>`; a.children[0].textContent = title; a.children[1].textContent = text;
    buttons.forEach(([n, f], i) => { const b = Object.assign(document.createElement("button"), { type: "button", textContent: n, className: i ? "" : "go" }); b.onclick = () => { a.remove(); f(); }; a.querySelector(".two").append(b); });
    if (other) { const b = Object.assign(document.createElement("button"), { type: "button", textContent: otherName }); b.onclick = () => { close(null); other(); }; a.querySelector(".two").append(b); }
    stage.append(a); return a;
  }
  const mb = n => Math.round(n / 1048576);
  function offer(s) {
    busy(""); if (s.busy) return watch();
    ask(s.error ? "The download stopped" : "One download first", (s.error ? s.error + " " : "") + `Finding the subject needs a model of ${mb(s.size)} MB. It is downloaded once and stays on this computer. After that it works without internet, and your pictures never leave this computer.`, [[s.error ? "Try again" : `Download ${mb(s.size)} MB`, async () => { try { await api("model", { do: "get", name: "isnet" }); watch(); } catch (e) { offer({ ...s, error: e.message }); } }]]);
  }
  async function watch() {
    const a = ask("Downloading the model", "You can close this window; the download goes on while FlowCraft is open.", [["Stop", async () => offer(await api("model", { do: "stop", name: "isnet" }).then(s => ({ ...s, busy: false })))]], `<div class="bar" style="width:100%;margin:0 0 8px"><i></i></div><p data-n></p>`);
    while (live && a.isConnected) { const s = await model().catch(() => null); if (!live || !a.isConnected) return; if (s && s.here) { a.remove(); return start("find"); } if (s && !s.busy) { a.remove(); return offer(s); } if (s) { a.querySelector("i").style.width = 100 * s.done / s.size + "%"; a.querySelector("[data-n]").textContent = `${mb(s.done)} of ${mb(s.size)} MB`; } await new Promise(r => setTimeout(r, 500)); }
  }
  $("[data-apply]").onclick = () => {
    // the picture leaves without its colour behind; that one is laid under it at the end
    const under = colour(), kept = back; view = "cut"; back = "none"; F = new Float32Array(img.width * img.height); paint(); back = kept;
    const mask = Uint8Array.from(F, v => v > 0.5 ? 1 : 0), big = Math.max(...full) > img.width && Math.max(...full) > img.height, k = big ? Math.min(1, (exact ? 1e5 : 5000) / Math.max(...full)) : 0;
    const out = document.createElement("canvas"); out.width = big ? Math.round(full[0] * k) : img.width; out.height = big ? Math.round(full[1] * k) : img.height;
    const x = out.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(cv, 0, 0, out.width, out.height);
    if (big) {                                                // inside, the picture itself with all its detail; at the edge, the cleaned colours
      const m = document.createElement("canvas"); m.width = img.width; m.height = img.height; const y = m.getContext("2d"), d = y.createImageData(img.width, img.height); for (let i = 0; i < F.length; i++) d.data[i * 4 + 3] = Math.max(0, Math.min(1, (F[i] - 0.9) / 0.1)) * 255; y.putImageData(d, 0, 0);
      const t = document.createElement("canvas"); t.width = out.width; t.height = out.height; const z = t.getContext("2d"); z.imageSmoothingQuality = "high"; z.drawImage(m, 0, 0, t.width, t.height); z.globalCompositeOperation = "source-in"; z.drawImage(whole, 0, 0, t.width, t.height); x.drawImage(t, 0, 0);
    }
    if (under) { x.globalCompositeOperation = "destination-over"; x.fillStyle = `rgb(${under})`; x.fillRect(0, 0, out.width, out.height); }
    close({ href: out.toDataURL("image/png"), width: out.width, height: out.height, mask });
  };
  (async () => {
    busy("Opening the picture…");
    try { ({ img, full, im: whole } = await read(src, most)); const l = await look(img); if (!live) return; busy(""); await start(l.plain ? "plain" : "find"); }
    catch (e) { busy(""); if (live) ask("This picture could not be used", e.message, [["Close", () => close(null)]]); }
  })();
  return ui.end;
}

/* ---------------------------------------------------------------- Picture to shapes */

export async function vectorize({ src, most = 1300, pieces = true } = {}) {
  const ui = dialog("Picture to shapes", `
    <h6>What is it?</h6><div class="kinds">${Object.entries(PRESETS).map(([k, p]) => `<button type="button" data-kind="${k}"><b>${p.name}</b><span>${p.note}</span></button>`).join("")}</div>
    <h6>Adjust</h6><div data-only="many">${range("colors", "Colours", 2, 64, 12)}</div><div data-only="line">${range("threshold", "Darkness", 0, 100, 50)}</div>${range("detail", "Detail", 0, 100, 80)}<div data-only="flat">${range("clean", "Simpler", 0, 100, 30)}</div>
    <div data-only="clear"><h6 style="margin-top:18px">White background</h6><select data-clear aria-label="White background"><option value="none">Keep it</option><option value="edge">Remove it around the drawing</option><option value="all">Remove all white</option></select></div>
    <h6>Colours in the result</h6><div class="swatches" data-colours></div><p class="hint">Click a colour to change it. Give two the same colour and they become one.</p>
    <h6>Put on the page as</h6><select data-as aria-label="Put on the page as"><option value="paths">One shape for each colour, grouped</option>${pieces ? `<option value="pieces">Every piece its own shape, grouped</option>` : ""}<option value="baked">One picture (SVG), not editable</option></select>`,
    `<div class="seg"><button type="button" data-view="svg">Result</button><button type="button" data-view="line">Outlines</button><button type="button" data-view="orig">Original</button></div><button type="button" data-close2>Cancel</button><button type="button" class="go" data-apply disabled>Add to the page</button>`);
  const { $, $$, say, busy, close, press, end } = ui, stage = $(".stage"); $("[data-close2]").onclick = () => close(null);
  let img, kind, res = null, view = "svg", live = true, turn = 0, timer = 0, swap = {}; end.then(() => { live = false; clearTimeout(timer); });
  const paper = document.createElement("div"); paper.className = "paper check"; stage.append(paper);
  const val = id => +$(`[data-r=${id}]`).value, now = c => swap[c] || c;
  const show = () => { if (!img) return; const k = Math.min(fit(stage, img.width, img.height), 4); paper.style.width = img.width * k + "px"; paper.style.height = img.height * k + "px"; paper.innerHTML = view === "orig" || !res ? "" : svgOf(res, now, view === "line"); if (view === "orig" || !res) paper.append(Object.assign(new Image(), { src, alt: "Original picture" })); };
  addEventListener("resize", show); end.then(() => removeEventListener("resize", show));
  const set = (id, v) => { const r = $(`[data-r=${id}]`); r.value = v; r.nextElementSibling.value = r.value; };
  function choose(k) { kind = k; const p = PRESETS[k]; press("kind", k); set("colors", p.colors); set("detail", p.detail); set("clean", p.clean); set("threshold", 50); const on = { many: k !== "line", line: k === "line", flat: k !== "photo", clear: k !== "photo" }; $$("[data-only]").forEach(e => e.hidden = !on[e.dataset.only]); $("[data-clear]").value = k === "line" ? "all" : "none"; swap = {}; run(); }
  function count() { const L = res.layers, n = L.reduce((s, l) => s + (l.d.match(/[MLC]/g) || []).length, 0), p = L.reduce((s, l) => s + l.pieces.length, 0); say(`${new Set(L.map(l => now(l.color))).size} colours, ${p} pieces, ${n.toLocaleString("en")} points`); const o = $("[data-as] [value=pieces]"); if (o) { o.disabled = p > 600; if (o.disabled && o.selected) $("[data-as]").value = "paths"; } }
  function swatches() { const list = [...new Set(res.layers.map(l => l.color))], box = $("[data-colours]"); box.innerHTML = ""; for (const c of list.slice(0, 64)) { const i = Object.assign(document.createElement("input"), { type: "color", value: now(c), title: now(c) }); i.setAttribute("aria-label", "Colour " + now(c)); i.oninput = () => { swap[c] = i.value; i.title = i.value; if (view === "svg") show(); count(); }; box.append(i); } }
  async function run() {
    const me = ++turn; busy("Tracing…"); $("[data-apply]").disabled = true;
    try {
      const r = await trace(img, { preset: kind, colors: val("colors"), detail: val("detail"), clean: val("clean"), threshold: val("threshold"), clear: $("[data-clear]").value }); if (!live || me !== turn) return;
      res = r; show(); swatches(); r.layers.length ? count() : say("Nothing was found. Try more detail, or another kind."); $("[data-apply]").disabled = !r.layers.length;
    } catch (e) { if (live && me === turn && e.message !== "STOPPED") say("This picture could not be traced: " + e.message); }
    if (live && me === turn) busy("");
  }
  $$("[data-kind]").forEach(b => b.onclick = () => img && choose(b.dataset.kind));
  $$("[data-r]").forEach(r => r.oninput = () => { r.nextElementSibling.value = r.value; clearTimeout(timer); timer = setTimeout(() => img && run(), 260); }); $("[data-clear]").onchange = () => img && run();
  $$("[data-view]").forEach(b => b.onclick = () => { press("view", view = b.dataset.view); show(); }); press("view", view);
  $("[data-apply]").onclick = () => {
    const out = []; for (const l of res.layers) { const c = now(l.color), p = out[out.length - 1]; if (p && p.color === c) { p.d += l.d; p.pieces.push(...l.pieces); } else out.push({ color: c, d: l.d, pieces: [...l.pieces] }); }
    const as = $("[data-as]").value; close({ width: res.width, height: res.height, as, layers: as === "pieces" ? out.flatMap(l => l.pieces.map(d => ({ color: l.color, d }))) : out });
  };
  (async () => { busy("Opening the picture…"); try { ({ img } = await read(src, most)); show(); const k = await kindOf(img); if (live) { $(`[data-kind=${k}] b`).insertAdjacentHTML("beforeend", ` <span>(looks like this one)</span>`); choose(k); } } catch (e) { busy(""); if (live) say(e.message); } })();
  return end;
}

if (typeof window !== "undefined") window.FCPicture = { cutout, vectorize, cut, plain, look, trace, kindOf, read, model, svgOf };
