/* Cloud controller tailored for FlowCraft Pro (multi-page, IndexedDB). */
import { FlowCloud } from "./flowcraft-cloud.js";
import { initExtras, FCDialog, FCQueue, FCStatus, FCSize, FCPalette , FCClip } from "./flowcraft-extras.js";
import { FCTransform } from "./flowcraft-transform.js";
import { FCAssets } from "./flowcraft-assets.js";
import { FCShareOut } from "./flowcraft-share.js";
import { FCFind } from "./flowcraft-find.js";
import { FCStarters } from "./flowcraft-starters.js";
import { FCExport } from "./flowcraft-export.js";
import { FCPrefs, FCTheme, FCTokens, FCArrange, FCGuides } from "./flowcraft-uikit.js";
import { FCHistory, FCShare, FCComments, FCTrash, FCTags } from "./flowcraft-workspace.js";
import { FCBridge } from "./flowcraft-bridge.js";
import { FCCollab } from "./flowcraft-collab.js";

const CFG = window.FC_TOOL;
FlowCloud.init(CFG.tool);

const $ = s => document.querySelector(s);
const fcEsc = t => String(t??"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
let currentId = null, currentStamp = null, readOnly = false;
let saveTimer = null, dirty = false, ready = false, retryTimer = null, retries = 0, warnedSize = false;
const setStatus = (state, text) => FCStatus.set(state, text);

const FRESH = !!new URLSearchParams(location.search).get("new");   // read now: the first save cleans the address
const user = await FlowCloud.gate("login.html");

async function boot(){
  try { if (window.fcInitDone) await window.fcInitDone; } catch(e){ }
  const shared = FlowCloud.sharedId();
  const wantId = new URLSearchParams(location.search).get("id");
  const isNew  = new URLSearchParams(location.search).get("new") || new URLSearchParams(location.search).get("starter");
  let loaded = shared ? await FlowCloud.get(shared)
             : wantId ? await FlowCloud.get(wantId)
             : (isNew ? null : await FlowCloud.load());
  if (loaded){
    currentId = loaded.id; readOnly = loaded.readOnly; currentStamp = loaded.stamp || null;
    if (loaded.data && CFG.valid(loaded.data)){
      window.fcApplyDoc(loaded.data);
    }
    setStatus(readOnly ? "offline" : "saved", readOnly ? "Shared (read-only)" : "Loaded");
  } else {
    currentId = null; currentStamp = null;
    if (isNew && window.fcNewDoc){
      window.fcNewDoc();
      window.doc.title = await FlowCloud.nextTitle("Diagram");
    }
    setStatus("saved","New project");
  }
  if (readOnly) { enterReadOnly(); return; }
  ready = true;
  await restorePending();
  saveNow();
}

async function restorePending(){
  const p = FCQueue.peek();
  if (!p || !p.payload) return;
  if (p.meta && p.meta.id && p.meta.id !== currentId) return;
  const when = new Date(p.ts).toLocaleString();
  FCDialog.modal("Unsaved work recovered", `
    <p style="color:#4A5160;line-height:1.55;font-size:13.5px">
      A save from <b>${fcEsc(when)}</b> did not reach its file. It was kept in this window.
      Restore it, or discard and keep what's currently on screen?
    </p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px">
      <button class="tbtn" id="fcPendDrop">Discard</button>
      <button class="tbtn" id="fcPendUse" style="background:#3D6BFF;color:#fff">Restore</button>
    </div>`);
  await new Promise(res=>{
    $("#fcPendDrop").onclick = ()=>{ FCQueue.clear(); FCDialog.close(); res(); };
    $("#fcPendUse").onclick = ()=>{
      if (CFG.valid(p.payload)) window.fcApplyDoc(p.payload);
      FCQueue.clear(); FCDialog.close(); res();
    };
  });
}

function enterReadOnly(){
  ["#fcSaveBtn","#fcShareBtn"].forEach(s=>{
    const el=$(s); if(el){ el.disabled=true; el.style.opacity=.5; el.style.pointerEvents="none"; }
  });
  const b=document.createElement("div");
  b.style.cssText="position:fixed;bottom:14px;left:50%;transform:translateX(-50%);background:#171A21;color:#fff;padding:9px 14px;border-radius:9px;font-size:13px;z-index:99999;display:flex;align-items:center;gap:12px";
  b.innerHTML = `<span>Read-only shared view.</span>
    <button id="fcCopyMine" style="height:28px;padding:0 12px;border:none;border-radius:7px;background:#3D6BFF;color:#fff;font-size:12.5px;font-weight:600;cursor:pointer">Save a copy I can edit</button>`;
  document.body.appendChild(b);
  b.querySelector("#fcCopyMine").onclick = async ()=>{
    try{
      const t = await FlowCloud.nextTitle("Copy of " + (window.doc?.title || "diagram"));
      const r = await FlowCloud.duplicate(window.doc, t);
      location.href = new URL(location.href).pathname + "?id=" + r.id;
    }catch(e){ alert("Could not copy: " + (e.message||e)); }
  };
}

/* Postgres guard errors are permanent — retrying can never succeed. */
function permanentError(e){
  const m = String((e && (e.message || e.hint || e.details)) || "").toLowerCase();
  if (m.includes("document too large")) return "This project is too large to save (2 MB limit). Try replacing large embedded images with smaller versions, then save again.";
  if (m.includes("project limit reached")) return "You've reached the 200-project limit for this tool. Delete an old project, then save again.";
  if (m.includes("invalid tool")) return "This tool isn't recognised by the database. Re-run the setup SQL.";
  // An expired/!invalid token will never succeed on retry either — backing off
  // for 30s forever would leave the user drawing into a void.
  if (m.includes("jwt") || m.includes("token is expired") || m.includes("not authenticated")
      || m.includes("unauthorized") || m.includes("invalid claim"))
    return "Your session expired. Sign in again to keep saving — your work is safe on this device.";
  return null;
}

let saveInFlight = false, saveAgain = false;
async function saveNow(){
  if (readOnly) return;
  // Two saves in flight at once both send the stamp they loaded with, so
  // the second is guaranteed to look like a conflict even though it isn't.
  // Coalesce instead: remember that another save is wanted and run it after.
  if (saveInFlight){ saveAgain = true; return; }
  saveInFlight = true;
  clearTimeout(retryTimer);
  try{
    setStatus("editing","Saving…");
    if (window.fcSyncPage) window.fcSyncPage();  // flush current page into doc

    const sz = FCSize.check(window.doc);
    if (!sz.ok && !warnedSize){
      warnedSize = true;
      // Don't just tell them it's too big — offer the actual remedy.
      const a = FCAssets.audit(window.doc);
      if (a.count) setTimeout(()=>fcMigrateAssets(true), 400);
      else if (window.toast) window.toast(sz.msg);
    }

    const res = await FlowCloud.save(window.doc, { id: currentId, title: CFG.titleOf(), stamp: currentStamp });
    currentId = res.id; currentStamp = res.stamp;
    dirty = false; retries = 0; FCQueue.clear();
    setStatus("saved","Saved " + new Date().toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"}));
    const u=new URL(location.href); u.searchParams.set("id",currentId); u.searchParams.delete("share"); u.searchParams.delete("new"); u.searchParams.delete("starter");
    history.replaceState(null,"",u);
    if (typeof window.fcAfterSave === "function") window.fcAfterSave();
    if (window.fcRefreshTitle) window.fcRefreshTitle();
  }catch(e){
    if (e && e.code === "CONFLICT"){ handleConflict(); return; }
    const perm = permanentError(e);
    if (perm){
      FCQueue.stash(window.doc, { id: currentId, title: CFG.titleOf() });
      setStatus("failed", "Not saved");
      window.toast ? window.toast(perm) : alert(perm);
      return;
    }
    FCQueue.stash(window.doc, { id: currentId, title: CFG.titleOf() });
    retries++;
    const wait = Math.min(30000, 2000 * Math.pow(2, retries - 1));
    setStatus("failed", `Not saved — retrying in ${Math.round(wait/1000)}s`);
    retryTimer = setTimeout(saveNow, wait);
  } finally {
    saveInFlight = false;
    if (saveAgain){ saveAgain = false; scheduleSave(); }
  }
}

function handleConflict(){
  setStatus("failed","Save conflict");
  FCQueue.stash(window.doc, { id: currentId, title: CFG.titleOf() });
  const mine = window.doc;
  FCDialog.modal("This diagram changed elsewhere", `
    <p style="color:#4A5160;line-height:1.55;font-size:13.5px">
      Another tab or device saved this diagram after you opened it. Overwrite it with
      your version, or reload theirs? Your current work is saved on this device either way.
    </p>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap">
      <button class="tbtn" id="fcCfReload">Reload theirs</button>
      <button class="tbtn" id="fcCfCopy">Save mine as a copy</button>
      <button class="tbtn" id="fcCfForce" style="background:#E5484D;color:#fff">Overwrite</button>
    </div>`);
  $("#fcCfReload").onclick = ()=>{ FCQueue.clear(); location.reload(); };
  $("#fcCfCopy").onclick = async ()=>{
    try{
      const t = await FlowCloud.nextTitle("Copy of " + (mine?.title || "diagram"));
      const r = await FlowCloud.duplicate(mine, t);
      FCQueue.clear(); FCDialog.close();
      location.href = new URL(location.href).pathname + "?id=" + r.id;
    }catch(e){ alert("Could not copy: "+(e.message||e)); }
  };
  $("#fcCfForce").onclick = async ()=>{
    try{
      const r = await FlowCloud.save(mine, { id: currentId, title: CFG.titleOf(), force:true });
      currentId = r.id; currentStamp = r.stamp; dirty=false; FCQueue.clear();
      FCDialog.close(); setStatus("saved","Saved (overwrote)");
    }catch(e){ alert("Overwrite failed: "+(e.message||e)); }
  };
}

window.fcAutoSave = () => {
  if (readOnly || !ready) return;   // ignore Pro's startup autosave until cloud doc is applied
  dirty = true; setStatus("editing","Editing…");
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveNow, 1800);
};

$("#fcSaveBtn") && ($("#fcSaveBtn").onclick = saveNow);
/* Tell the host page a cloud save exists, so its own Ctrl+S branch stands
   aside instead of also downloading a .json. Both used to fire. */
window.fcCloudSave = saveNow;
document.addEventListener("keydown", e=>{
  // Ctrl+S saves; Ctrl+Shift+S is the host tool's "download a copy" and is
  // deliberately left alone.
  if ((e.ctrlKey||e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase()==="s"){
    e.preventDefault(); saveNow();
  }
});
window.addEventListener("beforeunload", e=>{ if(dirty){ e.preventDefault(); e.returnValue=""; } });
window.addEventListener("online", ()=>{ if (dirty || FCQueue.peek()) saveNow(); });

const openModal = (t,h) => FCDialog.modal(t,h);
$("#fcModalClose") && ($("#fcModalClose").onclick = ()=> FCDialog.close());
$("#fcModal") && $("#fcModal").addEventListener("click", e=>{ if(e.target.id==="fcModal") FCDialog.close(); });

$("#fcShareBtn") && ($("#fcShareBtn").onclick = async () => {
  if (!currentId) await saveNow();
  if (!currentId) return;
  try{
    const url = await FlowCloud.makeShareLink(currentId);
    openModal("Share this diagram",
      `<p style="margin-bottom:10px;color:#4A5160">Anyone with this link can <b>view</b> (not edit) this diagram:</p>
       <div style="display:flex;gap:8px">
         <input id="fcShareUrl" value="${fcEsc(url)}" readonly style="flex:1;height:38px;padding:0 10px;border:1px solid #D3D8E3;border-radius:8px;font-size:13px">
         <button class="tbtn" id="fcCopyUrl" style="background:var(--accent,#3D6BFF);color:#fff">Copy</button>
       </div>`);
    $("#fcCopyUrl").onclick = ()=>{ $("#fcShareUrl").select(); FCClip.write(url); $("#fcCopyUrl").textContent="Copied ✓"; };
  }catch(e){ alert("Could not create share link: "+(e.message||e)); }
});

async function openProjects(){
  openModal("Your projects", "<p style='color:#8B93A5'>Loading…</p>");
  const rows = await FlowCloud.list();
  const curTitle = (window.doc && window.doc.title) || "Untitled diagram";
  const nameEditor = currentId ? `
    <div style="display:flex;gap:8px;margin-bottom:12px;padding-bottom:12px;border-bottom:1px solid #EEF0F5">
      <input id="fcNameInput" value="${fcEsc(curTitle)}" style="flex:1;height:36px;padding:0 10px;border:1px solid #D3D8E3;border-radius:8px;font-size:14px">
      <button class="tbtn" id="fcRenameCur" style="background:var(--accent,#3D6BFF);color:#fff">Rename</button>
    </div>` : "";
  const items = rows.map(r=>`
    <div class="fcRow" style="display:flex;align-items:center;gap:8px;padding:9px 4px;border-bottom:1px solid #EEF0F5">
      <a href="?id=${fcEsc(r.id)}" style="flex:1;color:#171A21;text-decoration:none;font-weight:${r.id===currentId?700:500}">
        ${fcEsc(r.title||"Untitled")}
        ${r.is_public?' <span style="font-size:11px;color:#2EA26B">• shared</span>':''}
      </a>
      <span style="font-size:11px;color:#8B93A5">${new Date(r.updated_at).toLocaleDateString()}</span>
      <button class="tbtn fcDup" data-id="${fcEsc(r.id)}" data-title="${fcEsc(r.title||'')}" title="Duplicate">⧉</button>
      <button class="tbtn fcRen" data-id="${fcEsc(r.id)}" data-title="${fcEsc(r.title||'')}" title="Rename">✎</button>
      <button class="tbtn fcDel" data-id="${fcEsc(r.id)}" title="Delete" style="color:#E5484D">🗑</button>
    </div>`).join("") || "<p style='color:#8B93A5'>No saved diagrams yet. Click Save to store one.</p>";
  openModal("Your projects",
    `<div style="display:flex;gap:8px;margin-bottom:12px">
       <button class="tbtn" id="fcNew" style="background:var(--accent,#3D6BFF);color:#fff">＋ New diagram</button>
       ${currentId?`<button class="tbtn" id="fcDupCur">⧉ Duplicate this one</button>`:""}
     </div>${nameEditor}${items}`);
  $("#fcNew").onclick = ()=>{ location.href = new URL(location.href).pathname + "?new=1"; };
  const dc = $("#fcDupCur");
  if (dc) dc.onclick = async ()=>{
    if (window.fcSyncPage) window.fcSyncPage();
    const t = await FlowCloud.nextTitle("Copy of " + curTitle);
    const r = await FlowCloud.duplicate(window.doc, t);
    location.href = new URL(location.href).pathname + "?id=" + r.id;
  };
  const rc = $("#fcRenameCur");
  if (rc) rc.onclick = async ()=>{
    const t = $("#fcNameInput").value.trim(); if(!t) return;
    window.doc.title = t;
    await FlowCloud.rename(currentId, t);
    setStatus("saved","Renamed");
    openProjects();
  };
  document.querySelectorAll(".fcDup").forEach(b=> b.onclick = async ()=>{
    const src = await FlowCloud.get(b.dataset.id);
    if (!src) return;
    const t = await FlowCloud.nextTitle("Copy of " + (b.dataset.title||"diagram"));
    await FlowCloud.duplicate(src.data, t);
    openProjects();
  });
  document.querySelectorAll(".fcRen").forEach(b=> b.onclick = async ()=>{
    const t = await FCDialog.prompt("Rename diagram", "Name", b.dataset.title || "");
    if(!t) return;
    await FlowCloud.rename(b.dataset.id, t);
    if(b.dataset.id===currentId && window.doc) window.doc.title = t;
    openProjects();
  });
  document.querySelectorAll(".fcDel").forEach(b=> b.onclick = async ()=>{
    const ok = await FCDialog.confirm("Delete diagram", "The project goes to the trash. You can bring it back from there.");
    if(!ok) return;
    await FlowCloud.remove(b.dataset.id);
    if(b.dataset.id===currentId){ location.href=new URL(location.href).pathname; return; }
    openProjects();
  });
}
$("#fcProjectsBtn") && ($("#fcProjectsBtn").onclick = openProjects);

$("#fcSignOut") && ($("#fcSignOut").onclick = ()=> FlowCloud.reveal());

/* Cloud sign-in and project loading. Everything after this point — fonts,
   the command palette, accessibility helpers — works perfectly well without
   a session, so a boot failure must not prevent them from loading. Before
   this guard, an offline start or a project that failed to open left
   window.FCFonts undefined, and installed fonts had no @font-face at all. */
try {
  await boot();
} catch (e) {
  console.error("Cloud features unavailable:", e);
  try { FCStatus && FCStatus.set && FCStatus.set("offline", "Working locally"); } catch (_){}
}

/* ---- extras: fonts, palette, a11y ---- */
await initExtras({
  tool: CFG.tool,
  onFonts: () => { if (typeof window.fcRefreshFonts === "function") window.fcRefreshFonts(); },
  commands: [
    { label:"Save",   group:"File", keys:"Ctrl S", run:saveNow },
    { label:"Your projects",   group:"File", run:openProjects },
    { label:"New diagram",     group:"File", run:()=>{ location.href = new URL(location.href).pathname + "?new=1"; } },
    { label:"Duplicate this diagram", group:"File", run:async ()=>{
        if (window.fcSyncPage) window.fcSyncPage();
        const t = await FlowCloud.nextTitle("Copy of " + (window.doc?.title||"diagram"));
        const r = await FlowCloud.duplicate(window.doc, t);
        location.href = new URL(location.href).pathname + "?id=" + r.id;
      } },
    { label:"Open the folder of my projects", group:"File", run:()=> FlowCloud.reveal() },
    { label:"Show this project in its folder", group:"File", run:()=> FlowCloud.reveal(currentId) },
    { label:"Back to FlowCraft hub", group:"Navigate", run:()=> location.href="flowcraft-hub.html" },
  ]
});
const fb = document.querySelector("#fcFontsBtn");
if (fb) { fb.dataset.fcNoPal = "1"; fb.onclick = () => window.FCFonts.openManager(); }
FCPalette.fromButtons("#toolbar button");

const DOC_FOR_SEND = () => window.doc;
const APPLY_DOC = (d) => { window.fcApplyDoc(d); };
const titleOfSafe = () => { try { return CFG.titleOf(); } catch(e){ return "Untitled"; } };
const scheduleSave = () => { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 900); };

/* ============================================================
 * Workspace + multiplayer wiring
 * ============================================================ */

/* ---- cross-tool Send to ---- */
FCBridge.init({ tool: CFG.tool, getDoc: () => DOC_FOR_SEND() });
const sendBtn = $("#fcSendBtn");
if (sendBtn){ sendBtn.dataset.fcNoPal="1"; sendBtn.onclick = () => FCBridge.openMenu(); }

/* ---- inbound handoff from another tool ---- */
(function applyInboundHandoff(){
  const m = FCBridge.receive(CFG.tool);
  if (!m) return;
  try {
    if (typeof window.fcImportPayload === "function"){
      window.fcImportPayload(m.payload, m.from, FRESH);
      window.renderAll && window.renderAll();
      window.fitAll && requestAnimationFrame(()=>window.fitAll());
      window.toast && window.toast("Imported from " + m.from);
      saveNow();
    }
  } catch(e){ console.warn("handoff import failed", e); }
})();

/* ---- version history ---- */
const histBtn = $("#fcHistBtn");
if (histBtn){ histBtn.dataset.fcNoPal="1"; histBtn.onclick = () => {
  if (!currentId) return;
  FCHistory.open(currentId, d => {
    if (!CFG.valid || CFG.valid(d)) { APPLY_DOC(d); saveNow(); }
  }, () => DOC_FOR_SEND(), () => titleOfSafe());
}; }

/* ---- comments (list + canvas pins) ---- */
const cmtBtn = $("#fcCmtBtn");
if (cmtBtn){ cmtBtn.dataset.fcNoPal="1"; cmtBtn.onclick = () => {
  if (currentId) FCComments.open(currentId, { readOnly });
}; }

/* Pins need canvas coordinates; the collab adapter already provides them. */
function setupPins(){
  const ad = window.FC_COLLAB_ADAPTER;
  if (!currentId || !ad || !ad.docToScreen || !ad.canvasPoint) return;
  FCComments.enablePins({
    projectId: currentId,
    docToScreen: ad.docToScreen,
    canvasPoint: ad.canvasPoint,
    elementBox: ad.elementBox,     // lets a pin follow its shape
    elementAt: ad.elementAt,       // lets a new pin attach to a shape
    onCountChange: refreshCommentBadge
  });
  // Keep pins glued to the artwork through pan/zoom.
  window.fcRepaintPins = () => { FCComments.paintPins(); if (window.FCCollab) window.FCCollab.refreshCursors(); };
}
async function refreshCommentBadge(){
  if (!currentId || !cmtBtn) return;
  try{
    const n = await FCComments.count(currentId);
    cmtBtn.style.position="relative";
    let b = cmtBtn.querySelector(".fcBadge");
    if (n>0){
      if(!b){ b=document.createElement("span"); b.className="fcBadge";
        b.style.cssText="position:absolute;top:-3px;right:-3px;min-width:15px;height:15px;padding:0 3px;border-radius:8px;background:#E5484D;color:#fff;font-size:9.5px;font-weight:700;display:grid;place-items:center";
        cmtBtn.appendChild(b); }
      b.textContent = n>9 ? "9+" : String(n);
    } else if (b) b.remove();
  }catch(e){}
}

/* ---- share (people + link) replaces the old link-only dialog ---- */
if ($("#fcShareBtn")) $("#fcShareBtn").onclick = async () => {
  if (!currentId) await saveNow();
  if (currentId) FlowCloud.reveal(currentId);
};

/* ---- multiplayer ---- */
async function startCollab(){
  if (!currentId || readOnly || !window.FC_COLLAB_ADAPTER) return;
  await FCCollab.start({
    docId: currentId,
    user,
    adapter: window.FC_COLLAB_ADAPTER,
    onRemote: () => { dirty = true; scheduleSave(); }
  });
}

/* Snapshot periodically, and refresh the comment badge after saves. */
const _afterSave = () => {
  if (currentId) {
    FCHistory.maybeSnapshot(currentId, DOC_FOR_SEND(), titleOfSafe());
    refreshCommentBadge();
  }
};
window.fcAfterSave = _afterSave;

/* one computer, one person: no live session to start */
setupPins();
refreshCommentBadge();

/* ---- palette additions ---- */
FCPalette.register([
  { label:"Send to another tool", group:"Bridge", run:()=> FCBridge.openMenu() },
  { label:"Version history",      group:"File",   run:()=> currentId && FCHistory.open(currentId, d=>{ APPLY_DOC(d); saveNow(); }, ()=>DOC_FOR_SEND(), ()=>titleOfSafe()) },
  { label:"Comments",             group:"Collaborate", run:()=> currentId && FCComments.open(currentId,{readOnly}) },
  { label:"Drop a comment pin on the canvas", group:"Collaborate", run:()=>{ const on=FCComments.togglePinMode(); window.toast && window.toast(on?"Click the canvas to place a comment":"Pin mode off"); } },
  { label:"Tags — organise this project", group:"File", run:async ()=>{ if(currentId) await FCTags.edit(currentId, []); } },
  { label:"Trash",                group:"File",   run:()=> FCTrash.open() },
]);

/* ---- uikit: theme, prefs, colour tokens, arrange ---- */
FCTheme.init();
const ELEMENTS = () => (window.FC_COLLAB_ADAPTER ? window.FC_COLLAB_ADAPTER.list() : []);
FCPalette.register([
  { label:"Toggle dark mode",  group:"View", run:()=> FCTheme.toggle() },
  { label:"Preferences",       group:"Setup", run:()=> FCPrefs.open() },
  { label:"Colours — document palette", group:"Design", run:()=>
      FCTokens.open(window.doc||{}, ELEMENTS(), ()=>{ window.renderAll && window.renderAll(); window.fcAutoSave && window.fcAutoSave(); }) },
]);

/* ---- export presets ---- */
if (window.FC_EXPORT_SOURCE){
  FCExport.init(window.FC_EXPORT_SOURCE);
  FCPalette.register([
    { label:"Export — presets (PNG, SVG, PDF, print)", group:"File", run:()=> FCExport.open() },
  ]);
  const eb = document.querySelector("#fcExportBtn");
  if (eb){ eb.dataset.fcNoPal="1"; eb.onclick = ()=> FCExport.open(); }
}

/* ---- starter gallery on empty documents ---- */
FCStarters.init({
  tool: CFG.tool,
  isEmpty: () => { try { const els = window.FC_COLLAB_ADAPTER ? window.FC_COLLAB_ADAPTER.list() : []; return !els.length; } catch(e){ return false; } },
  onPick: () => { if (window.fcAutoSave) window.fcAutoSave(); }
});
// Give the tool a beat to finish its first render before judging emptiness.
setTimeout(()=>{
  if (readOnly) return;
  // A ?starter= link from the hub builds that example straight away.
  if (FCStarters.fromURL()) return;
  FCStarters.maybeShow();
}, 350);
FCPalette.register([
  { label:"Start from a template", group:"File", run:()=> FCStarters.open() },
]);

/* ---- session expiry: the one hole in the save system ---- */
FlowCloud.client.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_OUT" || event === "USER_DELETED"){
    setStatus("failed", "Signed out");
    FCDialog.modal("Your session ended", `
      <p style="color:#4A5160;line-height:1.55;font-size:13.5px">
        You've been signed out, so changes can no longer be saved. Your work is
        kept safely on this device — sign in again and it will be restored.
      </p>
      <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:18px">
        <button class="tbtn" id="fcReauth" style="background:#3D6BFF;color:#fff">Sign in again</button>
      </div>`);
    const b = document.getElementById("fcReauth");
    if (b) b.onclick = () => {
      // Stash first so nothing is lost across the redirect.
      try { FCQueue.stash(DOC_FOR_SEND(), { id: currentId, title: titleOfSafe() }); } catch(e){}
      location.href = "login.html?next=" + encodeURIComponent(location.href);
    };
  }
});

