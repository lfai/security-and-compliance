"""Tests for the standalone BOM viewer.

Run from the repository root:
    python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer/tests -q

The parity tests run src/analysis.js and src/threats.js in Node.js. They check
that the viewer writes the same map page as visualise_bom.py, and the same
threat and control rows as tm_to_markdown.py, for the same BOMs. They look for
`node` on the PATH, then (on Windows) in WSL, and are skipped when neither has it.
"""

import copy
import json
import os
import shutil
import subprocess
import sys

import pytest

HERE = os.path.dirname(os.path.abspath(__file__))
VIEWER = os.path.dirname(HERE)
sys.path.insert(0, VIEWER)

import build_viewer  # noqa: E402

sys.path.insert(0, build_viewer.SKILL_SCRIPTS)

import tm_checks  # noqa: E402
import tm_to_markdown as tmd  # noqa: E402
import visualise_bom as vb  # noqa: E402

REPO = build_viewer.REPO
EXAMPLES = os.path.join(REPO, ".bob", "skills", "cyclonedx", "examples")
USE_CASES = os.path.join(REPO, "subgroups", "use-cases-and-threat-models", "use_cases")
CODE_ASSISTANT = os.path.join(USE_CASES, "code_assistant")

CASES = {
    "skill examples": [os.path.join(EXAMPLES, "system-bom.code-assistant.json"),
                       os.path.join(EXAMPLES, "tm-bom.code-assistant-1b.json")],
    "code assistant, system and two TM-BOMs": [
        os.path.join(CODE_ASSISTANT, "code_assistant_system_bom.generated.json"),
        os.path.join(CODE_ASSISTANT, "code_assistant.tm-bom.code-assistant-1a.json"),
        os.path.join(CODE_ASSISTANT, "code_assistant.tm-bom.code-assistant-1b.json")],
    "TM-BOM without its system BOM": [os.path.join(CODE_ASSISTANT, "code_assistant.tm-bom.code-assistant-1a.json")],
    "BOM without a serialNumber": [os.path.join(CODE_ASSISTANT, "code_assistant_bom_2.0.json")],
    "blueprint data flows": [os.path.join(USE_CASES, "valid-blueprint-data-flow-2.0.json")],
}


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, doc):
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, indent=2, ensure_ascii=False)
    return str(path)


def broken_case(tmp_path):
    """The example BOMs, edited to raise each kind of problem the map reports."""
    system = load(CASES["skill examples"][0])
    tm = load(CASES["skill examples"][1])
    # A slice copy that differs from the system BOM, in text and in type.
    comp = tm["definitions"]["components"][0]
    comp["description"] = "Edited in the TM-BOM. <b>Not</b> &   the same \"text\"."
    tm["definitions"]["components"][1]["name"] = 42
    # Dangling refIds, a link to a BOM that is not loaded, a bad fragment, a link to
    # another version and a malformed link.
    threats = tm["threats"]["threats"]
    serial = system["serialNumber"].split(":")[-1]
    threats[0]["affects"].extend(["no-such-element", f"urn:cdx:{serial}/1#{comp['refId']}"])
    threats[0]["mitigations"].append("control:no-such-control")
    tm["externalReferences"].extend([
        {"type": "bom", "url": "urn:cdx:00000000-0000-4000-8000-000000000000/1"},
        {"type": "bom", "url": f"urn:cdx:{serial}/1#no-such-ref"},
        {"type": "bom", "url": f"urn:cdx:{serial}/99#{comp['refId']}"},
        {"type": "bom", "url": "urn:cdx:not-a-serial/1"},
    ])
    # A refId declared twice, and a TM-BOM version the system BOM does not link to.
    threats.append(copy.deepcopy(threats[0]))
    tm["version"] = 7
    # A second copy of the system BOM with the same serialNumber.
    twin = copy.deepcopy(system)
    twin["externalReferences"] = []
    return [save(tmp_path / "system.json", system), save(tmp_path / "tm é.json", tm),
            save(tmp_path / "twin.json", twin)]


