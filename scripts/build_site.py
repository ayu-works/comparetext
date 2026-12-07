#!/usr/bin/env python3
"""Build the GitHub Pages site into site/ (standard library only).

  site/index.html      landing page (landing/index.html)
  site/app/index.html  the compare tool (same build as the package's page)
  site/*.docx          example files people can download and drop in

Usage: python3 scripts/build_site.py [--out DIR]
"""
import pathlib
import shutil
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
import build_page  # noqa: E402


def main(argv):
    out = pathlib.Path(argv[argv.index("--out") + 1]) if "--out" in argv else ROOT / "site"
    if out.exists():
        shutil.rmtree(out)
    (out / "app").mkdir(parents=True)
    shutil.copy(ROOT / "landing" / "index.html", out / "index.html")
    (out / "app" / "index.html").write_text(build_page.build(), encoding="utf-8")
    for f in ("contract-v1.docx", "contract-v2.docx"):
        shutil.copy(ROOT / "examples" / f, out / f)
    (out / ".nojekyll").write_text("")
    print(f"wrote {out}")


if __name__ == "__main__":
    main(sys.argv[1:])