/* An auth failure during save is permanent until the user signs in again. */
window.fcAuthError = (e) => {
  const m = String((e && e.message) || "").toLowerCase();
  return m.includes("jwt") || m.includes("token") || m.includes("not authenticated")
      || m.includes("unauthorized") || m.includes("401");
};

/* ---- document title in the toolbar (click to rename) ---- */
(function docTitleField(){
  const el = document.querySelector("#fcDocTitle");
  if (!el) return;
  const read = () => { try { return titleOfSafe(); } catch(e){ return "Untitled"; } };
  const paint = () => { if (document.activeElement !== el) el.value = read(); };
  window.fcRefreshTitle = paint;
  paint();
  el.addEventListener("focus", ()=>{ el.style.borderColor="#D3D8E3"; el.style.background="#fff"; el.select(); });
  el.addEventListener("blur", ()=>{
    el.style.borderColor="transparent"; el.style.background="transparent";
    const v = el.value.trim();
    if (!v || v === read()) { paint(); return; }
    if (window.doc) window.doc.title = v;
    if (currentId) FlowCloud.rename(currentId, v).catch(()=>{});
    if (window.fcAutoSave) window.fcAutoSave();
  });
  el.addEventListener("keydown", e=>{
    if (e.key === "Enter"){ e.preventDefault(); el.blur(); }
    if (e.key === "Escape"){ paint(); el.blur(); }
    e.stopPropagation();   // don't let tool shortcuts fire while typing a name
  });
})();

