"""Build pages/Project-Control-Centre.html, one self-contained file, from src/.

  python solutions/ProjectControlCentre/tools/build_page.py          # build
  python solutions/ProjectControlCentre/tools/build_page.py --check  # CI: fail if out of date
"""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "pages" / "Project-Control-Centre.html"
SCRIPTS = ["registers", "templates", "core", "files", "documents", "sharepoint", "app"]


def read(name):
    return (ROOT / "src" / name).read_text(encoding="utf-8").strip()


def build():
    script = "\n\n".join(read(f"{s}.js") for s in SCRIPTS)
    if "</script" in script.lower():
        sys.exit("src contains </script, which would end the page's script early")
    return read("shell.html").replace("/*STYLE*/", read("style.css")).replace("/*SCRIPT*/", script) + "\n"


if __name__ == "__main__":
    page = build()
    if "--check" in sys.argv:
        if not OUT.exists() or OUT.read_text(encoding="utf-8") != page:
            sys.exit(f"{OUT.name} is out of date: run build_page.py")
        print("Page is up to date")
    else:
        OUT.write_text(page, encoding="utf-8")
        print(f"Wrote {OUT} ({len(page) // 1024} KB)")
