// The BOM viewer page: loads BOM files, builds the map data with analysis.js,
// and shows the visualise_bom.html template filled with that data in a frame.
// The map itself is the unchanged visualise_bom.py page.
"use strict";

(function () {
  if (window.__bomViewerMapMode) return; // this copy is the frame that shows the map (see shell.html)
  const $ = (id) => document.getElementById(id);
  const files = []; // {name, path, text, doc, role, useCase}, in the order added
  let schema = null, template = null, page = null, building = 0;

  function embedded(id) { return JSON.parse($(id).textContent); }
  function getSchema() { return schema || (schema = BomAnalysis.prepareSchema(embedded("schema-data"))); }
  function getTemplate() { return template === null ? (template = embedded("template-data")) : template; }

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
      return name + " is not a CycloneDX 2.0 BOM. The map takes BOMs with specFormat 'CycloneDX' and specVersion '2.0'.";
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
      const role = f.role === "system" ? "system" : "threat model" + (typeof f.useCase === "string" ? " · " + f.useCase.replace(/^usecase:/, "") : "");
      box.append(el("span", { class: "file", title: f.path },
        el("span", { class: "dot", style: "background: var(" + (f.role === "system" ? "--c-system" : "--c-threat") + ")" }),
        el("span", { class: "nm", text: f.name }),
        el("span", { class: "role", text: role }),
        el("button", { type: "button", "aria-label": "Remove " + f.name, title: "Remove", text: "×", onclick: () => removeFile(i) })));
    }
  }

  function summary(data) {
    const n = { error: 0, warn: 0, info: 0 };
    for (const p of data.problems) n[p.sev] = (n[p.sev] || 0) + 1;
    const plural = (k, one) => k + " " + one + (k === 1 ? "" : "s");
    return plural(data.docs.length, "BOM") + " · " + plural(data.elements.filter((e) => e.id).length, "element") +
      " · " + plural(n.error, "error") + ", " + plural(n.warn, "warning") + ", " + plural(n.info, "note");
  }

  function update() {
    renderFileList();
    const has = files.length > 0;
    $("empty").hidden = has;
    $("view").hidden = !has;
    $("download").disabled = true;
    $("clear").disabled = !has;
    page = null;
    if (!has) {
      $("status").textContent = "";
      showPage(null);
      return;
    }
    $("status").textContent = "Building the map…";
    const run = ++building;
    // Let the page paint the status before the analysis runs.
    setTimeout(() => {
      if (run !== building) return;
      try {
        const list = ordered();
        const data = BomAnalysis.buildData(list.map((f) => ({ name: f.name, path: f.path, doc: f.doc })), getSchema());
        page = BomAnalysis.renderPage(getTemplate(), data);
        $("status").textContent = summary(data);
        $("download").disabled = false;
        showPage(page);
      } catch (e) {
        $("status").textContent = "";
        message("error", "The map could not be built: " + e.message);
      }
    }, 30);
  }

  // The frame loads this same file as bom-viewer.html?map=N, and the copy there
  // writes the map page over itself (see shell.html). The map then has a real file
  // address, so its "#..." view links work in every browser. (In a srcdoc frame,
  // Firefox reloads the frame on those links; in a blob: frame, Chrome and Edge
  // ignore them.) When this page is opened from a file, the browser treats the
  // frame as another origin, so this page cannot reach into it. The frame's copy
  // of the map therefore gets a small bridge script, which sends dropped files and
  // theme changes here with postMessage. Download HTML saves the page without it.
  const BRIDGE = "<script>\n(" + function () {
    "use strict";
    // Added by the BOM viewer to its copy of the map. Not part of the map itself.
    const send = (msg) => parent.postMessage(Object.assign({ bomViewer: true }, msg), "*");
    const hasFiles = (ev) => !!ev.dataTransfer && Array.from(ev.dataTransfer.types || []).includes("Files");
    addEventListener("dragover", (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "copy";
      send({ type: "dragover" });
    });
    addEventListener("drop", (ev) => {
      if (!hasFiles(ev)) return;
      ev.preventDefault();
      send({ type: "drop", files: Array.from(ev.dataTransfer.files) });
    });
    const theme = () => send({ type: "theme", mode: document.documentElement.getAttribute("data-theme") || "auto" });
    const button = document.getElementById("theme");
    if (button) button.addEventListener("click", theme);
    theme();
  } + ")();\n<" + "/script>\n";

  let framed = null, frameRun = 0;
  function showPage(text) {
    frameRun++;
    if (text === null) {
      framed = null;
      $("view").src = "about:blank";
      return;
    }
    const at = text.lastIndexOf("</body>");
    framed = at < 0 ? text + BRIDGE : text.slice(0, at) + BRIDGE + text.slice(at);
    const url = new URL(location.href);
    url.hash = "";
    url.search = "?map=" + frameRun;
    $("view").src = url.href;
  }

  function download() {
    if (!page) return;
    const url = URL.createObjectURL(new Blob([page], { type: "text/html;charset=utf-8" }));
    const a = el("a", { href: url, download: "bom-map.html" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  // ---------------------------------------------------------------- theme
  // The map has its own theme button. Copy its choice, so the bar matches the map.

  function setTheme(mode) {
    if (mode === "light" || mode === "dark") document.documentElement.setAttribute("data-theme", mode);
    else document.documentElement.removeAttribute("data-theme");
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

  // Messages from the bridge in the frame. Only the frame's own window is trusted.
  function onMessage(ev) {
    const msg = ev.data;
    if (ev.source !== $("view").contentWindow || !msg || msg.bomViewer !== true) return;
    if (msg.type === "ready" && framed !== null) ev.source.postMessage({ bomViewer: true, type: "page", page: framed }, "*");
    else if (msg.type === "dragover") showDragging();
    else if (msg.type === "drop" && Array.isArray(msg.files)) {
      document.body.classList.remove("dragging");
      addFiles(msg.files.filter((f) => f instanceof Blob));
    } else if (msg.type === "theme") setTheme(msg.mode);
  }

  // ---------------------------------------------------------------- start

  window.addEventListener("dragover", onDragOver);
  window.addEventListener("drop", onDrop);
  window.addEventListener("message", onMessage);
  $("pick").addEventListener("change", (ev) => {
    addFiles(Array.from(ev.target.files));
    ev.target.value = "";
  });
  $("download").addEventListener("click", download);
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
    page: () => page,
  };
})();