/* ---- find in document (Ctrl/Cmd+F) ---- */
if (window.FC_COLLAB_ADAPTER){
  FCFind.init({
    adapter: window.FC_COLLAB_ADAPTER,
    textOf: el => el.text || el.name || (el.props && (el.props.text || el.props.name)) || "",
    focus: el => {
      const ad = window.FC_COLLAB_ADAPTER;
      // Centre the match if the tool can tell us where it is.
      if (ad.elementBox && window.fcCenterOn){
        const b = ad.elementBox(ad.idOf(el));
        if (b) window.fcCenterOn(b);
      }
      if (window.fcSelectElement) window.fcSelectElement(ad.idOf(el));
    }
  });
  FCPalette.register([
    { label:"Find in document", group:"Edit", keys:"Ctrl F", run:()=> FCFind.open() },
  ]);
}

/* ============================================================
 * Getting work OUT: clipboard, diagram-as-code, live embed
 * ============================================================ */
if (window.FC_EXPORT_SOURCE){
  FCShareOut.init({ source: window.FC_EXPORT_SOURCE, graph: window.FC_GRAPH || null });
  const copyBtn = document.querySelector("#fcCopyBtn");
  if (copyBtn){
    copyBtn.dataset.fcNoPal = "1";
    copyBtn.onclick = async () => {
      let pub = false;
      try {
        const { data } = await FlowCloud.client.from("projects")
          .select("is_public").eq("id", currentId).single();
        pub = !!(data && data.is_public);
      } catch(e){}
      FCShareOut.open(currentId, { isPublic: pub });
    };
  }
  FCPalette.register([
    { label:"Copy as image to clipboard", group:"Share", keys:"Ctrl Shift C",
      run:async ()=>{ try{ const d=await FCShareOut.copyPNG({scale:2});
        window.toast && window.toast(`Image copied (${d}px)`); }
        catch(e){ window.toast && window.toast(e.message); } } },
    { label:"Copy & embed — all formats", group:"Share",
      run:()=> FCShareOut.open(currentId, {}) },
    ...(window.FC_GRAPH ? [
      { label:"Copy as Mermaid", group:"Share", run:async ()=>{
          const m = FCShareOut.toMermaid();
          if(!m){ window.toast && window.toast("Nothing to convert"); return; }
          await FCClip.write(m);
          window.toast && window.toast("Mermaid copied"); } },
      { label:"Copy as Graphviz DOT", group:"Share", run:async ()=>{
          const d = FCShareOut.toDOT();
          if(!d){ window.toast && window.toast("Nothing to convert"); return; }
          await FCClip.write(d);
          window.toast && window.toast("DOT copied"); } },
    ] : []),
  ]);
  // Ctrl/Cmd+Shift+C — the shortcut people already expect for "copy image".
  document.addEventListener("keydown", async e => {
    if ((e.ctrlKey||e.metaKey) && e.shiftKey && e.key.toLowerCase()==="c"){
      e.preventDefault();
      try{ const d = await FCShareOut.copyPNG({scale:2});
        window.toast && window.toast(`Image copied (${d}px)`); }
      catch(err){ window.toast && window.toast(err.message); }
    }
  }, true);
}

