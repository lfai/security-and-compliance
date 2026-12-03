"""Tests for the standalone BOM viewer.

Run from the repository root:
    python -m pytest subgroups/use-cases-and-threat-models/tools/bom-viewer/tests -q

The parity tests run src/analysis.js in Node.js and check that it writes the
same page as visualise_bom.py for the same BOMs. They look for `node` on the
PATH, then (on Windows) in WSL, and are skipped when neither has it.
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


def js_pages(cases):
    """Run src/analysis.js on each case: a list of (paths, docs as Python analysed them)."""
    cmd = node_command()
    if not cmd:
        pytest.skip("Node.js not found on the PATH or in WSL")
    req = {
        "schema": build_viewer.read_text(build_viewer.SCHEMA),
        "template": build_viewer.read_text(build_viewer.TEMPLATE),
        "cases": [[{"name": d["name"], "path": d["path"], "text": build_viewer.read_text(p)}
                   for p, d in zip(paths, docs)] for paths, docs in cases],
    }
    program = (build_viewer.read_text(os.path.join(VIEWER, "src", "analysis.js"))
               + "\nconst REQ = " + json.dumps(req, ensure_ascii=False) + ";\n" + RUNNER)
    proc = subprocess.run(cmd, input=program.encode("utf-8"), capture_output=True, timeout=300)
    out = proc.stdout.decode("utf-8", errors="replace")
    assert proc.returncode == 0 and "@@RESULT@@" in out, proc.stderr.decode("utf-8", errors="replace")[-3000:]
    return json.loads(out.split("@@RESULT@@", 1)[1])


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
