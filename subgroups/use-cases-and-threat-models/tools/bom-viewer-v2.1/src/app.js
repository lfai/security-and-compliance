// The BOM viewer v2 page: loads BOM files, builds the data with model.js, and shows the views.
// The loading code follows v1's src/app.js (addText, addFiles, ordered, drag and drop).
"use strict";

(function () {
  const $ = (id) => document.getElementById(id);
  const files = []; // {name, path, text, doc, role, useCase}, in the order added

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
    const entry = { name, path, text, doc, role: BomAnalysis.docRole(doc), useCase: BomAnalysis.useCaseOf(doc) };
    if (same >= 0) {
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
    files.splice(i, 1);
    clearMessages();
    update();
  }

  /** System BOMs first, then threat-model BOMs, each in the order added. */
  function ordered() {
    return files.filter((f) => f.role === "system").concat(files.filter((f) => f.role !== "system"));
  }

  // ---------------------------------------------------------------- showing
  function renderFileList() {
    const box = $("files");
    box.replaceChildren();
    for (const f of ordered()) {
      const i = files.indexOf(f);
      const role = f.role === "system" ? "system BOM" : "TM-BOM" + (typeof f.useCase === "string" ? " · " + f.useCase.replace(/^usecase:/, "") : "");
      box.append(el("span", { class: "file", title: f.path },
        el("span", { class: "dot", style: "background: var(" + (f.role === "system" ? "--c-system" : "--c-threat") + ")" }),
        el("span", { class: "nm", text: f.name }),
        el("span", { class: "role", text: role }),
        el("button", { type: "button", "aria-label": "Remove " + f.name, title: "Remove", text: "×", onclick: () => removeFile(i) })));
    }
  }

  let notesShown = [];
  function update() {
    renderFileList();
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
      BomViews.setData(built.data);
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
  };
})();
