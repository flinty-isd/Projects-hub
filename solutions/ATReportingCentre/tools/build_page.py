"""Build the single-file AT Reporting Centre page.

Embeds sharepoint/list-schema.json, the sample CSVs in samples/ and the logo in
assets/ into src/AT-Reporting-Centre.src.html, and writes
AT-Reporting-Centre.html. Upload that file to SharePoint as
AT-Reporting-Centre.aspx (see DEPLOY-AND-TEST.md).

    python tools/build_page.py          # build
    python tools/build_page.py --check  # fail if the built file is out of date
"""
import base64
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "src" / "AT-Reporting-Centre.src.html"
OUT = ROOT / "AT-Reporting-Centre.html"

# Sample files, in load order. "AT Blockers 1.csv" is the duplicate export that
# came with the original data; it is kept to show duplicate detection.
SAMPLE_FILES = [
    "AT Weekly Ops.csv",
    "AT Monthly Performance.csv",
    "AT Blockers.csv",
    "AT Audit Evidence.csv",
    "AT BoardPack Runs.csv",
    "AT Blockers 1.csv",
    "AT Top Issues.csv",
    "AT Roadmap.csv",
    "AT Decisions.csv",
]


def js_json(value):
    """JSON that is safe inside a <script> element and an .aspx page."""
    text = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    return text.replace("<", "\\u003c").replace(">", "\\u003e").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")


def build():
    schema = json.loads((ROOT / "sharepoint" / "list-schema.json").read_text(encoding="utf-8"))
    for k in ("$comment", "lists", "libraries"):
        schema.pop(k, None)
    samples = [
        {"name": name, "text": (ROOT / "samples" / name).read_bytes().decode("utf-8-sig")}
        for name in SAMPLE_FILES
    ]
    logo = base64.b64encode((ROOT / "assets" / "hutchison-ports-logo.png").read_bytes()).decode("ascii")
    page = SRC.read_text(encoding="utf-8")
    for token, value in (("__SCHEMA__", js_json(schema)), ("__SAMPLES__", js_json(samples)), ("__LOGO__", logo)):
        if page.count(token) != 1:
            raise SystemExit(f"template must contain {token} exactly once")
        page = page.replace(token, value)
    # SharePoint parses an uploaded .aspx file as an ASP.NET page.
    for bad in ("<%", "runat="):
        if bad in page:
            raise SystemExit(f"built page contains {bad!r}, which SharePoint would reject in an .aspx file")
    return page


def main():
    page = build()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != page:
            raise SystemExit("AT-Reporting-Centre.html is out of date: run python tools/build_page.py")
        print("AT-Reporting-Centre.html is up to date")
        return
    OUT.write_text(page, encoding="utf-8")
    print(f"wrote {OUT.relative_to(ROOT)} ({len(page.encode('utf-8')):,} bytes)")


if __name__ == "__main__":
    main()