/* ============================================================
 * Presentation mode — fullscreen, chrome hidden
 * ============================================================ */
const FCPresent = {
  on:false,
  toggle(){ this.on ? this.exit() : this.enter(); },
  enter(){
    this.on = true;
    document.body.classList.add("fc-presenting");
    if (!document.getElementById("fcPresentCSS")){
      const st=document.createElement("style"); st.id="fcPresentCSS";
      st.textContent = `
        .fc-presenting #toolbar, .fc-presenting .toolbar,
        .fc-presenting #panel, .fc-presenting #inspector,
        .fc-presenting #right, .fc-presenting .panel,
        .fc-presenting #fcCollabBar, .fc-presenting #fcPinLayer{ display:none !important; }
        .fc-presenting #stage, .fc-presenting #canvas{ inset:0 !important; }
        #fcPresentBar{ position:fixed; bottom:16px; left:50%; transform:translateX(-50%);
          display:flex; gap:8px; align-items:center; background:rgba(23,26,33,.9); color:#fff;
          padding:8px 12px; border-radius:11px; z-index:100001; font-size:12.5px;
          opacity:.25; transition:opacity .2s; }
        #fcPresentBar:hover{ opacity:1; }
        #fcPresentBar button{ background:#2A2E38; color:#fff; border:none; border-radius:7px;
          padding:5px 10px; font-size:12px; cursor:pointer; }`;
      document.head.appendChild(st);
    }
    if (!document.getElementById("fcPresentBar")){
      const bar=document.createElement("div"); bar.id="fcPresentBar";
      bar.innerHTML = `<span>Presenting</span>
        <button id="fcPresFit">Fit</button>
        <button id="fcPresOut">Exit (Esc)</button>`;
      document.body.appendChild(bar);
      bar.querySelector("#fcPresFit").onclick = ()=> window.fitAll && window.fitAll();
      bar.querySelector("#fcPresOut").onclick = ()=> this.exit();
    }
    document.getElementById("fcPresentBar").style.display="flex";
    try{ document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); }catch(e){}
    setTimeout(()=>{ window.fitAll && window.fitAll(); }, 120);
    this._esc = e => { if (e.key === "Escape") this.exit(); };
    document.addEventListener("keydown", this._esc);
  },
  exit(){
    this.on = false;
    document.body.classList.remove("fc-presenting");
    const b=document.getElementById("fcPresentBar"); if(b) b.style.display="none";
    try{ document.fullscreenElement && document.exitFullscreen(); }catch(e){}
    if (this._esc) document.removeEventListener("keydown", this._esc);
    setTimeout(()=>{ window.fitAll && window.fitAll(); }, 120);
  }
};
window.FCPresent = FCPresent;
FCPalette.register([
  { label:"Present — fullscreen, hide panels", group:"View", run:()=> FCPresent.toggle() },
]);

