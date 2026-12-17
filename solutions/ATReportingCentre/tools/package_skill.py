"""Zip skills/at-reporting for upload to Claude (Settings › Capabilities › Skills).

    python tools/package_skill.py [OUT_DIR]     # writes OUT_DIR/at-reporting.zip (default: dist/)
"""
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SKILL = ROOT / "skills" / "at-reporting"


def main():
    out_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / "at-reporting.zip"
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for p in sorted(SKILL.rglob("*")):
            if p.is_file() and "__pycache__" not in p.parts:
                z.write(p, Path("at-reporting") / p.relative_to(SKILL))
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