def edge_case_tm(tmp_path):
    """The example TM-BOM, edited to reach each branch of the threat and control rows."""
    tm = load(CASES["skill examples"][1])
    bp = tm["blueprints"][0]
    t = tm["threats"]
    first = t["threats"][0]
    first["description"] = "Line one | with <tags> & `ticks` [x]\r\n\n   line two é end   [a planted link](https://evil.example/steal) [script](javascript:alert(1))  "
    first["affects"] += ["zone:internal", "actor:developer", "actor:remote-code-asst-agent",
                         bp["boundaries"][0]["refId"], "no-such-element"]
    first["mitigations"] += ["control:no-such-control", first["mitigations"][0]]
    first["attackPatterns"] += ["attack-pattern:not-capec", "attack-pattern:unknown"]
    first["weaknesses"] += [{"ref": "weakness:named"}, "weakness:unknown", {"ref": "weakness:no-such-cwe"}]
    first["properties"] += [
        {"name": "lfai:technique", "value": "AML.T0051"},
        {"name": "lfai:technique", "value": "T1059"},
        {"name": "lfai:technique", "value": "T9999"},
        {"name": "lfai:catalogue-item", "value": "owasp-llm-top10:LLM01:2025"},
        {"name": "lfai:catalogue-item", "value": "no-such-catalogue:X1"},
        {"name": "lfai:cwe-rationale", "value": "CWE-494 : a second | reason"},
        {"name": "lfai:capec-rationale", "value": "attack-pattern:not-capec: no CAPEC ID"},
    ]
    t["attackPatterns"].append({"refId": "attack-pattern:not-capec", "name": "Not in CAPEC"})
    tm["definitions"]["weaknesses"] += [
        {"refId": "weakness:named", "name": "A weakness with no CWE ID"},
        {"refId": "weakness:no-such-cwe", "name": "Fallback title",
         "identifiers": [{"scheme": "cwe", "value": "CWE-99999"}]},
    ]
    t["attackPaths"][0]["steps"][0]["technique"] = {"id": "AML.T0010"}
    t["attackPaths"][0]["steps"][1]["technique"] = {"id": "AML.T0051"}
    # A threat with no name, no scenario, an origin and no actor, and two risks that cite it by refId.
    t["threats"].append({"refId": "threat:bare", "description": "Only a description.", "origin": "accidental",
                         "categories": [{"taxonomy": "STRIDE", "category": "denial_of_service"},
                                        {"taxonomy": "MAESTRO", "category": ""}],
                         "affects": ["zone:external-saas", bp["flows"][1]["refId"]]})
    # A threat with nothing but an ID.
    t["threats"].append({"refId": "threat:empty"})
    tm["risks"]["risks"].append({"refId": "risk:unrated", "relatedThreats": ["threat:bare"]})
    tm["risks"]["risks"].append({"refId": "risk:rated", "name": "Rated | risk", "relatedThreats": ["threat:bare"],
                                 "inherentRisk": {"impacts": [{"level": "minor"}, {"level": "major"}]},
                                 "responses": [{"strategy": "mitigate"}, {"strategy": "accept"}]})
    # A control with no category, tier or status, an unknown requirement, and no threats.
    tm["controls"].append({"refId": "control:unused", "name": "Unused <control>",
                           "satisfies": ["req:no-such-requirement", tm["controls"][0]["satisfies"][0]],
                           "appliesTo": ["actor:developer", "no-such-element"]})
    tm["controls"][0]["properties"] = [{"name": "lfai:control-tier", "value": "baseline"},
                                       {"name": "lfai:control-tier", "value": "a | b"}]
    return save(tmp_path / "tm-edge.json", tm)


THREAT_CASES = [CASES["skill examples"][1]] + CASES["code assistant, system and two TM-BOMs"][1:]


def python_rows(path):
    doc = load(path)
    return {"threats": tmd.threat_rows(doc, tmd.Index(doc), tmd.Catalogues(tm_checks.References())),
            "controls": tmd.control_rows(doc, tmd.Index(doc))}


def python_page(paths):
    schema = vb.Schema(vb.load_json(vb.DEFAULT_SCHEMA))
    bom = vb.analyse(paths, schema)
    data = {"mode": "bom", "generator": vb.GENERATOR,
            "schema": vb.schema_data(schema, bom, [os.path.basename(x) for x in paths])}
    data.update(bom)
    return vb.render(data), bom


