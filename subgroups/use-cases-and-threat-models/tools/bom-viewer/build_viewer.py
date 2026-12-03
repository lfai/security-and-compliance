#!/usr/bin/env python3
"""Build bom-viewer.html, the standalone CycloneDX BOM viewer.

The viewer is one offline HTML file. This script puts these parts into
src/shell.html:

  src/analysis.js   the JavaScript port of the visualise_bom.py analysis
  src/app.js        loading files, and showing the map
  the page template .bob/skills/cyclonedx/scripts/visualise_bom.html, which
                    the viewer fills with data, exactly as visualise_bom.py does
  the schema        .bob/skills/cyclonedx/schema/2.0/cyclonedx-2.0-bundled.schema.json

Run it again after a change to any of these files, and commit the result.
tests/test_bom_viewer.py fails while bom-viewer.html is out of date.

Usage:
  build_viewer.py            write bom-viewer.html
  build_viewer.py --check    exit 1 if bom-viewer.html is out of date

Standard library only.
"""

import argparse
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(HERE, "..", "..", "..", ".."))
SRC = os.path.join(HERE, "src")
SKILL_SCRIPTS = os.path.join(REPO, ".bob", "skills", "cyclonedx", "scripts")
TEMPLATE = os.path.join(SKILL_SCRIPTS, "visualise_bom.html")
SCHEMA = os.path.join(REPO, ".bob", "skills", "cyclonedx", "schema", "2.0", "cyclonedx-2.0-bundled.schema.json")
OUTPUT = os.path.join(HERE, "bom-viewer.html")
MARKERS = ("/*__ANALYSIS_JS__*/", "/*__APP_JS__*/", "__SCHEMA_JSON__", "__TEMPLATE_JSON__")


def read_text(path):
    """Read a text file with universal newlines, as visualise_bom.py reads its template."""
    with open(path, encoding="utf-8") as f:
        return f.read()


def embed_json(value):
    """JSON that is safe inside a <script type="application/json"> element."""
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    text = text.replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")
    return text.replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def embed_script(path):
    text = read_text(path)
    if re.search(r"</script|<!--", text, re.I):
        sys.exit(f"{path} contains '</script' or '<!--', which would break the page")
    return text


def build():
    page = read_text(os.path.join(SRC, "shell.html"))
    for marker in MARKERS:
        if page.count(marker) != 1:
            sys.exit(f"src/shell.html must contain {marker} exactly once")
    with open(SCHEMA, encoding="utf-8") as f:
        schema = json.load(f)
    parts = {
        "/*__ANALYSIS_JS__*/": embed_script(os.path.join(SRC, "analysis.js")),
        "/*__APP_JS__*/": embed_script(os.path.join(SRC, "app.js")),
        "__SCHEMA_JSON__": embed_json(schema),
        "__TEMPLATE_JSON__": embed_json(read_text(TEMPLATE)),
    }
    # Replace each marker once, in one pass, so text inside a part is never read as a marker.
    pattern = re.compile("|".join(re.escape(m) for m in MARKERS))
    return pattern.sub(lambda m: parts[m.group(0)], page)


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--check", action="store_true", help="exit 1 if bom-viewer.html is out of date")
    args = p.parse_args(argv)
    page = build()
    if args.check:
        current = read_text(OUTPUT) if os.path.exists(OUTPUT) else None
        if current != page:
            print("bom-viewer.html is out of date; run build_viewer.py")
            return 1
        print("bom-viewer.html is up to date")
        return 0
    with open(OUTPUT, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"Wrote {os.path.relpath(OUTPUT)} ({len(page.encode('utf-8')) // 1024} KiB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
