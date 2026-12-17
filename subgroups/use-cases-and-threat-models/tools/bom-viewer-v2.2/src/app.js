// The BOM viewer v2 page: loads BOM files, builds the data with model.js, and shows the views.
// The loading code follows v1's src/app.js (addText, addFiles, ordered, drag and drop).
// It also keeps the edits made in the details drawer (see edit.js): the changed BOMs, undo and redo, and the download.
"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  // {name, path, text, doc, role, useCase, base}, in the order added. `base` is the data as loaded or last downloaded,
  // so a file is changed while JSON.stringify(doc) differs from it.
  const files = [];
  const undo = [], redo = []; // {file, before, after, label}
  const changed = (f) => JSON.stringify(f.doc) !== f.base;

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined) continue;
      if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    for (const kid of kids) if (kid !== null && kid !== undefined) node.append(kid);
    return node;
  }

  // ---------------------------------------------------------------- messages
  function message(kind, text) {
    const box = el("div", { class: "msg " + kind }, el("span", { text }));
    box.append(el("button", { type: "button", "aria-label": "Dismiss", text: "×", onclick: () => box.remove() }));
    $("messages").append(box);
  }
  function clearMessages() { $("messages").replaceChildren(); }

  // ---------------------------------------------------------------- loading
  /** Add one file's text. Returns a problem message, or null when the file was added. */
  function addText(name, path, text) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    let doc;
    try {
      doc = JSON.parse(text);
    } catch (e) {
      return name + " is not valid JSON: " + e.message;
    }
    if (!BomAnalysis.isCycloneDx2(doc)) {
      return name + " is not a CycloneDX 2.0 BOM. The viewer takes BOMs with specFormat 'CycloneDX' and specVersion '2.0'.";
    }
    if (files.some((f) => f.text === text)) return name + " is already loaded.";
    const same = files.findIndex((f) => f.name === name);
    const entry = { name, path, text, doc, role: BomAnalysis.docRole(doc), useCase: BomAnalysis.useCaseOf(doc), base: JSON.stringify(doc) };
    if (same >= 0) {
      if (changed(files[same])) message("info", "The edits to the earlier " + name + " were not downloaded, and are replaced by the new file.");
      dropHistory(files[same]);
      files[same] = entry;
      message("info", "Replaced the earlier " + name + " with the new file of the same name.");
    } else {
      files.push(entry);
    }
    return null;
  }

  async function addFiles(list) {
    clearMessages();
    for (const file of list) {
      let text;
      try {
        text = await file.text();
      } catch (e) {
        message("error", file.name + " could not be read. Drop files, not folders.");
        continue;
      }
      const problem = addText(file.name, file.webkitRelativePath || file.name, text);
      if (problem) message("error", problem);
    }
    update();
  }

  function removeFile(i) {
    dropHistory(files[i]);
    files.splice(i, 1);
    clearMessages();
    update();
  }

  /** System BOMs first, then threat-model BOMs, each in the order added. */
  function ordered() {
    return files.filter((f) => f.role === "system").concat(files.filter((f) => f.role !== "system"));
  }

  // ---------------------------------------------------------------- editing
  /** The use case of a TM-BOM as model.js names it. */
  const useCaseId = (f) => (typeof f.useCase === "string" && f.useCase ? f.useCase : "file:" + f.name.replace(/\.json$/i, ""));
  function dropHistory(f) {
    for (const l of [undo, redo]) for (let i = l.length - 1; i >= 0; i--) if (l[i].file === f) l.splice(i, 1);
  }
  /** Where a threat, control or risk of the views is in the loaded TM-BOMs. The views add "@use-case" to IDs that clash. */
  function locate(kind, viewId, uc) {
    const refId = String(viewId).split("@")[0];
    const tms = ordered().filter((f) => f.role !== "system");
    const file = tms.find((f) => useCaseId(f) === uc && BomEdit.find(f.doc, kind, refId));
    if (!file) return null;
    const loc = { file: file.name, refId, kind, doc: file.doc, obj: BomEdit.find(file.doc, kind, refId), layoutKept: BomEdit.keepsLayout(file.text),
      also: tms.filter((f) => f !== file && BomEdit.find(f.doc, kind, refId)).map((f) => f.name), _f: file };
    loc.targets = linkTargets(loc);
    return loc;
  }
  /** The items a link may point at: those the TM-BOM declares. A TM-BOM normally carries its slice of the system BOM;
   *  when it declares no component, actor or flow, the architecture items of the loaded system BOM are offered instead. */
  function linkTargets(loc) {
    const tg = BomEdit.targets(loc.doc);
    if (!tg.place.length) {
      const sys = ordered().find((f) => f.role === "system");
      if (sys) tg.place = BomEdit.targets(sys.doc).place;
    }
    return tg;
  }
  function setDoc(f, doc) { f.doc = doc; update(true); }
  function commit(loc, obj, label) {
    const f = loc._f;
    if (!files.includes(f)) return;
    const before = f.doc, after = BomEdit.replace(before, loc.kind, loc.refId, obj);
    undo.push({ file: f, before, after, label });
    redo.length = 0;
    setDoc(f, after);
  }
  function step(from, to, useAfter) {
    const x = from.pop();
    if (!x) return;
    to.push(x);
    setDoc(x.file, useAfter ? x.after : x.before);
  }
  /** Download a changed file. Its version goes up by one and its timestamp is set, unless the user turned that off. */
  function download(f) {
    const doc = $("bump").checked ? BomEdit.bump(f.doc) : f.doc;
    const text = BomEdit.serialize(doc, f.text);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = f.name;
    a.click();
    f.doc = doc; f.text = text; f.base = JSON.stringify(doc);
    update(true);
    return text;
  }
  function renderEditBar() {
    const n = files.filter(changed).length;
    $("undo").hidden = !undo.length && !redo.length;
    $("redo").hidden = $("undo").hidden;
    $("undo").disabled = !undo.length;
    $("redo").disabled = !redo.length;
    $("undo").title = undo.length ? "Undo: " + undo[undo.length - 1].label : "Nothing to undo";
    $("redo").title = redo.length ? "Redo: " + redo[redo.length - 1].label : "Nothing to redo";
    $("fchanged").hidden = !n;
    $("fchanged").textContent = n + " changed";
    $("savebar").hidden = !n;
  }

  // ---------------------------------------------------------------- showing
  function renderFileList() {
    const box = $("files");
    box.replaceChildren();
    for (const f of ordered()) {
      const i = files.indexOf(f);
      const role = f.role === "system" ? "system BOM" : "TM-BOM" + (typeof f.useCase === "string" ? " · " + f.useCase.replace(/^usecase:/, "") : "");
      const ch = changed(f);
      box.append(el("span", { class: "file" + (ch ? " changed" : ""), title: f.path },
        el("span", { class: "dot", style: "background: var(" + (f.role === "system" ? "--c-system" : "--c-threat") + ")" }),
        el("span", { class: "nm", text: f.name }),
        el("span", { class: "role", text: ch ? "changed" : role }),
        ch ? el("button", { type: "button", class: "dl", "aria-label": "Download " + f.name, title: "Download the changed file", text: "Download", onclick: () => download(f) }) : null,
        el("button", { type: "button", "aria-label": "Remove " + f.name, title: ch ? "Remove (the changes are lost)" : "Remove", text: "×", onclick: () => removeFile(i) })));
    }
  }

  /** Rebuild the views. keep: after an edit, undo or download, so the page and the selection stay. */
  function update(keep) {
    renderFileList();
    renderEditBar();
    $("fcount").textContent = String(files.length);
    const has = files.length > 0;
    $("clear").disabled = !has;
    $("empty").hidden = has;
    $("app").hidden = !has;
    if (!has) { $("status").textContent = ""; BomViews.clear(); return; }
    try {
      const built = BomModel.build(ordered().map((f) => ({ name: f.name, doc: f.doc })));
      // Notes about the loaded set (such as a missing system BOM) are shown on the Data checks page, not as banners.
      built.data.notes = built.notes;
      BomViews.setData(built.data, keep === true);
      const d = built.data;
      $("status").textContent = d.threats.length + " threats · " + d.controls.length + " controls · " + d.risks.length + " risks";
    } catch (e) {
      BomViews.clear();
      $("status").textContent = "";
      message("error", "The views could not be built: " + e.message);
    }
  }

  // ---------------------------------------------------------------- drag and drop
  let dragTimer = null;
  function showDragging() {
    document.body.classList.add("dragging");
    clearTimeout(dragTimer);
    dragTimer = setTimeout(() => document.body.classList.remove("dragging"), 200);
  }
  function hasFiles(ev) { return !!ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes("Files"); }
  function onDragOver(ev) {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
    showDragging();
  }
  function onDrop(ev) {
    if (!hasFiles(ev)) return;
    ev.preventDefault();
    document.body.classList.remove("dragging");
    addFiles(Array.from(ev.dataTransfer.files));
  }

  // ---------------------------------------------------------------- theme
  // The page follows the computer's light or dark setting. The button cycles: follow the computer, light, dark.
  // The choice is kept in this browser only, and the page works when storage is blocked.
  const THEMES = [["", "follows the computer", "◐"], ["light", "light", "☀"], ["dark", "dark", "☾"]];
  function applyTheme(v) {
    const t = THEMES.find((x) => x[0] === v) || THEMES[0];
    if (t[0]) document.documentElement.setAttribute("data-theme", t[0]); else document.documentElement.removeAttribute("data-theme");
    $("theme").textContent = t[2];
    $("theme").title = "Theme: " + t[1];
  }
  function savedTheme() { try { return localStorage.getItem("bom-viewer-theme") || ""; } catch (e) { return ""; } }
  applyTheme(savedTheme());
  $("theme").addEventListener("click", () => {
    const cur = document.documentElement.getAttribute("data-theme") || "";
    const next = THEMES[(THEMES.findIndex((x) => x[0] === cur) + 1) % THEMES.length][0];
    applyTheme(next);
    try { localStorage.setItem("bom-viewer-theme", next); } catch (e) { /* storage blocked: the choice lasts for this visit */ }
  });

  // ---------------------------------------------------------------- start
  BomViews.start();
  BomViews.setEditor({ locate, commit });
  $("undo").addEventListener("click", () => step(undo, redo, false));
  $("redo").addEventListener("click", () => step(redo, undo, true));
  $("saveall").addEventListener("click", () => files.filter(changed).forEach(download));
  // Ctrl+Z and Ctrl+Y (Cmd on a Mac) undo and redo edits, except while the user types in a field.
  document.addEventListener("keydown", (ev) => {
    if (!(ev.ctrlKey || ev.metaKey) || ev.altKey) return;
    const t = ev.target;
    if (t && t.closest && t.closest("input, textarea, select, [contenteditable]")) return;
    const k = String(ev.key).toLowerCase();
    if (k === "z" && !ev.shiftKey && undo.length) { ev.preventDefault(); step(undo, redo, false); }
    else if ((k === "y" || (k === "z" && ev.shiftKey)) && redo.length) { ev.preventDefault(); step(redo, undo, true); }
  });
  // Warn before the page closes while a file has edits that were not downloaded.
  window.addEventListener("beforeunload", (ev) => { if (files.some(changed)) { ev.preventDefault(); ev.returnValue = ""; } });
  // Close the files menu when a click lands outside it.
  document.addEventListener("click", (ev) => {
    const m = $("filesmenu");
    if (m.open && ev.target.closest && !ev.target.closest("#filesmenu")) m.open = false;
  });
  window.addEventListener("dragover", onDragOver);
  window.addEventListener("drop", onDrop);
  $("pick").addEventListener("change", (ev) => {
    addFiles(Array.from(ev.target.files));
    ev.target.value = "";
  });
  $("clear").addEventListener("click", () => {
    files.length = 0;
    undo.length = 0; redo.length = 0;
    clearMessages();
    update();
  });

  // For tests and scripts: load BOM text without a file picker.
  window.BomViewer = {
    load(list) {
      clearMessages();
      for (const f of list) {
        const problem = addText(f.name, f.path || f.name, f.text);
        if (problem) message("error", problem);
      }
      update();
    },
    // For tests: the edit steps the buttons run.
    _test: {
      // The steps the form's Apply button runs: read, merge the new values, check, write the changed fields, commit.
      edit(kind, viewId, uc, next) {
        const loc = locate(kind, viewId, uc);
        if (!loc) return { error: "not found" };
        const base = BomEdit.read(loc.obj, kind), values = Object.assign({}, base.values, next);
        const res = BomEdit.check(kind, values, linkTargets(loc)), ch = BomEdit.diff(base.values, values);
        if (Object.keys(res.errors).length) return { errors: res.errors };
        commit(loc, BomEdit.apply(loc.obj, kind, ch), "test");
        return { file: loc.file, changed: Object.keys(ch), warnings: res.warnings };
      },
      undo: () => step(undo, redo, false), redo: () => step(redo, undo, true), download: (name) => download(files.find((f) => f.name === name)),
      changed: () => files.filter(changed).map((f) => f.name), doc: (name) => files.find((f) => f.name === name).doc, history: () => [undo.length, redo.length] },
  };
})();