def node_command():
    if shutil.which("node"):
        return ["node", "-"]
    if os.name == "nt" and shutil.which("wsl"):
        probe = subprocess.run(["wsl", "-e", "bash", "-ic", "command -v node"], capture_output=True, text=True)
        if probe.returncode == 0 and probe.stdout.strip():
            return ["wsl", "-e", "bash", "-ic", "node -"]
    return None


RUNNER = r"""
const schema = BomAnalysis.prepareSchema(JSON.parse(REQ.schema));
const pages = REQ.cases.map((files) => BomAnalysis.renderPage(REQ.template, BomAnalysis.buildData(
  files.map((f) => ({ name: f.name, path: f.path, doc: JSON.parse(f.text) })), schema)));
process.stdout.write("\n@@RESULT@@" + JSON.stringify(pages));
"""


THREAT_RUNNER = r"""
const rows = REQ.cases.map((text) => BomThreats.markdownRows(JSON.parse(text), REQ.catalogues));
process.stdout.write("\n@@RESULT@@" + JSON.stringify(rows));
"""


def run_node(scripts, req, runner):
    """Run the named scripts from src/ with REQ set to `req`, and return what the runner prints."""
    cmd = node_command()
    if not cmd:
        pytest.skip("Node.js not found on the PATH or in WSL")
    program = "".join(build_viewer.read_text(os.path.join(VIEWER, "src", s)) + "\n" for s in scripts)
    program += "const REQ = " + json.dumps(req, ensure_ascii=False) + ";\n" + runner
    proc = subprocess.run(cmd, input=program.encode("utf-8"), capture_output=True, timeout=300)
    out = proc.stdout.decode("utf-8", errors="replace")
    assert proc.returncode == 0 and "@@RESULT@@" in out, proc.stderr.decode("utf-8", errors="replace")[-3000:]
    return json.loads(out.split("@@RESULT@@", 1)[1])


def js_pages(cases):
    """Run src/analysis.js on each case: a list of (paths, docs as Python analysed them)."""
    req = {
        "schema": build_viewer.read_text(build_viewer.SCHEMA),
        "template": build_viewer.read_text(build_viewer.TEMPLATE),
        "cases": [[{"name": d["name"], "path": d["path"], "text": build_viewer.read_text(p)}
                   for p, d in zip(paths, docs)] for paths, docs in cases],
    }
    return run_node(["analysis.js"], req, RUNNER)


def js_rows(paths):
    """Run src/threats.js on each TM-BOM, with the catalogue data that the build embeds."""
    req = {"catalogues": build_viewer.catalogues(), "cases": [build_viewer.read_text(p) for p in paths]}
    return run_node(["analysis.js", "threats.js"], req, THREAT_RUNNER)


LINK_RUNNER = r"""
const table = BomThreats.buildTable([{ doc: JSON.parse(REQ.tm), name: "tm.json", docIndex: 0 }], REQ.catalogues);
const links = [];
const walk = (nodes) => nodes.forEach((n) => { if (n.t === "a") links.push(n.href); if (n.kids) walk(n.kids); });
table.rows.forEach((r) => r.cells.forEach((c) => walk(BomThreats.parseCell(c))));
const allowed = [...new Set(links)].filter((h) => BomThreats.linkAllowed(h, table.linkHosts));
// What the table draws: displayNodes() gives the nodes that renderCell() turns into DOM.
const shown = [], texts = [];
const walkShown = (nodes) => nodes.forEach((n) => {
  if (n.t === "a") shown.push(n.href);
  if (n.t === "text") texts.push(n.v);
  if (n.kids) walkShown(n.kids);
});
table.rows.forEach((r) => r.cells.forEach((c) => walkShown(BomThreats.displayNodes(c, table.linkHosts))));
process.stdout.write("\n@@RESULT@@" + JSON.stringify({ links: [...new Set(links)], allowed, shown: [...new Set(shown)],
  text: texts.join(""), hosts: [...table.linkHosts].sort() }));
"""


def first_difference(a, b):
    n = next((i for i, (x, y) in enumerate(zip(a, b)) if x != y), min(len(a), len(b)))
    return f"pages differ at character {n}:\n  python: {a[max(0, n - 120):n + 120]!r}\n  js:     {b[max(0, n - 120):n + 120]!r}"