/* ============================================================
 * Embed mode: ?embed=1 strips chrome so an iframe shows only art
 * ============================================================ */
if (new URLSearchParams(location.search).get("embed") === "1"){
  document.body.classList.add("fc-presenting");
  const st=document.createElement("style");
  st.textContent = `.fc-presenting #toolbar,.fc-presenting .toolbar,.fc-presenting #panel,
    .fc-presenting #inspector,.fc-presenting #right,.fc-presenting .panel{display:none !important}
    body{overflow:hidden}`;
  document.head.appendChild(st);
  setTimeout(()=>{ window.fitAll && window.fitAll(); }, 200);
}

/* ============================================================
 * Link one project to another — an architecture diagram that
 * references its schema diagram, etc. Stored on the document so
 * it travels with exports and version history.
 * ============================================================ */
async function fcLinkProject(){
  if (!currentId){ window.toast && window.toast("Save this project first"); return; }
  const rows = await FlowCloud.listAll(100);
  const mine = rows.filter(r => r.id !== currentId);
  const doc = window.doc || {};
  doc.links = doc.links || [];
  const TOOLNAME = { pro:"FlowCraft Pro", proto:"Prototyper", poster:"Poster", schema:"Schema", data:"Data" };
  FCDialog.modal("Linked projects", `
    <p style="color:#6B7385;font-size:12.5px;line-height:1.5;margin-bottom:12px">
      Link related work so anyone opening this can jump straight to it —
      an architecture diagram and the schema it describes, for instance.
    </p>
    ${doc.links.length ? `
      <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8B93A5;margin-bottom:6px">Linked</div>
      ${doc.links.map(l=>`
        <div style="display:flex;align-items:center;gap:8px;padding:8px 4px;border-bottom:1px solid #EEF0F5">
          <a href="${fcEsc(l.file)}?id=${fcEsc(l.id)}" style="flex:1;font-size:13px;color:#2C50CC;text-decoration:none">${fcEsc(l.title)}</a>
          <span style="font-size:11px;color:#8B93A5">${fcEsc(l.tool)}</span>
          <button class="tbtn fcUnlink" data-id="${fcEsc(l.id)}" style="color:#E5484D">&#10005;</button>
        </div>`).join("")}` : ""}
    <div style="font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8B93A5;margin:14px 0 6px">Add a link</div>
    <select id="fcLinkSel" style="width:100%;height:38px;border:1px solid #D3D8E3;border-radius:9px;font-size:13px;padding:0 9px">
      <option value="">Choose a project…</option>
      ${mine.map(r=>`<option value="${fcEsc(r.id)}" data-tool="${fcEsc(r.tool)}" data-title="${fcEsc(r.title||"Untitled")}">${fcEsc(r.title||"Untitled")} · ${fcEsc(TOOLNAME[r.tool]||r.tool)}</option>`).join("")}
    </select>
    <button class="tbtn" id="fcLinkAdd" style="background:#3D6BFF;color:#fff;width:100%;margin-top:9px">Link it</button>`);

  const FILES = { pro:"flowcraft-pro.html", proto:"flowcraft-proto.html",
                  poster:"flowcraft-poster.html", schema:"flowcraft-schema.html", data:"flowcraft-data.html" };
  document.getElementById("fcLinkAdd").onclick = () => {
    const sel = document.getElementById("fcLinkSel");
    const o = sel.selectedOptions[0];
    if (!o || !o.value) return;
    if (doc.links.some(l=>l.id===o.value)){ window.toast && window.toast("Already linked"); return; }
    doc.links.push({ id:o.value, title:o.dataset.title, tool:o.dataset.tool, file:FILES[o.dataset.tool]||"flowcraft-hub.html" });
    if (window.fcAutoSave) window.fcAutoSave();
    fcLinkProject();
  };
  document.querySelectorAll(".fcUnlink").forEach(b=> b.onclick = ()=>{
    doc.links = doc.links.filter(l=>l.id!==b.dataset.id);
    if (window.fcAutoSave) window.fcAutoSave();
    fcLinkProject();
  });
}
FCPalette.register([
  { label:"Linked projects — connect related work", group:"File", run:()=> fcLinkProject() },
]);

