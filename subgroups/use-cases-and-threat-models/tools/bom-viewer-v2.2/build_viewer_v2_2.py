#!/usr/bin/env python3
"""Build bom-viewer-v2.2.html, the standalone CycloneDX BOM viewer v2.

The viewer is one offline HTML file. This script puts these parts into
src/shell.html:

  ../bom-viewer/src/analysis.js  v1's JavaScript port of the visualise_bom.py
                                 analysis. v2 uses it as it is, to tell a system
                                 BOM from a threat-model BOM and to read the use case
  src/model.js                   builds the data the views read from the loaded BOMs
  src/edit.js                    reads, checks and writes the threats, controls and risks of a TM-BOM
  src/views.js                   the views: Overview, Architecture, Explorer and so on
  src/app.js                     loading files (the same way as v1) and showing the views

Run it again after a change to any of these files, and commit the result.
v1 is not changed and is not rebuilt by this script.

Usage:
  build_viewer_v2_2.py            write bom-viewer-v2.2.html
  build_viewer_v2_2.py --check    exit 1 if bom-viewer-v2.2.html is out of date

Standard library only.
"""

import argparse
import csv
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(HERE, "src")
V1_SRC = os.path.normpath(os.path.join(HERE, "..", "bom-viewer", "src"))
OUTPUT = os.path.join(HERE, "bom-viewer-v2.2.html")
CATALOGUE_DIR = os.environ.get("BOM_CATALOGUE_DIR") or os.path.normpath(os.path.join(HERE, "..", "..", "..", "..", ".bob", "skills", "cyclonedx", "reference", "catalogues"))
# The catalogues the viewer shows by name, from the repo's reference list. IDs, titles and links only.
CATALOGUE_KEYS = ["owasp-llm-top10", "owasp-agentic-top10", "owasp-api-top10", "owasp-top10-web", "mitre-atlas"]
PARTS = {
    "/*__ANALYSIS_JS__*/": os.path.join(V1_SRC, "analysis.js"),
    "/*__MODEL_JS__*/": os.path.join(SRC, "model.js"),
    "/*__EDIT_JS__*/": os.path.join(SRC, "edit.js"),
    "/*__CATALOGUES_JS__*/": None,
    "/*__VIEWS_JS__*/": os.path.join(SRC, "views.js"),
    "/*__APP_JS__*/": os.path.join(SRC, "app.js"),
}


def read_text(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def embed_script(path):
    text = read_text(path)
    if re.search(r"</script|<!--", text, re.I):
        sys.exit(f"{path} contains '</script' or '<!--', which would break the page")
    return text


def catalogues_js():
    """The catalogue titles and links as a script: window.BOM_CATALOGUES = {key: {name, edition, source, licence, items: {id: [title, url]}}}.

    Read from the repo's reference list (.bob/skills/cyclonedx/reference/catalogues). The licence text goes with the data,
    because the catalogue licences require it in every copy.
    """
    with open(os.path.join(CATALOGUE_DIR, "catalogues.json"), encoding="utf-8") as f:
        meta = json.load(f)["catalogues"]
    out = {}
    for key in CATALOGUE_KEYS:
        m = meta[key]
        with open(os.path.join(CATALOGUE_DIR, m["file"]), encoding="utf-8", newline="") as f:
            rows = csv.DictReader(line for line in f if not line.startswith("#"))
            items = {r["id"]: [r.get("title", ""), r.get("url", "")] for r in rows}
        out[key] = {"name": m["name"], "edition": m["edition"], "source": m["source"], "licence": m["licence"], "items": items}
    return "window.BOM_CATALOGUES = " + json.dumps(out, ensure_ascii=False, sort_keys=True).replace("</", "<\\/") + ";"


def build():
    page = read_text(os.path.join(SRC, "shell.html"))
    for marker in PARTS:
        if page.count(marker) != 1:
            sys.exit(f"src/shell.html must contain {marker} exactly once")
    parts = {marker: (catalogues_js() if path is None else embed_script(path)) for marker, path in PARTS.items()}
    # Replace each marker once, in one pass, so text inside a part is never read as a marker.
    pattern = re.compile("|".join(re.escape(m) for m in PARTS))
    return pattern.sub(lambda m: parts[m.group(0)], page)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--check", action="store_true", help="exit 1 if bom-viewer-v2.2.html is out of date")
    args = p.parse_args(argv)
    page = build()
    if args.check:
        current = read_text(OUTPUT) if os.path.exists(OUTPUT) else None
        if current != page:
            print("bom-viewer-v2.2.html is out of date; run build_viewer_v2_2.py")
            return 1
        print("bom-viewer-v2.2.html is up to date")
        return 0
    with open(OUTPUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"Wrote {os.path.relpath(OUTPUT)} ({len(page.encode('utf-8')) // 1024} KiB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
