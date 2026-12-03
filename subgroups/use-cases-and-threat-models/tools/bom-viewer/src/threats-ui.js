// The Threats view: one table of the threats and controls in the loaded TM-BOMs,
// with a search box and filters. The rows come from threats.js (BomThreats).
//
// Filters: each filter lists the values in its column, with the number of rows
// that have each value. The list counts only the rows that pass the search and
// every other filter, so it changes as other filters change. Values in one
// filter combine with OR; different filters combine with AND. A change to a
// filter waits for a short pause before the table updates, so you can select
// several values first. Closing the filter list applies the change at once.
"use strict";

const BomThreatsView = (function () {
  const FILTER_DELAY = 600; // ms after the last change in a filter list
  const SEARCH_DELAY = 250; // ms after the last key in the search box
  const BATCH = 100; // rows drawn at a time
  const NO_VALUE = "(no value)";
  const PINNED = "threatId"; // this column stays in view when the table scrolls sideways
  const COLUMNS_KEY = "columns"; // openFacet.key while the Columns list is open; no facet has this key
  const LONG_LIST = 8; // a filter list with more values than this gets its own search box
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

  function el(tag, attrs, ...kids) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "text") node.textContent = v;
      else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids) if (kid !== null && kid !== undefined && kid !== false) node.append(kid);
    return node;
  }

  /**
   * DOM nodes for one Markdown cell. Text is set as text, never as HTML.
   * BomThreats.displayNodes() keeps only the links to `hosts`, the catalogue sites.
   */
  function renderCell(md, hosts) {
    const frag = document.createDocumentFragment();
    const add = (parent, nodes) => {
      for (const n of nodes) {
        if (n.t === "text") parent.append(n.v);
        else if (n.t === "br") parent.append(el("br"));
        else if (n.t === "code") parent.append(el("code", { text: n.v }));
        else if (n.t === "b") add(parent.appendChild(el("strong")), n.kids);
        else if (n.t === "a") add(parent.appendChild(el("a", { href: n.href, target: "_blank", rel: "noopener noreferrer" })), n.kids);
      }
    };
    add(frag, BomThreats.displayNodes(md, hosts));
    return frag;
  }

  function debounce(fn, ms) {
    let timer = null;
    const call = () => { timer = null; fn(); };
    const d = () => { clearTimeout(timer); timer = setTimeout(call, ms); };
    d.flush = () => { if (timer !== null) { clearTimeout(timer); call(); } };
    d.cancel = () => { clearTimeout(timer); timer = null; };
    return d;
  }

  /**
   * Create the view in `root`.
   * onOpen(docIndex, refId): show that element in the map.
   */
  function create(root, { onOpen }) {
    let table = null; // from BomThreats.buildTable
    const applied = new Map(); // facet key -> Set of values the table uses
    const pending = new Map(); // facet key -> Set of values ticked in the open list, not yet applied
    let terms = []; // search terms the table uses
    let sort = null; // {key, dir: 1 | -1}
    const hidden = new Set(); // column keys the user has hidden
    let openFacet = null; // {key, button, panel}
    let moreObserver = null; // draws the next batch of rows when the end of the table comes into view
    let drawnRows = 0; // rows drawn in the table on screen

    // ------------------------------------------------------------- layout

    const search = el("input", { type: "search", class: "tv-search", placeholder: "Search threats and controls", "aria-label": "Search threats and controls" });
    const count = el("span", { class: "tv-count", role: "status" });
    const clearAll = el("button", { type: "button", class: "btn", text: "Clear filters", disabled: true });
    const columnsBtn = el("button", { type: "button", class: "btn", "aria-haspopup": "dialog", "aria-expanded": "false", text: "Columns" });
    const facetBar = el("div", { class: "tv-facets", role: "group", "aria-label": "Filters" });
    const chips = el("div", { class: "tv-chips", "aria-label": "Active filters" });
    const tableWrap = el("div", { class: "tv-tablewrap" });
    const about = el("details", { class: "tv-about" });
    const empty = el("div", { class: "tv-empty" });
    root.replaceChildren(
      el("div", { class: "tv-tools" },
        el("div", { class: "tv-row" }, search, count, el("span", { class: "spacer" }), columnsBtn, clearAll),
        facetBar, chips),
      empty, tableWrap, about);

    // ------------------------------------------------------------- filtering

    function rowValues(row, key) {
      const v = row.facets[key];
      return v && v.length ? v : [NO_VALUE];
    }

    function matchesFacet(row, key, sel) {
      if (!sel || !sel.size) return true;
      return rowValues(row, key).some((v) => sel.has(v));
    }

    function matchesSearch(row) { return terms.every((t) => row.text.includes(t)); }

    /** Rows that pass the search and every applied filter, except the filter `skip`. */
    function passing(skip) {
      return table.rows.filter((r) => matchesSearch(r) && [...applied].every(([k, sel]) => k === skip || matchesFacet(r, k, sel)));
    }

    /** Value -> row count, over the rows that pass everything but this facet. */
    function options(key) {
      const counts = new Map();
      for (const r of passing(key)) for (const v of new Set(rowValues(r, key))) counts.set(v, (counts.get(v) || 0) + 1);
      for (const v of applied.get(key) || []) if (!counts.has(v)) counts.set(v, 0);
      for (const v of pending.get(key) || []) if (!counts.has(v)) counts.set(v, 0);
      return [...counts].sort((a, b) => (a[0] === NO_VALUE) - (b[0] === NO_VALUE) || collator.compare(a[0], b[0]));
    }

    /** Facets worth showing: two or more values across all rows. */
    function usefulFacets() {
      return table.facets.filter((f) => {
        const seen = new Set();
        for (const r of table.rows) for (const v of rowValues(r, f.key)) { seen.add(v); if (seen.size > 1) return true; }
        return false;
      });
    }

    function selection(key) { return pending.has(key) ? pending.get(key) : applied.get(key) || new Set(); }

    // ------------------------------------------------------------- facet lists

    /** Close the open list. Returns its key, so focusButton() can find its button after a refresh. */
    function closeFacet(apply) {
      if (!openFacet) return null;
      const { key, button, panel } = openFacet;
      openFacet = null;
      panel.remove();
      button.setAttribute("aria-expanded", "false");
      document.removeEventListener("pointerdown", onOutside, true);
      if (apply) applyPending.flush();
      return key;
    }

    function focusButton(key) {
      const b = key === COLUMNS_KEY ? columnsBtn : facetBar.querySelector('[data-key="' + key + '"]');
      if (b) b.focus();
    }

    function onOutside(ev) {
      if (openFacet && !openFacet.panel.contains(ev.target) && !openFacet.button.contains(ev.target)) closeFacet(true);
    }

    function place(panel, button) {
      const box = root.getBoundingClientRect(), b = button.getBoundingClientRect();
      panel.style.top = (b.bottom - box.top + root.scrollTop + 4) + "px";
      const left = Math.min(b.left - box.left, Math.max(0, root.clientWidth - panel.offsetWidth - 8));
      panel.style.left = Math.max(0, left) + "px";
    }

    function openPanel(button, panel, key) {
      closeFacet(true);
      openFacet = { key, button, panel };
      button.setAttribute("aria-expanded", "true");
      root.append(panel);
      place(panel, button);
      document.addEventListener("pointerdown", onOutside, true);
      panel.addEventListener("keydown", (ev) => {
        if (ev.key === "Escape") { ev.preventDefault(); focusButton(closeFacet(true)); }
      });
      const first = panel.querySelector("input");
      if (first) first.focus();
    }

    const applyPending = debounce(() => {
      for (const [k, sel] of pending) {
        if (sel.size) applied.set(k, new Set(sel));
        else applied.delete(k);
      }
      pending.clear();
      refresh();
    }, FILTER_DELAY);

    function toggle(key, value, on) {
      if (!pending.has(key)) pending.set(key, new Set(applied.get(key) || []));
      const sel = pending.get(key);
      if (on) sel.add(value); else sel.delete(value);
      renderFacetButtons();
      applyPending();
    }

    function facetPanel(facet, button) {
      const panel = el("div", { class: "tv-panel", role: "dialog", "aria-label": facet.label + " filter" });
      const opts = options(facet.key);
      const list = el("div", { class: "tv-options" });
      const filterBox = opts.length > LONG_LIST
        ? el("input", { type: "search", placeholder: "Find a value", "aria-label": "Find a " + facet.label + " value" })
        : null;
      const sel = selection(facet.key);
      for (const [value, n] of opts) {
        const box = el("input", { type: "checkbox", checked: sel.has(value) });
        box.addEventListener("change", () => toggle(facet.key, value, box.checked));
        list.append(el("label", { class: "tv-option" + (n === 0 ? " zero" : ""), "data-v": value.toLowerCase() },
          box, el("span", { class: "v", text: value }), el("span", { class: "n", text: String(n) })));
      }
      if (filterBox) {
        filterBox.addEventListener("input", () => {
          const q = filterBox.value.trim().toLowerCase();
          for (const o of list.children) o.hidden = q !== "" && !o.getAttribute("data-v").includes(q);
        });
      }
      const clear = el("button", { type: "button", class: "btn", text: "Clear", onclick: () => {
        pending.set(facet.key, new Set());
        for (const b of list.querySelectorAll("input")) b.checked = false;
        renderFacetButtons();
        applyPending();
      } });
      const done = el("button", { type: "button", class: "btn primary", text: "Done", onclick: () => focusButton(closeFacet(true)) });
      // append() writes null as the text "null", so leave out the find box when there is none.
      panel.append(...[el("div", { class: "tv-panel-head", text: facet.label }), filterBox, list].filter(Boolean),
        el("div", { class: "tv-panel-foot" }, el("span", { class: "tv-hint", text: "The table updates when you pause." }), clear, done));
      return panel;
    }

    function renderFacetButtons() {
      const groups = new Map();
      for (const f of usefulFacets()) {
        if (!groups.has(f.group)) groups.set(f.group, []);
        groups.get(f.group).push(f);
      }
      const openKey = openFacet && openFacet.key;
      facetBar.replaceChildren();
      for (const [group, facets] of groups) {
        const items = el("div", { class: "tv-group-items" });
        const g = el("div", { class: "tv-group", role: "group", "aria-label": group + " filters" }, el("span", { class: "tv-group-label", text: group }), items);
        for (const f of facets) {
          const n = selection(f.key).size;
          const b = el("button", { type: "button", class: "tv-facet" + (n ? " on" : ""), "data-key": f.key, "aria-haspopup": "dialog", "aria-expanded": f.key === openKey ? "true" : "false" },
            f.label, n ? el("span", { class: "tv-n", text: String(n) }) : null, el("span", { class: "caret", "aria-hidden": "true", text: "▾" }));
          b.addEventListener("click", () => {
            if (openFacet && openFacet.key === f.key) { closeFacet(true); return; }
            openPanel(b, facetPanel(f, b), f.key);
          });
          if (f.key === openKey) openFacet.button = b;
          items.append(b);
        }
        facetBar.append(g);
      }
    }

    function renderChips() {
      chips.replaceChildren();
      for (const f of table.facets) {
        for (const v of applied.get(f.key) || []) {
          chips.append(el("span", { class: "tv-chip" }, el("span", { class: "k", text: f.label + ":" }), " " + v,
            el("button", { type: "button", "aria-label": "Remove filter " + f.label + ": " + v, text: "×", onclick: () => {
              closeFacet(true);
              applyPending.flush();
              const sel = applied.get(f.key);
              if (sel) {
                sel.delete(v);
                if (!sel.size) applied.delete(f.key);
              }
              refresh();
            } })));
        }
      }
      clearAll.disabled = applied.size === 0 && terms.length === 0;
    }

    // ------------------------------------------------------------- columns

    function columns() {
      return table.columns.filter((c) => !(c.key === "tm" && table.tmCount < 2) && !hidden.has(c.key));
    }

    function columnsPanel() {
      const panel = el("div", { class: "tv-panel", role: "dialog", "aria-label": "Columns" });
      const list = el("div", { class: "tv-options" });
      for (const c of table.columns) {
        if (c.key === "tm" && table.tmCount < 2) continue;
        const box = el("input", { type: "checkbox", checked: !hidden.has(c.key) });
        box.addEventListener("change", () => {
          if (box.checked) hidden.delete(c.key); else hidden.add(c.key);
          renderTable(passing(null), true);
        });
        list.append(el("label", { class: "tv-option" }, box, el("span", { class: "v", text: (c.side === "control" ? "Control: " : "") + c.label })));
      }
      panel.append(el("div", { class: "tv-panel-head", text: "Columns" }), list,
        el("div", { class: "tv-panel-foot" }, el("span", { class: "spacer" }),
          el("button", { type: "button", class: "btn primary", text: "Done", onclick: () => focusButton(closeFacet(false)) })));
      return panel;
    }

    // ------------------------------------------------------------- table

    function sortKey(row, col) { return row.plain[table.columns.indexOf(col)]; }

    function sorted(rows) {
      if (!sort) return rows.slice().sort((a, b) => a.order - b.order);
      const col = table.columns.find((c) => c.key === sort.key);
      const keyed = rows.map((r) => [sortKey(r, col), r]);
      keyed.sort((a, b) => {
        const ea = a[0] === "" || a[0] === "-", eb = b[0] === "" || b[0] === "-";
        if (ea !== eb) return ea ? 1 : -1; // empty cells last, in both directions
        return sort.dir * collator.compare(a[0], b[0]) || a[1].order - b[1].order;
      });
      return keyed.map((k) => k[1]);
    }

    function threatKey(row) { return row.threat ? row.tm + "\u0000" + row.threat.refId : null; }

    function idCell(row, col, md) {
      const side = col.side === "threat" ? row.threat : row.control;
      if (!side || side.missing) return renderCell(md, table.linkHosts);
      const b = el("button", { type: "button", class: "linkbtn", title: "Show " + side.refId + " in the map" }, BomThreats.cellText(md));
      b.addEventListener("click", () => onOpen(row.docIndex, side.refId));
      return b;
    }

    function renderTable(rows, keepPlace) {
      const cols = columns();
      const list = sorted(rows);
      const head = el("tr");
      for (const c of cols) {
        const dir = sort && sort.key === c.key ? sort.dir : 0;
        const th = el("th", { scope: "col", class: "side-" + c.side + (c.key === PINNED ? " pin" : ""), "aria-sort": dir === 1 ? "ascending" : dir === -1 ? "descending" : null });
        const b = el("button", { type: "button", class: "tv-sort", title: "Sort by " + c.label },
          c.label, el("span", { class: "arrow", "aria-hidden": "true", text: dir === 1 ? " ▲" : dir === -1 ? " ▼" : "" }));
        b.addEventListener("click", () => {
          sort = !sort || sort.key !== c.key ? { key: c.key, dir: 1 } : sort.dir === 1 ? { key: c.key, dir: -1 } : null;
          renderTable(passing(null));
        });
        th.append(b);
        head.append(th);
      }
      // A threat with several controls spans several rows: show its cells once.
      // groups: [first row index, number of rows] for each run of rows of one threat.
      const groups = [];
      for (let i = 0; i < list.length;) {
        const key = threatKey(list[i]);
        let span = 1;
        if (key !== null) while (i + span < list.length && threatKey(list[i + span]) === key) span++;
        groups.push([i, span]);
        i += span;
      }
      const index = new Map(table.columns.map((c, n) => [c, n]));
      const body = el("tbody");
      function addGroup([start, span]) {
        for (let j = 0; j < span; j++) {
          const r = list[start + j];
          const tr = el("tr", { class: (j === 0 ? "first" : "cont") + (r.threat ? "" : " no-threat") });
          for (const c of cols) {
            const threatSide = c.side !== "control";
            if (threatSide && j > 0) continue;
            const md = r.cells[index.get(c)];
            const td = el("td", { class: "side-" + c.side + (c.wide ? " wide" : "") + (c.id ? " id" : "") + (c.key === PINNED ? " pin" : ""), rowspan: threatSide && span > 1 ? String(span) : null });
            if (c.id && md) td.append(idCell(r, c, md));
            else td.append(renderCell(md, table.linkHosts));
            tr.append(td);
          }
          body.append(tr);
        }
      }
      // Draw the rows in batches: the first batch now, the next when you scroll near the
      // end. A large table then redraws as fast as a small one after each change.
      const more = el("tr", { class: "tv-more" }, el("td", { colspan: String(cols.length) }));
      let done = 0, shown = 0;
      function addBatch(atLeast) {
        let n = 0;
        while (done < groups.length && (n < BATCH || shown < atLeast)) {
          addGroup(groups[done]);
          n += groups[done][1];
          shown += groups[done][1];
          done++;
        }
        drawnRows = shown;
        if (done < groups.length) {
          more.firstChild.textContent = "Showing " + shown + " of " + list.length + " rows. Scroll down for more.";
          body.append(more);
        } else {
          more.remove();
        }
      }
      // Showing or hiding a column keeps the rows in place: draw as many rows as before.
      const atLeast = keepPlace ? drawnRows : 0;
      const scrollTop = keepPlace ? tableWrap.scrollTop : 0;
      stopMore();
      const observer = new IntersectionObserver((entries, obs) => {
        if (obs !== moreObserver || !entries.some((e) => e.isIntersecting) || done >= groups.length) return;
        addBatch(0);
        // Observe again: the browser then checks at once whether the row is still in view.
        obs.unobserve(more);
        if (done < groups.length) obs.observe(more);
      }, { root: tableWrap, rootMargin: "800px 0px" });
      moreObserver = observer;
      addBatch(atLeast);
      tableWrap.replaceChildren(el("table", { class: "tv-table" }, el("thead", {}, head), body));
      tableWrap.scrollTop = scrollTop;
      if (done < groups.length) observer.observe(more);
    }

    /** Stop drawing batches for the table on screen, before it is replaced. */
    function stopMore() {
      if (moreObserver) moreObserver.disconnect();
      moreObserver = null;
    }

    // ------------------------------------------------------------- about

    function renderAbout() {
      const cats = table.catalogues;
      const list = el("ul");
      for (const key of Object.keys(cats.meta).sort()) {
        const m = cats.meta[key];
        list.append(el("li", {}, el("strong", { text: m.name + (m.edition ? ", edition " + m.edition : "") }), ". ",
          m.source ? el("a", { href: m.source, target: "_blank", rel: "noopener noreferrer", text: m.source }) : null,
          m.licence ? el("div", { class: "lic", text: m.licence }) : null));
      }
      about.replaceChildren(
        el("summary", { text: "About this table" }),
        el("p", { text: "Each row is one threat and one control that mitigates it. A threat with several controls has one row per control; its threat cells span those rows. A threat with no control, and a control that mitigates no threat, each have one row with the other side empty." }),
        el("p", { text: "The Coverage filter selects these kinds of row. \"" + BomThreats.COVERAGE.missing + "\" is a threat that names a control which the TM-BOM does not declare." }),
        el("p", { text: "\"AI specific?\" is Yes when the threat cites a MITRE ATLAS technique or an OWASP Top 10 for LLM or Agentic Applications item. A MAESTRO category alone does not make a threat AI specific, because MAESTRO applies to every threat on an AI or agentic element. A threat can have several STRIDE categories." }),
        el("p", { text: "The viewer shows the TM-BOMs as they are. It does not check the CAPEC, CWE, ATT&CK, ATLAS or NIST IDs. To check a TM-BOM before you share it, use the validator in the CycloneDX skill." }),
        el("p", { text: "The catalogue titles and links come from these catalogues:" }),
        list);
    }

    // ------------------------------------------------------------- refresh

    function refresh() {
      if (!table) return;
      const rows = passing(null);
      const threats = new Set(rows.map(threatKey).filter((k) => k !== null)).size;
      const controls = new Set(rows.filter((r) => r.control).map((r) => r.tm + "\u0000" + r.control.refId)).size;
      count.textContent = rows.length + " of " + table.rows.length + " rows · " + threats + " threats · " + controls + " controls";
      renderFacetButtons();
      renderChips();
      if (rows.length) renderTable(rows);
      else {
        stopMore();
        tableWrap.replaceChildren(el("p", { class: "tv-none", text: "No rows match the search and filters." }));
      }
      if (openFacet) place(openFacet.panel, openFacet.button);
    }

    const onSearch = debounce(() => {
      terms = search.value.toLowerCase().split(/\s+/).filter(Boolean);
      refresh();
    }, SEARCH_DELAY);
    search.addEventListener("input", onSearch);
    search.addEventListener("keydown", (ev) => { if (ev.key === "Enter") onSearch.flush(); });

    clearAll.addEventListener("click", () => {
      closeFacet(false);
      applyPending.cancel();
      onSearch.cancel();
      pending.clear();
      applied.clear();
      search.value = "";
      terms = [];
      refresh();
    });

    columnsBtn.addEventListener("click", () => {
      if (openFacet && openFacet.key === COLUMNS_KEY) { closeFacet(false); return; }
      if (table) openPanel(columnsBtn, columnsPanel(), COLUMNS_KEY);
    });

    window.addEventListener("resize", () => { if (openFacet) place(openFacet.panel, openFacet.button); });

    return {
      /** Show a new table. Filters and the search stay, so a rebuild keeps the user's view. */
      setTable(next) {
        closeFacet(true);
        table = next;
        const none = !table || table.rows.length === 0;
        empty.hidden = !none;
        root.querySelector(".tv-tools").hidden = none;
        about.hidden = none;
        if (none) {
          stopMore();
          tableWrap.replaceChildren();
          empty.replaceChildren(el("p", { text: !table || table.tmCount === 0
            ? "None of the loaded BOMs is a threat model. Add a TM-BOM to see its threats and controls."
            : "The loaded TM-BOMs have no threats and no controls yet." }));
          return;
        }
        renderAbout();
        refresh();
      },
      /** Close an open filter list, and apply its changes. */
      close() { closeFacet(true); },
      /** For tests: the rows the table shows now. */
      visibleRows: () => (table ? passing(null) : []),
    };
  }

  return { create, renderCell, FILTER_DELAY, SEARCH_DELAY };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomThreatsView;