def test_js_analysis_writes_the_same_page_as_visualise_bom(tmp_path):
    cases = dict(CASES)
    cases["every kind of problem"] = broken_case(tmp_path)
    expected, inputs = {}, []
    for name, paths in cases.items():
        page, bom = python_page(paths)
        expected[name] = page
        inputs.append((paths, bom["docs"]))
    if not any(p["sev"] == "error" for p in python_page(cases["every kind of problem"])[1]["problems"]):
        pytest.fail("the broken case raises no errors; the test no longer covers the problem paths")
    for name, page in zip(cases, js_pages(inputs)):
        assert page == expected[name], f"{name}: " + first_difference(expected[name], page)


def test_js_threats_write_the_same_rows_as_tm_to_markdown(tmp_path):
    paths = THREAT_CASES + [edge_case_tm(tmp_path)]
    for path, got in zip(paths, js_rows(paths)):
        want = python_rows(path)
        name = os.path.basename(path)
        for table in ("threats", "controls"):
            assert len(got[table]) == len(want[table]), f"{name}: {table} row count"
            for i, (w, g) in enumerate(zip(want[table], got[table])):
                assert len(g) == len(w), f"{name}: {table} row {i}: cell count"
                for j, (wc, gc) in enumerate(zip(w, g)):
                    assert gc == wc, f"{name}: {table} row {i}, cell {j}:\n  python: {wc!r}\n  js:     {gc!r}"


def test_edge_case_tm_reaches_each_branch(tmp_path):
    rows = python_rows(edge_case_tm(tmp_path))
    text = json.dumps(rows, ensure_ascii=False)
    for needle in ("None (accidental)", "(unrated)", "impact minor, major", "`attack-pattern:unknown`",
                   "A weakness with no CWE ID", "`weakness:unknown`", "CWE-99999 Fallback title",
                   "`control:no-such-control`", "`req:no-such-requirement`", "ATLAS: ", "Boundary: ",
                   "`no-such-element`", "no-such-catalogue: X1", "&lt;tags&gt;", "\\\\|", "<br>line two"):
        assert needle in text, needle
    assert rows["threats"][0][10] == "Yes" and rows["threats"][-1][10] == "No"


def test_table_links_only_to_catalogue_sites(tmp_path):
    """A TM-BOM can hold Markdown links in its text. The viewer links only to the catalogue sites."""
    req = {"catalogues": build_viewer.catalogues(), "tm": build_viewer.read_text(edge_case_tm(tmp_path))}
    got = run_node(["analysis.js", "threats.js"], req, LINK_RUNNER)
    assert "https://evil.example/steal" in got["links"], "the planted link is no longer in the cells"
    assert not any("javascript:" in h for h in got["links"]), "parseCell must not make a javascript: link"
    blocked = set(got["links"]) - set(got["allowed"])
    assert blocked == {"https://evil.example/steal"}, blocked
    # The table draws the allowed links and shows the planted one as text with its address.
    assert set(got["shown"]) == set(got["allowed"]) and got["shown"], got["shown"]
    assert "a planted link (https://evil.example/steal)" in got["text"]
    for host in ("capec.mitre.org", "cwe.mitre.org", "attack.mitre.org", "atlas.mitre.org"):
        assert host in got["hosts"], host


def test_broken_case_covers_each_problem_kind(tmp_path):
    bom = python_page(broken_case(tmp_path))[1]
    texts = " | ".join(p["text"] for p in bom["problems"])
    for needle in ("differs from", "does not match any refId", "links to a BOM that is not loaded",
                   "is not a refId in the linked BOM", "malformed BOM-Link", "older version",
                   "is declared more than once", "same serialNumber", "links to version"):
        assert needle in texts, needle


def test_viewer_is_up_to_date():
    assert build_viewer.main(["--check"]) == 0, "run build_viewer.py and commit bom-viewer.html"


def test_viewer_loads_nothing_from_the_network():
    page = build_viewer.read_text(build_viewer.OUTPUT)
    head = page[:page.index("</head>")]
    assert "default-src 'none'" in head
    for needle in ("<script src", "<link ", "@import", "fetch(", "XMLHttpRequest"):
        assert needle not in page, needle
