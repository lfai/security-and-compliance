// The BOM viewer page: loads BOM files, builds the map data with analysis.js,
// and shows the visualise_bom.html template filled with that data in a frame.
// The map itself is the unchanged visualise_bom.py page.
"use strict";

(function () {
  if (window.__bomViewerMapMode) return; // this copy is the frame that shows the map (see shell.html)
  const $ = (id) => document.getElementById(id);
  const files = []; // {name, path, text, doc, role, useCase}, in the order added
  let schema = null, template = null, catalogues = null, page = null, building = 0;
  let view = "map"; // "map" or "threats"
  let elementKeys = new Map(); // "docIndex\0refId" -> the map's element key

  function embedded(id) { return JSON.parse($(id).textContent); }
  function getSchema() { return schema || (schema = BomAnalysis.prepareSchema(embedded("schema-data"))); }
  function getTemplate() { return template === null ? (template = embedded("template-data")) : template; }
  function getCatalogues() { return catalogues || (catalogues = embedded("catalogue-data")); }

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

  // The Map and Threats views share the stage. The Threats view covers the frame,
  // and the frame stays laid out under it, so the map can draw while it is not shown.
  function showView(next) {
    view = next;
    const has = files.length > 0;
    $("views").hidden = !has;
    $("empty").hidden = has;
    $("view").hidden = !has;
    $("view").classList.toggle("behind", view !== "map");
    $("threats").hidden = !has || view !== "threats";
    $("show-map").setAttribute("aria-pressed", String(view === "map"));
    $("show-threats").setAttribute("aria-pressed", String(view === "threats"));
    if (view !== "threats") threatsView.close();
  }

  function update() {
    renderFileList();
    const has = files.length > 0;
    if (!has) view = "map";
    showView(view);
    $("download").disabled = true;
    $("clear").disabled = !has;
    page = null;
    if (!has) {
      $("status").textContent = "";
      $("threat-count").textContent = "";
      elementKeys = new Map();
      threatsView.setTable(null);
      showPage(null);
      return;
    }
    $("status").textContent = "Building the map…";
    const run = ++building;
    // Let the page paint the status before the analysis runs.
    setTimeout(() => {
      if (run !== building) return;
      const list = ordered();
      try {
        const data = BomAnalysis.buildData(list.map((f) => ({ name: f.name, path: f.path, doc: f.doc })), getSchema());
        page = BomAnalysis.renderPage(getTemplate(), data);
        elementKeys = new Map();
        for (const e of data.elements) {
          const k = e.d + "\u0000" + e.id;
          if (e.id !== null && !elementKeys.has(k)) elementKeys.set(k, e.k);
        }
        $("status").textContent = summary(data);
        $("download").disabled = false;
        showPage(page);
      } catch (e) {
        // Do not leave the map of the earlier files on screen: it no longer matches the table.
        page = null;
        elementKeys = new Map();
        showPage(null);
        $("status").textContent = "";
        message("error", "The map could not be built: " + e.message);
      }
      try {
        const tms = [];
        list.forEach((f, i) => { if (BomThreats.isThreatModel(f.doc)) tms.push({ doc: f.doc, name: f.name, docIndex: i }); });
        const table = BomThreats.buildTable(tms, getCatalogues());
        const threats = new Set(table.rows.filter((r) => r.threat).map((r) => r.tm + "\u0000" + r.threat.refId)).size;
        $("threat-count").textContent = tms.length ? String(threats) : "";
        threatsView.setTable(table);
      } catch (e) {
        $("threat-count").textContent = "";
        threatsView.setTable(null);
        message("error", "The threats table could not be built: " + e.message);
      }
    }, 30);
  }

  /** Show an element of the TM-BOM in the map, from a Threat ID or Control ID in the table. */
  function openInMap(docIndex, refId) {
    let key = elementKeys.get(docIndex + "\u0000" + refId);
    if (key === undefined) {
      for (const [k, v] of elementKeys) if (k.endsWith("\u0000" + refId)) { key = v; break; }
    }
    if (key === undefined) {
      message("info", refId + " is not in the map.");
      return;
    }
    showView("map");
    goTo(key);
  }

  // The frame loads this same file as bom-viewer.html?map=N, and the copy there
  // writes the map page over itself (see shell.html). The map then has a real file
  // address, so its "#..." view links work in every browser. (In a srcdoc frame,
  // Firefox reloads the frame on those links; in a blob: frame, Chrome and Edge
  // ignore them.) When this page is opened from a file, the browser treats the
  // frame as another origin, so this page cannot reach into it. The frame's copy
  // of the map therefore gets a small bridge script, which sends dropped files and
  // theme changes here with postMessage, and opens the elements that the Threats
  // view asks for. Download HTML saves the page without it.
  const BRIDGE = "<script>\n(" + function () {
    "use strict";
    // Added by the BOM viewer to its copy of the map. Not part of the map itself.
    // A page opened from a file (or served sandboxed) has the origin "null", which
    // postMessage cannot name, so it uses "*" there.
    const opaque = location.protocol === "file:" || location.origin === "null"; // Chromium reports file pages as "file://"
    const send = (msg) => parent.postMessage(Object.assign({ bomViewer: true }, msg), opaque ? "*" : location.origin);
    addEventListener("message", (ev) => {
      const msg = ev.data;
      if (!opaque && ev.origin !== location.origin) return;
      if (ev.source !== parent || !msg || msg.bomViewer !== true || msg.type !== "go" || typeof msg.key !== "string") return;
      location.hash = "e=" + encodeURIComponent(msg.key);
    });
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
    send({ type: "loaded", run: location.search });
  } + ")();\n<" + "/script>\n";

  // The frame shows this same file, so it has this page's origin. A page opened from a
  // file (or served sandboxed) has the origin "null", which postMessage cannot name, so
  // messages go to "*" there.
  const opaque = location.protocol === "file:" || location.origin === "null"; // Chromium reports file pages as "file://"
  const frameOrigin = opaque ? "*" : location.origin;

  let framed = null, frameRun = 0, frameUrl = null, frameLoaded = false, pendingKey = null;
  function goTo(key) {
    if (frameLoaded) $("view").contentWindow.postMessage({ bomViewer: true, type: "go", key }, frameOrigin);
    else pendingKey = key;
  }

  /**
   * Load the frame without a new history entry. The map's own view links still add
   * entries, so Back can reach an earlier ?map=N; onMessage() then loads the current one.
   */
  function loadFrame(href) {
    const win = $("view").contentWindow;
    if (win) win.location.replace(href);
    else $("view").src = href;
  }

  function showPage(text) {
    frameRun++;
    frameLoaded = false;
    pendingKey = null;
    if (text === null) {
      framed = null;
      loadFrame("about:blank");
      return;
    }
    const at = text.lastIndexOf("</body>");
    framed = at < 0 ? text + BRIDGE : text.slice(0, at) + BRIDGE + text.slice(at);
    const url = new URL(location.href);
    url.hash = "";
    url.search = "?map=" + frameRun;
    frameUrl = url.href;
    loadFrame(frameUrl);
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

  // Messages from the bridge in the frame. Only the frame's own window, on this origin, is trusted.
  function onMessage(ev) {
    const msg = ev.data;
    if (!opaque && ev.origin !== location.origin) return;
    if (ev.source !== $("view").contentWindow || !msg || msg.bomViewer !== true) return;
    // The page holds the BOM data. Send it only to the frame load that showPage() started,
    // and, on a web server, only to this origin.
    if (msg.type === "ready") {
      frameLoaded = false; // the frame is starting a document; "loaded" follows when the map is written
      if (framed === null) return;
      if (msg.run === "?map=" + frameRun) ev.source.postMessage({ bomViewer: true, type: "page", page: framed }, frameOrigin);
      // An earlier load: Back in the browser took the frame to an old ?map=N. Show the current map.
      else loadFrame(frameUrl);
    }
    else if (msg.type === "dragover") showDragging();
    else if (msg.type === "drop" && Array.isArray(msg.files)) {
      document.body.classList.remove("dragging");
      addFiles(msg.files.filter((f) => f instanceof Blob));
    } else if (msg.type === "theme") setTheme(msg.mode);
    else if (msg.type === "loaded" && msg.run === "?map=" + frameRun) {
      frameLoaded = true;
      if (pendingKey !== null) {
        const key = pendingKey;
        pendingKey = null;
        goTo(key);
      }
    }
  }

  // ---------------------------------------------------------------- start

  const threatsView = BomThreatsView.create($("threats"), { onOpen: openInMap });
  $("show-map").addEventListener("click", () => showView("map"));
  $("show-threats").addEventListener("click", () => showView("threats"));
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
    showView,
    threatRows: () => threatsView.visibleRows(),
  };
})();
