#!/usr/bin/env python3
"""Join web/ into one offline page: src/comparetext/page.html.

Usage:
  python3 scripts/build_page.py           # write the page
  python3 scripts/build_page.py --check   # fail if the committed page is out of date
  python3 scripts/build_page.py --out FILE  # write elsewhere (e.g. the web demo)

Standard library only. The output is deterministic, so --check can compare bytes.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / "web"
OUT = ROOT / "src" / "comparetext" / "page.html"
PUA = ""

LIBS = {
    "MAMMOTH": ("mammoth.browser.min.js", "mammoth 1.13.0"),
    "DOCX": ("docx.umd.js", "docx 9.16.0"),
}


def version() -> str:
    text = (ROOT / "src" / "comparetext" / "__init__.py").read_text(encoding="utf-8")
    return re.search(r'__version__ = "([^"]+)"', text).group(1)


def embed_lib(code: str, name: str) -> str:
    """Make library code safe inside <script type="text/plain">.

    "<!--" and "<script"/"</script" would change how the HTML parser finds the end
    of the script element, so a private-use character goes after the "<". The page
    removes it again before running the code (see lib() in app.js).
    """
    if PUA in code:
        sys.exit(f"{name} already contains U+E000; pick another escape character")
    return re.sub(r"<(?=!--|/?script)", "<" + PUA, code, flags=re.IGNORECASE)


def embed_js(code: str, name: str) -> str:
    """Our own code is inlined as-is; it must not contain sequences that end a script."""
    if re.search(r"</script|<!--", code, re.IGNORECASE):
        sys.exit(f"{name} contains '</script' or '<!--'; write it as '<\\/script' or split the string")
    return code


def examples() -> str:
    ex = ROOT / "examples"
    data = {
        "a": {"name": "contract-v1.md", "text": (ex / "contract-v1.md").read_text(encoding="utf-8")},
        "b": {"name": "contract-v2.md", "text": (ex / "contract-v2.md").read_text(encoding="utf-8")},
    }
    return json.dumps(data, ensure_ascii=False).replace("<", "\\u003c")


def build() -> str:
    page = (WEB / "index.html").read_text(encoding="utf-8")
    parts = {
        "VERSION": version(),
        "STYLE": (WEB / "style.css").read_text(encoding="utf-8").rstrip(),
        "LIB_INFO": ", ".join(info for _, info in LIBS.values()),
        "EXAMPLES": examples(),
        "DIFF_JS": embed_js((WEB / "diff.js").read_text(encoding="utf-8").rstrip(), "diff.js"),
        "APP_JS": embed_js((WEB / "app.js").read_text(encoding="utf-8").rstrip(), "app.js"),
    }
    for key, (fname, _) in LIBS.items():
        parts["LIB_" + key] = embed_lib((WEB / "vendor" / fname).read_text(encoding="utf-8"), fname)
    def fill(m):
        return parts[m.group(1)]
    out = re.sub(r"\{\{([A-Z_]+)\}\}", fill, page)
    if "{{" in re.sub(r"<script[^>]*>.*?</script>", "", out, flags=re.S):
        sys.exit("unfilled placeholder in index.html")
    if out.count('<script type="application/json" id="emb"></script>') != 1:
        sys.exit("the page must contain exactly one empty #emb block")
    return out


def main(argv):
    if "--check" in argv:
        if OUT.read_text(encoding="utf-8") != build():
            sys.exit(f"{OUT.relative_to(ROOT)} is out of date: run python3 scripts/build_page.py")
        print("page.html is up to date")
        return
    out = pathlib.Path(argv[argv.index("--out") + 1]) if "--out" in argv else OUT
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(build(), encoding="utf-8")
    print(f"wrote {out} ({out.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main(sys.argv[1:])
