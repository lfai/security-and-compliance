// BOM analysis for the BOM viewer: a JavaScript port of the analysis in
// .bob/skills/cyclonedx/scripts/visualise_bom.py (and the helpers it takes
// from validate_bom.py).
//
// buildData() returns the same data object as visualise_bom.py, and
// renderPage() puts it into the visualise_bom.html template the same way.
// tests/test_bom_viewer.py checks that the two produce identical pages, so a
// change to the Python analysis must be made here too.
//
// The port follows Python's rules where JavaScript differs: string order by
// code point, Python's whitespace set, json.dumps formatting, and `$` in a
// regular expression also matching before a final newline.
//
// Runs in a browser (global BomAnalysis) and in Node (module.exports).
"use strict";

const BomAnalysis = (function () {
  const GENERATOR = "cyclonedx skill: visualise_bom.py";
  const ROOT_KEY = "root:bom";
  const TEXT_LIMIT = 320;
  const JSON_LIMIT = 6000;
  const MODULE_ORDER = ["party", "usecase", "component", "definition", "inventories", "blueprint", "data",
    "common", "threat", "weakness", "standard", "requirement", "control", "risk", "annotation"];
  const OBJ = /^#\/\$defs\/([^/]+)\/\$defs\/([^/]+)\n?$/;
  const BOMLINK = /^urn:cdx:(?<serial>[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(?<version>[1-9][0-9]*)(?:#(?<ref>[^\n]+))?\n?$/;
  const SERIAL = /^urn:uuid:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\n?$/;
  // Schema definitions whose instances are references, and what they accept.
  const REF_KINDS = new Map([
    ["refLinkType", "local"],
    ["elementLink", "either"],
    ["bomLinkElementType", "bomlink"],
    ["bomLinkDocumentType", "bomlink"],
    ["bomLink", "bomlink"],
  ]);
  const SLICE_SECTIONS = ["blueprints", "definitions.components", "definitions.useCases"];
  const TRIMMED_LISTS = ["relatedAssets", "actors", "requirements", "businessObjectives"];
  const DROPPED_FROM_USE_CASES = ["requirements", "businessObjectives"];
  const STATUS_TEXT = {
    dangling: "'{v}' does not match any refId in this document",
    misplaced: "BOM-Link '{v}' is not allowed here; this field takes a refId in this document",
    malformed: "malformed BOM-Link '{v}'",
    "bad-fragment": "the fragment of '{v}' is not a refId in the linked BOM",
    "old-version": "'{v}' links to an older version of the linked BOM",
    "not-loaded": "'{v}' links to a BOM that is not loaded",
  };
  const STATUS_SEV = {
    dangling: "error", misplaced: "error", malformed: "error", "bad-fragment": "error",
    "old-version": "warn", "not-loaded": "info",
  };

  // ------------------------------------------------------- Python semantics

  const hasOwn = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
  const isDict = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
  const isStr = (x) => typeof x === "string";
  const isIndex = (x) => typeof x === "number";
  const asList = (x) => (Array.isArray(x) ? x : []);
  const dict = () => Object.create(null);

  /** dict.get(key, dflt) on a parsed JSON object; dflt for anything that is not a dict. */
  function get(obj, key, dflt) {
    return isDict(obj) && hasOwn(obj, key) ? obj[key] : (dflt === undefined ? null : dflt);
  }

  function truthy(x) {
    if (x === null || x === undefined || x === false) return false;
    if (typeof x === "number") return x !== 0;
    if (typeof x === "string" || Array.isArray(x)) return x.length > 0;
    if (typeof x === "object") return Object.keys(x).length > 0;
    return true;
  }
  const or = (a, b) => (truthy(a) ? a : b);

  /** Python's str() for the JSON values a BOM can hold. */
  function str(x) {
    if (x === null || x === undefined) return "None";
    if (x === true) return "True";
    if (x === false) return "False";
    if (typeof x === "number") return pyNumber(x, true);
    if (typeof x === "string") return x;
    return dumps(x);
  }

  // Characters Python's str.split() and str.strip() treat as whitespace.
  const WS = "\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000";
  const WS_RUN = new RegExp("[" + WS + "]+");
  const WS_END = new RegExp("[" + WS + "]+$");
  const WS_ENDS = new RegExp("^[" + WS + "]+|[" + WS + "]+$", "g");
  const strip = (s) => s.replace(WS_ENDS, "");

  function codePoints(s) { return Array.from(s); }

  function clip(text, limit) {
    limit = limit === undefined ? TEXT_LIMIT : limit;
    text = str(text).split(WS_RUN).filter((x) => x !== "").join(" ");
    if (text.length <= limit) return text;
    const cps = codePoints(text);
    return cps.length <= limit ? text : cps.slice(0, limit - 1).join("").replace(WS_END, "") + "…";
  }

  /** Compare strings by code point, as Python does (JavaScript compares UTF-16 code units). */
  function cmp(a, b) {
    if (a === b) return 0;
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      let x = a.charCodeAt(i), y = b.charCodeAt(i);
      if (x === y) continue;
      x = x >= 0xe000 ? x - 0x800 : (x >= 0xd800 ? x + 0x2000 : x);
      y = y >= 0xe000 ? y - 0x800 : (y >= 0xd800 ? y + 0x2000 : y);
      return x - y;
    }
    return a.length - b.length;
  }

  function lstrip(s, chars) {
    let i = 0;
    while (i < s.length && chars.includes(s[i])) i++;
    return s.slice(i);
  }

  function count(s, sub) { return s.split(sub).length - 1; }

  /** Python's == for JSON values: deep, and True == 1. */
  function pyEq(a, b) {
    const num = (x) => typeof x === "number" || typeof x === "boolean";
    if (num(a) && num(b)) return Number(a) === Number(b);
    if (Array.isArray(a) || Array.isArray(b)) {
      return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => pyEq(x, b[i]));
    }
    if (isDict(a) || isDict(b)) {
      if (!isDict(a) || !isDict(b)) return false;
      const ka = Object.keys(a), kb = Object.keys(b);
      return ka.length === kb.length && ka.every((k) => hasOwn(b, k) && pyEq(a[k], b[k]));
    }
    return a === b;
  }

  /** Python type of a parsed JSON value. JSON.parse cannot tell 1.0 from 1, so both are "int". */
  function pyType(x) {
    if (x === null) return "none";
    if (typeof x === "boolean") return "bool";
    if (typeof x === "number") return Number.isInteger(x) ? "int" : "float";
    if (typeof x === "string") return "str";
    return Array.isArray(x) ? "list" : "dict";
  }

  function pyNumber(x, asStr) {
    if (Number.isInteger(x)) return Math.abs(x) < 1e16 ? String(x) : BigInt(x).toString();
    if (!Number.isFinite(x)) { // JSON.parse never returns these
      if (Number.isNaN(x)) return asStr ? "nan" : "NaN";
      return (x < 0 ? "-" : "") + (asStr ? "inf" : "Infinity");
    }
    const abs = Math.abs(x);
    if (abs < 1e-4 || abs >= 1e16) {
      const [mant, exp] = x.toExponential().split("e");
      const sign = exp[0] === "-" ? "-" : "+";
      const digits = exp.replace(/^[+-]/, "");
      return mant + "e" + sign + (digits.length < 2 ? "0" + digits : digits);
    }
    return String(x);
  }

  const ESC = { "\\": "\\\\", "\"": "\\\"", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t" };
  function pyJsonString(s) {
    return "\"" + s.replace(/[\x00-\x1f\\"]/g, (c) => ESC[c] || "\\u" + c.charCodeAt(0).toString(16).padStart(4, "0")) + "\"";
  }

  /**
   * json.dumps(value, ensure_ascii=False, indent=indent, separators=seps, sort_keys=sortKeys).
   * Leave seps null for Python's defaults.
   */
  function dumps(value, indent, seps, sortKeys) {
    indent = indent === undefined ? null : indent;
    const [itemSep, keySep] = seps || (indent === null ? [", ", ": "] : [",", ": "]);
    function enc(x, level) {
      if (x === null || x === undefined) return "null";
      if (x === true) return "true";
      if (x === false) return "false";
      if (typeof x === "number") return pyNumber(x, false);
      if (typeof x === "string") return pyJsonString(x);
      let parts, open, close;
      if (Array.isArray(x)) {
        if (!x.length) return "[]";
        parts = x.map((v) => enc(v, level + 1));
        open = "["; close = "]";
      } else {
        const keys = Object.keys(x);
        if (!keys.length) return "{}";
        if (sortKeys) keys.sort(cmp);
        parts = keys.map((k) => pyJsonString(k) + keySep + enc(x[k], level + 1));
        open = "{"; close = "}";
      }
      if (indent === null) return open + parts.join(itemSep) + close;
      const inner = "\n" + " ".repeat(indent * (level + 1));
      return open + inner + parts.join(itemSep + inner) + "\n" + " ".repeat(indent * level) + close;
    }
    return enc(value, 0);
  }

  const pkey = (path) => JSON.stringify(path);

  // ---------------------------------------------------------- path helpers

  function shortModule(key) {
    if (key.startsWith("cyclonedx-") && key.endsWith("-2.0")) {
      return key.slice("cyclonedx-".length, Math.max(0, key.length - "-2.0".length));
    }
    return key;
  }

  /** Field label: ['useCases', 0, 'flows', 2] or ['useCases', '[]', ...] -> 'useCases[].flows[]'. */
  function label(parts) {
    let out = "";
    for (const p of parts) {
      if (isIndex(p) || p === "[]") out += "[]";
      else out += out ? "." + p : p;
    }
    return out;
  }

  function fmt(path) {
    let out = "";
    for (const p of path) out += isIndex(p) ? "[" + p + "]" : (out ? "." + p : p);
    return out || "(root)";
  }

  /** Inverse of fmt for the paths this tool writes. */
  function parsePath(text) {
    if (text === "(root)") return [];
    const out = [];
    for (const m of text.matchAll(/([^.[\]]+)|\[(\d+)\]/g)) out.push(m[2] ? parseInt(m[2], 10) : m[1]);
    return out;
  }

  function at(doc, path) {
    let node = doc;
    for (const p of path) node = node[p];
    return node;
  }

  function lastSegment(ref) { return ref.slice(ref.lastIndexOf("/") + 1); }

  // ---------------------------------------------------------------- schema

  /** Lookups on the bundled schema shared by the BOM and schema maps. */
  class Schema {
    constructor(root) {
      this.root = root;
      this._keys = new Map();
      this._refId = new Map();
      this._objects = null;
    }

    resolve(ref) {
      let node = this.root;
      for (const part of lstrip(ref, "#/").split("/")) {
        if (!isDict(node) || !hasOwn(node, part)) throw new Error("schema has no " + ref);
        node = node[part];
      }
      return node;
    }

    /** Properties of an object definition, including those it takes through allOf. */
    props(node, seen) {
      seen = seen || [];
      const out = new Map(Object.entries(get(node, "properties", {})));
      for (const branch of asList(get(node, "allOf", []))) {
        if (!isDict(branch)) continue;
        const ref = get(branch, "$ref");
        if (isStr(ref) && ref.startsWith("#/") && !seen.includes(ref)) {
          for (const [k, v] of this.props(this.resolve(ref), seen.concat([ref]))) out.set(k, v);
        }
        for (const [k, v] of this.props(branch, seen)) out.set(k, v);
      }
      return out;
    }

    /** 'module:object' for a $ref to an object definition, else null. */
    objectKey(ref) {
      if (this._keys.has(ref)) return this._keys.get(ref);
      const m = OBJ.exec(ref);
      let key = null;
      if (m && this.props(this.resolve(ref)).size) key = shortModule(m[1]) + ":" + m[2];
      this._keys.set(ref, key);
      return key;
    }

    declaresRefid(key) {
      if (key === ROOT_KEY) return false;
      if (this._refId.has(key)) return this._refId.get(key);
      const i = key.indexOf(":");
      const node = this.root.$defs["cyclonedx-" + key.slice(0, i) + "-2.0"].$defs[key.slice(i + 1)];
      const out = this.props(node).has("refId");
      this._refId.set(key, out);
      return out;
    }

    objects() {
      if (!this._objects) this._objects = schemaObjects(this);
      return this._objects;
    }
  }

  // ---------------------------------------------------------- BOM analysis

  /**
   * Walk a BOM alongside the schema. Returns [refs, types]:
   *   refs   [path, value, kind, [objectKey, fieldParts]] for each reference;
   *   types  pkey(path) -> schema object keys the value at that path was matched to.
   */
  function walkBom(doc, schema) {
    const refs = [], seen = new Set(), types = new Map();

    function visit(inst, node, path, ctx, depth) {
      if (depth > 60 || !isDict(node)) return;
      const ref = get(node, "$ref");
      if (isStr(ref) && ref.startsWith("#/")) {
        const kind = REF_KINDS.get(lastSegment(ref));
        if (kind && isStr(inst)) {
          const isLink = inst.startsWith("urn:cdx:");
          let found;
          if (kind === "local" && isLink) found = "misplaced";
          else if (kind === "bomlink" && !isLink) found = null;
          else found = isLink ? "bomlink" : "local";
          if (found) {
            const key = JSON.stringify([path, inst, found]);
            if (!seen.has(key)) {
              seen.add(key);
              refs.push([path.slice(), inst, found, ctx]);
            }
          }
          return;
        }
        const okey = schema.objectKey(ref);
        let inner = ctx;
        if (okey) {
          if (isDict(inst)) {
            const pk = pkey(path);
            if (!types.has(pk)) types.set(pk, []);
            if (!types.get(pk).includes(okey)) types.get(pk).push(okey);
          }
          if (ctx[1].length) inner = [okey, []]; // a new object; at the same path it is a base the outer object extends
        }
        visit(inst, schema.resolve(ref), path, inner, depth + 1);
      }
      for (const kw of ["allOf", "oneOf", "anyOf"]) {
        for (const branch of asList(get(node, kw, []))) visit(inst, branch, path, ctx, depth + 1);
      }
      if (hasOwn(node, "then")) visit(inst, node.then, path, ctx, depth + 1);
      if (isDict(inst)) {
        const props = get(node, "properties", {});
        for (const k of Object.keys(inst)) {
          if (isDict(props) && hasOwn(props, k)) visit(inst[k], props[k], path.concat([k]), [ctx[0], ctx[1].concat([k])], depth + 1);
        }
      } else if (Array.isArray(inst) && isDict(get(node, "items"))) {
        inst.forEach((v, i) => visit(v, node.items, path.concat([i]), [ctx[0], ctx[1].concat(["[]"])], depth + 1));
      }
    }

    visit(doc, schema.root, [], [ROOT_KEY, []], 0);
    return [refs, types];
  }

  /** [path, object] for every object with a string refId, in document order. */
  function declared(doc) {
    const out = [];
    (function walk(inst, path) {
      if (isDict(inst)) {
        if (isStr(get(inst, "refId"))) out.push([path, inst]);
        for (const k of Object.keys(inst)) walk(inst[k], path.concat([k]));
      } else if (Array.isArray(inst)) {
        inst.forEach((v, i) => walk(v, path.concat([i])));
      }
    })(doc, []);
    return out;
  }

  function elementType(schema, candidates) {
    for (const key of candidates) if (schema.declaresRefid(key)) return key;
    return candidates.length ? candidates[0] : "unknown:element";
  }

  function displayName(obj) {
    for (const key of ["name", "title", "text", "description"]) {
      const v = get(obj, key);
      if (isStr(v) && strip(v)) return clip(v, 90);
    }
    return "";
  }

  function rawJson(obj) {
    const text = dumps(obj, 2);
    if (text.length <= JSON_LIMIT) return text;
    const cps = codePoints(text);
    return cps.length <= JSON_LIMIT ? text : cps.slice(0, JSON_LIMIT).join("") + "\n… (truncated)";
  }

  function docRole(doc) {
    return ["threats", "controls", "risks"].some((k) => truthy(get(doc, k))) ? "threat-model" : "system";
  }

  function useCaseOf(doc) {
    const md = or(get(doc, "metadata"), {});
    for (const prop of asList(or(get(md, "properties", []), []))) {
      if (isDict(prop) && get(prop, "name") === "lfai:threat-model:use-case") return get(prop, "value");
    }
    return null;
  }

  /** Map refId -> [section, object] for objects under the given sections. */
  function objectsByRefid(doc, sections) {
    const found = new Map();
    function walk(inst, section) {
      if (isDict(inst)) {
        const rid = get(inst, "refId");
        if (isStr(rid) && !found.has(rid)) found.set(rid, [section, inst]);
        for (const k of Object.keys(inst)) walk(inst[k], section);
      } else if (Array.isArray(inst)) {
        for (const v of inst) walk(v, section);
      }
    }
    for (const section of sections) {
      let node = doc;
      for (const part of section.split(".")) node = isDict(node) ? get(node, part) : null;
      if (node !== null) walk(node, section);
    }
    return found;
  }

  /** A copy of an element without the back-links the slicer adds. */
  function comparable(obj, sysSerial) {
    obj = JSON.parse(JSON.stringify(obj));
    if (sysSerial && Array.isArray(get(obj, "externalReferences"))) {
      const prefix = "urn:cdx:" + sysSerial + "/";
      obj.externalReferences = obj.externalReferences.filter((r) => !(get(r, "type") === "bom" && str(get(r, "url", "")).startsWith(prefix)));
      if (!obj.externalReferences.length) delete obj.externalReferences;
    }
    return obj;
  }

  /** [path, a, b] of the first difference, or null. Lists compare in order. */
  function firstDifference(a, b, path) {
    path = path || "";
    if (pyType(a) !== pyType(b)) return [lstrip(path, "."), a, b];
    if (isDict(a)) {
      const keys = Array.from(new Set(Object.keys(a).concat(Object.keys(b)))).sort(cmp);
      for (const k of keys) {
        if (!hasOwn(a, k) || !hasOwn(b, k)) {
          return [lstrip(path + "." + k, "."), hasOwn(a, k) ? a[k] : "(missing)", hasOwn(b, k) ? b[k] : "(missing)"];
        }
        const d = firstDifference(a[k], b[k], path + "." + k);
        if (d) return d;
      }
      return null;
    }
    if (Array.isArray(a)) {
      if (a.length !== b.length) return [lstrip(path, ".") + " (length)", a.length, b.length];
      for (let i = 0; i < a.length; i++) {
        const d = firstDifference(a[i], b[i], path + "[" + i + "]");
        if (d) return d;
      }
      return null;
    }
    return a === b ? null : [lstrip(path, "."), a, b];
  }

  /**
   * First difference between a sliced copy and the system BOM element it copies, or null.
   * Ignores what slice_use_case.py is allowed to change: its back-links, the
   * reference lists it trims to the slice, and the use-case fields it drops.
   */
  function sliceDifference(obj, sysObj, section, sysSerial) {
    const here = comparable(obj, sysSerial), there = comparable(sysObj, sysSerial);
    for (const key of TRIMMED_LISTS) {
      const a = get(here, key), b = get(there, key);
      if (Array.isArray(a) && Array.isArray(b) && pyEq(b.filter((x) => a.some((y) => pyEq(x, y))), a)) {
        here[key] = null;
        there[key] = null;
      }
    }
    if (section === "definitions.useCases") {
      for (const key of DROPPED_FROM_USE_CASES) if (!hasOwn(here, key)) delete there[key];
    }
    return firstDifference(here, there);
  }

  function resolveRef(rec, i, value, kind, ids, bySerial, docs) {
    if (kind === "misplaced") { rec.st = "misplaced"; return; }
    if (kind === "local") {
      rec.t = ids[i].has(value) ? ids[i].get(value) : null;
      rec.st = rec.t ? "ok" : "dangling";
      return;
    }
    const m = BOMLINK.exec(value);
    if (!m) { rec.st = "malformed"; return; }
    if (!bySerial.has(m.groups.serial)) { rec.st = "not-loaded"; return; }
    const target = bySerial.get(m.groups.serial);
    rec.td = target;
    const frag = m.groups.ref;
    if (frag) {
      rec.t = ids[target].has(frag) ? ids[target].get(frag) : null;
      if (!rec.t) { rec.st = "bad-fragment"; return; }
    } else {
      rec.st = "doc";
    }
    if (m.groups.version !== docs[target].version) rec.st = "old-version";
  }

  /**
   * Build the page data for the BOMs in `files`.
   * files: [{name, path, doc}]; name is the file name, path is how the page shows where it came from.
   */
  function analyse(files, schema) {
    const docs = [], elements = [], refs = [], copies = [], problems = [];
    const bySerial = new Map();
    const walked = [];

    files.forEach((f, i) => {
      const m = SERIAL.exec(str(get(f.doc, "serialNumber", "")));
      const serial = m ? m[1] : null;
      if (serial) {
        if (bySerial.has(serial)) {
          problems.push({ sev: "error", doc: i, text: "has the same serialNumber as " + files[bySerial.get(serial)].path });
        } else {
          bySerial.set(serial, i);
        }
      } else {
        problems.push({ sev: "info", doc: i, text: "has no serialNumber, so no other BOM can BOM-Link to it" });
      }
      docs.push({ i, name: f.name, path: f.path, serial, version: str(get(f.doc, "version", 1)),
        role: docRole(f.doc), useCase: useCaseOf(f.doc) });
      walked.push(walkBom(f.doc, schema));
    });

    // Declared elements, keyed "doc|path".
    const ids = []; // per doc: refId -> element key (first declaration)
    files.forEach((f, i) => {
      const docIds = new Map();
      const types = walked[i][1];
      for (const [p, obj] of declared(f.doc)) {
        const key = i + "|" + fmt(p);
        const rid = obj.refId;
        if (docIds.has(rid)) {
          const first = docIds.get(rid);
          problems.push({ sev: "error", doc: i, el: key,
            text: "refId '" + rid + "' is declared more than once (first at " + first.slice(first.indexOf("|") + 1) + ")" });
        } else {
          docIds.set(rid, key);
        }
        elements.push({ k: key, d: i, id: rid, t: elementType(schema, types.get(pkey(p)) || []),
          p: fmt(p), n: displayName(obj), x: isStr(get(obj, "description")) ? clip(obj.description) : "",
          j: rawJson(obj) });
      }
      ids.push(docIds);
    });
    const elementPaths = files.map((_, i) => new Set(elements.filter((e) => e.d === i).map((e) => pkey(parsePath(e.p)))));

    // References.
    const pseudo = new Map();
    files.forEach((f, i) => {
      const docRefs = walked[i][0];
      const owners = elementPaths[i];
      const trimIndex = (p) => (isIndex(p[p.length - 1]) ? p.slice(0, -1) : p);
      // Group references by the object that holds them, to find relationship-style
      // objects: {"ref": subject, "<kind>": [targets]} with no refId of their own.
      const holders = new Map();
      for (const [p] of docRefs) {
        const q = trimIndex(p);
        const hk = pkey(q.slice(0, -1));
        if (!holders.has(hk)) holders.set(hk, new Set());
        holders.get(hk).add(q[q.length - 1]);
      }
      for (const [p, value, kind, [okey, fparts]] of docRefs) {
        let owner = null;
        for (let n = p.length; n >= 0; n--) {
          if (owners.has(pkey(p.slice(0, n)))) { owner = p.slice(0, n); break; }
        }
        if (owner === null) {
          let cut = 1;
          for (let n = 0; n < p.length; n++) if (isIndex(p[n])) { cut = n + 1; break; }
          owner = p.slice(0, cut);
          const pk = i + "|" + fmt(owner);
          if (!pseudo.has(pk)) {
            let obj = at(f.doc, owner);
            obj = isDict(obj) ? obj : {};
            const cands = walked[i][1].get(pkey(owner)) || [];
            pseudo.set(pk, { k: pk, d: i, id: null, t: cands.length ? cands[0] : "unknown:element",
              p: fmt(owner), n: displayName(obj), x: "", j: rawJson(obj) });
          }
        }
        const ownerEl = i + "|" + fmt(owner);
        const q = trimIndex(p);
        const holder = q.slice(0, -1), field = q[q.length - 1];
        let source = ownerEl, via = null, flabel = label(p.slice(owner.length));
        const fieldsHere = holders.get(pkey(holder)) || new Set();
        const holderIsOwner = pkey(holder) === pkey(owner);
        if (!holderIsOwner && fieldsHere.has("ref") && fieldsHere.size > 1 && field !== "ref") {
          const subject = get(at(f.doc, holder), "ref");
          if (isStr(subject) && ids[i].has(subject)) {
            source = ids[i].get(subject);
            via = ownerEl;
            flabel = field;
          }
        }
        const rec = { s: source, f: flabel, sf: okey + "." + label(fparts), val: value,
          kind, p: fmt(p), t: null, st: "ok" };
        if (via) rec.v = via;
        if (!holderIsOwner && field === "ref" && fieldsHere.size > 1) rec.role = "subject";
        resolveRef(rec, i, value, kind, ids, bySerial, docs);
        refs.push(rec);
      }
    });
    elements.push(...pseudo.values());

    // Slice copies: elements of a threat-model BOM's system slice against the system BOM.
    files.forEach((f, i) => {
      const doc = f.doc;
      let sysI = null;
      for (const r of asList(or(get(doc, "externalReferences", []), []))) {
        const m = get(r, "type") === "bom" ? BOMLINK.exec(str(get(r, "url", ""))) : null;
        if (m && bySerial.has(m.groups.serial) && bySerial.get(m.groups.serial) !== i) {
          sysI = bySerial.get(m.groups.serial);
          break;
        }
        if (m) {
          problems.push({ sev: "info", doc: i, text: "links to BOM urn:cdx:" + m.groups.serial + ", " +
            "which is not loaded; pass it too to see the references across them" });
        }
      }
      if (sysI === null) return;
      docs[i].system = sysI;
      const system = files[sysI].doc;
      const sysSerial = docs[sysI].serial;
      const back = asList(or(get(system, "externalReferences", []), [])).filter((r) => {
        if (get(r, "type") !== "threat-model") return false;
        const m = BOMLINK.exec(str(get(r, "url", "")));
        return m && m.groups.serial === docs[i].serial;
      });
      if (!back.length) {
        problems.push({ sev: "error", doc: i, text: docs[sysI].name + " has no threat-model external " +
          "reference to this TM-BOM (slice_use_case.py adds one when it writes a TM-BOM; " +
          "--link adds one to an existing TM-BOM)" });
      } else {
        const version = BOMLINK.exec(str(back[0].url)).groups.version;
        if (version !== docs[i].version) {
          problems.push({ sev: "warn", doc: i, text: docs[sysI].name + " links to version " + version +
            " of this TM-BOM, which is now version " + docs[i].version });
        }
      }
      const sysObjs = objectsByRefid(system, SLICE_SECTIONS);
      const containers = new Set(asList(get(doc, "blueprints", [])).filter(isDict).map((b) => get(b, "refId")));
      for (const [rid, [section, obj]] of objectsByRefid(doc, SLICE_SECTIONS)) {
        const here = ids[i].has(rid) ? ids[i].get(rid) : null;
        if (!sysObjs.has(rid) || !ids[sysI].has(rid)) {
          problems.push({ sev: "error", doc: i, el: here,
            text: "'" + rid + "' is in the system slice (" + section + ") but not in " + docs[sysI].name });
          continue;
        }
        let diff = null;
        if (!containers.has(rid)) {
          const d = sliceDifference(obj, sysObjs.get(rid)[1], section, sysSerial);
          if (d) {
            const [where, a, b] = d;
            diff = (where || "(object)") + ": " + clip(dumps(a), 120) + " here, " +
              clip(dumps(b), 120) + " in the system BOM";
          }
        }
        copies.push({ a: here, b: ids[sysI].get(rid), drift: diff });
        if (diff) problems.push({ sev: "error", doc: i, el: here, text: "'" + rid + "' differs from " + docs[sysI].name + " at " + diff });
      }
    });

    for (const r of refs) {
      const sev = hasOwn(STATUS_SEV, r.st) ? STATUS_SEV[r.st] : null;
      if (sev) {
        problems.push({ sev, doc: parseInt(r.s.split("|")[0], 10), el: r.s,
          text: r.p + ": " + STATUS_TEXT[r.st].split("{v}").join(str(r.val)) });
      }
    }

    const types = dict();
    for (const t of Array.from(new Set(elements.map((e) => e.t))).sort(cmp)) {
      const c = t.indexOf(":");
      types[t] = { label: t.slice(c + 1), module: t.slice(0, c) };
    }
    return { docs, elements, refs, copies, problems, types };
  }

  // ------------------------------------------------------- schema analysis

  function accepts(kinds) {
    if (kinds.has("either") || (kinds.has("local") && kinds.has("bomlink"))) return "either";
    return kinds.size === 1 && kinds.has("bomlink") ? "bomlink" : "local";
  }

  /** Every object definition: fields, reference fields and contained objects. */
  function schemaObjects(schema) {
    const objects = dict();
    const defs = [[ROOT_KEY, schema.root, "CycloneDX BOM", get(schema.root, "description", "")]];
    for (const mkey of Object.keys(schema.root.$defs)) {
      const mod = schema.root.$defs[mkey];
      for (const [oname, node] of Object.entries(get(mod, "$defs", {}))) {
        if (isDict(node) && schema.props(node).size) {
          defs.push([shortModule(mkey) + ":" + oname, node, get(node, "title", ""), get(node, "description", "")]);
        }
      }
    }

    for (const [key, node, title, desc] of defs) {
      const fields = new Map(), contains = new Map();

      const walk = (n, fpath, fdesc, seen, top) => {
        if (!isDict(n)) return;
        const d = or(get(n, "description"), fdesc);
        const ref = get(n, "$ref");
        if (isStr(ref) && ref.startsWith("#/")) {
          const kind = REF_KINDS.get(lastSegment(ref));
          if (kind) {
            const f = label(fpath);
            if (!fields.has(f)) fields.set(f, { f, kinds: new Set(), desc: clip(or(d, ""), 400) });
            fields.get(f).kinds.add(kind);
            return;
          }
          const okey = schema.objectKey(ref);
          if (okey && fpath.length && !top) {
            const f = label(fpath);
            if (!contains.has(f)) contains.set(f, new Set());
            contains.get(f).add(okey);
          } else if (!seen.has(ref)) {
            walk(schema.resolve(ref), fpath, d, new Set([...seen, ref]), top);
          }
        }
        for (const kw of ["allOf", "oneOf", "anyOf"]) {
          for (const b of asList(get(n, kw, []))) walk(b, fpath, d, seen, top);
        }
        for (const kw of ["then", "else"]) walk(get(n, kw), fpath, d, seen, top);
        for (const [k, v] of Object.entries(get(n, "properties", {}))) {
          walk(v, fpath.concat([k]), isDict(v) ? get(v, "description") : null, seen, false);
        }
        if (isDict(get(n, "items"))) walk(n.items, fpath.concat(["[]"]), d, seen, false);
      };

      walk(node, [], null, new Set(), true);
      const c = key.indexOf(":");
      objects[key] = {
        k: key, m: key.slice(0, c), o: key.slice(c + 1), title,
        desc: clip(or(desc, ""), 600), refId: schema.declaresRefid(key),
        fields: Array.from(fields.values()).sort((a, b) => cmp(a.f, b.f))
          .map((f) => ({ f: f.f, accepts: accepts(f.kinds), desc: f.desc })),
        contains: Array.from(contains.entries()).sort((a, b) => cmp(a[0], b[0]))
          .map(([f, ts]) => ({ f, t: Array.from(ts).sort(cmp) })),
      };
    }

    // Where each object sits in a BOM. Collect paths from the root, then show at
    // most three: lists of the object first (where it is declared, such as
    // definitions.components[]), then the shortest.
    const found = new Map();
    const queue = [[ROOT_KEY, ""]];
    for (let qi = 0; qi < queue.length; qi++) {
      const [key, where] = queue[qi];
      if (count(where, ".") > 8) continue;
      for (const cont of hasOwn(objects, key) ? objects[key].contains : []) {
        const nxt = where ? where + "." + cont.f : cont.f;
        for (const t of cont.t) {
          if (t === ROOT_KEY) continue;
          if (!found.has(t)) found.set(t, []);
          const list = found.get(t);
          if (list.length < 12 && !list.includes(nxt)) {
            list.push(nxt);
            queue.push([t, nxt]);
          }
        }
      }
    }
    const depth = (p) => count(p, ".") + count(p, "[]");
    for (const key of Object.keys(objects)) {
      const paths = (found.get(key) || []).slice().sort((a, b) =>
        (Number(!a.endsWith("[]")) - Number(!b.endsWith("[]"))) || (depth(a) - depth(b)) || cmp(a, b));
      objects[key].at = paths.slice(0, 3);
    }
    return objects;
  }

  function schemaData(schema, bom, observedFrom) {
    const objects = schema.objects();
    const types = new Map(bom.elements.map((e) => [e.k, e.t]));
    const observed = new Map();
    for (const r of bom.refs) {
      if (!r.t) continue;
      if (!observed.has(r.sf)) observed.set(r.sf, new Map());
      const c = observed.get(r.sf), t = types.get(r.t);
      c.set(t, (c.get(t) || 0) + 1);
    }
    const order = new Map(MODULE_ORDER.map((m, n) => [m, n]));
    const rank = (m) => (order.has(m) ? order.get(m) : 99);
    const modules = Array.from(new Set(Object.values(objects).map((o) => o.m).filter((m) => m !== "root")))
      .sort((a, b) => (rank(a) - rank(b)) || cmp(a, b));
    const common = get(get(schema.root.$defs, "cyclonedx-common-2.0", {}), "$defs", {});
    const observedOut = dict();
    for (const [sf, c] of observed) {
      observedOut[sf] = dict();
      for (const [t, n] of c) observedOut[sf][t] = n;
    }
    const refKinds = dict();
    for (const [name, kind] of REF_KINDS) {
      refKinds[name] = { accepts: kind, desc: clip(get(get(common, name, {}), "description", ""), 400) };
    }
    return { objects, modules: ["root"].concat(modules), observed: observedOut, observedFrom, refKinds };
  }

  // ---------------------------------------------------------------- output

  /** True when a parsed file is a CycloneDX 2.0 BOM, the only format the map takes. */
  function isCycloneDx2(doc) {
    return get(doc, "specFormat") === "CycloneDX" && str(get(doc, "specVersion")) === "2.0";
  }

  /** The page data visualise_bom.py builds for `visualise_bom.py bom <files>`. */
  function buildData(files, schema) {
    const bom = analyse(files, schema);
    const data = { mode: "bom", generator: GENERATOR, schema: schemaData(schema, bom, files.map((f) => f.name)) };
    return Object.assign(data, bom);
  }

  /** The template with the data in place of its marker, as visualise_bom.py render() writes it. */
  function renderPage(template, data) {
    let blob = dumps(data, null, [",", ":"], true);
    // Keep BOM text from closing the script element or opening a comment.
    blob = blob.replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026")
      .replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
    const marker = "/*__DATA__*/null";
    const n = template.indexOf(marker);
    if (n < 0) throw new Error("the page template has no data marker");
    return template.slice(0, n) + blob + template.slice(n + marker.length);
  }

  return {
    GENERATOR,
    Schema,
    prepareSchema: (root) => new Schema(root),
    analyse,
    buildData,
    renderPage,
    isCycloneDx2,
    docRole,
    useCaseOf,
    dumps,
    // Python-semantics helpers, shared with threats.js.
    py: { get, truthy, or, str, strip, cmp, hasOwn, isDict, WS },
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = BomAnalysis;