/* ============================================================
 * Embedded images: offer to move them into Storage
 * ============================================================ */
window.fcProjectId = null;
const _syncPid = () => { window.fcProjectId = currentId; };
setInterval(_syncPid, 1500); _syncPid();

async function fcMigrateAssets(auto = false){
  const doc = DOC_FOR_SEND();
  const a = FCAssets.audit(doc);
  if (!a.count){
    if (!auto) FCDialog.modal("Images", `
      <p style="color:#4A5160;font-size:13.5px;line-height:1.55">
        No embedded images in this project — any artwork is already stored
        outside the document, so it doesn't count against the 2 MB limit.
      </p>`);
    return;
  }
  FCDialog.modal("Move images out of the document", `
    <p style="color:#4A5160;font-size:13.5px;line-height:1.55">
      This project embeds <b>${a.count} image${a.count>1?"s":""}</b> (${a.mb} MB) directly in
      the document, which is ${a.totalMb} MB in total. Documents are capped at 2 MB.
    </p>
    <p style="color:#4A5160;font-size:13.5px;line-height:1.55;margin-top:9px">
      Moving them to image storage keeps them exactly as they look, but they
      stop counting against that limit.
    </p>
    <div id="fcMigProg" style="display:none;font-size:12.5px;color:#4A5160;margin-top:12px"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end;margin-top:16px">
      <button class="tbtn" id="fcMigNo">Not now</button>
      <button class="tbtn" id="fcMigGo" style="background:#3D6BFF;color:#fff">Move ${a.count} image${a.count>1?"s":""}</button>
    </div>`);
  document.getElementById("fcMigNo").onclick = () => FCDialog.close();
  document.getElementById("fcMigGo").onclick = async () => {
    const prog = document.getElementById("fcMigProg");
    const btn = document.getElementById("fcMigGo");
    btn.disabled = true; btn.style.opacity = .6;
    prog.style.display = "block";
    const r = await FCAssets.migrate(doc, currentId, (i,n)=>{ prog.textContent = `Moving image ${i} of ${n}…`; });
    if (r.moved) { APPLY_DOC(doc); await saveNow(); }
    prog.textContent = r.failed
      ? `Moved ${r.moved}. ${r.failed} could not be moved — they stay embedded.`
      : `Moved all ${r.moved}. The document is now ${FCAssets.audit(DOC_FOR_SEND()).totalMb} MB.`;
    btn.textContent = "Done"; btn.disabled = false; btn.style.opacity = 1;
    btn.onclick = () => FCDialog.close();
  };
}
window.fcMigrateAssets = fcMigrateAssets;

/* Path effects — Illustrator's Offset Path and Roughen. */
FCPalette.register([
  { label:"Offset path — grow or shrink an outline", group:"Shape",
    run:()=> window.fcOpenPathFX && window.fcOpenPathFX("offset") },
  { label:"Roughen — hand-drawn wobble", group:"Shape",
    run:()=> window.fcOpenPathFX && window.fcOpenPathFX("roughen") },
  { label:"Flip horizontal", group:"Shape", run:()=> window.fcFlipSel && window.fcFlipSel("h") },
  { label:"Flip vertical", group:"Shape", run:()=> window.fcFlipSel && window.fcFlipSel("v") },
]);

/* ============================================================
 * Transform Again (Ctrl/Cmd+D) — Illustrator's step-and-repeat
 *
 * The module is tool-agnostic; this adapter teaches it how Pro
 * duplicates and moves. duplicateSel() offsets clones by 24px as a
 * visual cue, which is wrong for a precise repeat, so we subtract it.
 * ============================================================ */
FCTransform.init({
  hasSelection: () => !!(window.sel && window.sel.size),
  selection: () => [...(window.sel || [])],
  select: (ids) => { if (!window.sel) return; window.sel.clear(); for (const id of ids) window.sel.add(id); },
  duplicate: () => {
    const before = new Set(window.sel);
    window.duplicateSel();
    const made = [...window.sel].filter(id => !before.has(id));
    // Undo duplicateSel's cosmetic offset so a repeat is exact.
    for (const id of made){ const sh = window.byId(id); if (sh){ sh.x -= 24; sh.y -= 24; } }
    return made;
  },
  move: (ids, dx, dy) => {
    for (const id of ids){ const sh = window.byId(id); if (sh){ sh.x += dx; sh.y += dy; } }
  },
  bounds: (ids) => {
    let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
    for (const id of ids){ const s = window.byId(id); if (!s) continue;
      x1=Math.min(x1,s.x); y1=Math.min(y1,s.y); x2=Math.max(x2,s.x+s.w); y2=Math.max(y2,s.y+s.h); }
    return Number.isFinite(x1) ? { x:x1, y:y1, w:x2-x1, h:y2-y1 } : null;
  },
  mirror: (ids, axis, cx, cy) => {
    for (const id of ids){ const s = window.byId(id); if (!s) continue;
      if (axis === "h"){ s.x = 2*cx - s.x - s.w; s.flipH = !s.flipH; }
      else { s.y = 2*cy - s.y - s.h; s.flipV = !s.flipV; }
    }
  },
  pushHistory: () => window.pushHistory && window.pushHistory(),
  commit: () => { window.renderAll && window.renderAll(); scheduleSave(); },
});
window.FCTransform = FCTransform;

FCPalette.register([
  // Ctrl+D is Duplicate and always has been meant to be; Transform Again moved
  // to Ctrl+Alt+D when it turned out to be swallowing Duplicate. This label
  // still said Ctrl+D, which is the fourth documented-but-wrong shortcut found
  // in this repo — hence the assertion in shortcut-fixes.test.mjs.
  { label:"Transform again (Ctrl+Alt+D) — repeat the last move", group:"Edit",
    run:()=> FCTransform.again() },
  { label:"Step and repeat…", group:"Edit", run:()=> FCTransform.openStepRepeat() },
]);
