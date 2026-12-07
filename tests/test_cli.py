"""Tests for the comparetext command. Standard library only: python3 -m unittest discover tests"""
import base64
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest
from contextlib import redirect_stderr, redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "src"))
sys.path.insert(0, str(ROOT / "scripts"))

from comparetext import cli  # noqa: E402
import build_page  # noqa: E402

EX = ROOT / "examples"


def embedded(html: str) -> dict:
    m = re.search(r'<script type="application/json" id="emb">(.*?)</script>', html, re.S)
    return json.loads(m.group(1))


def run_cli(*args, stdin=""):
    out, err = io.StringIO(), io.StringIO()
    with redirect_stdout(out), redirect_stderr(err), mock.patch("sys.stdin", io.StringIO(stdin)):
        code = cli.main(list(args))
    return code, out.getvalue(), err.getvalue()


class TempDirTest(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)

    def tearDown(self):
        self._tmp.cleanup()


class TestCommand(TempDirTest):
    def test_markdown_pair_is_embedded(self):
        out = self.tmp / "p.html"
        code, stdout, _ = run_cli(str(EX / "contract-v1.md"), str(EX / "contract-v2.md"), "--out", str(out), "--no-open")
        self.assertEqual(code, 0)
        self.assertEqual(stdout.strip(), str(out))
        emb = embedded(out.read_text(encoding="utf-8"))
        self.assertEqual(emb["a"]["name"], "contract-v1.md")
        self.assertEqual(emb["b"]["name"], "contract-v2.md")
        self.assertIn("14 days in advance", emb["a"]["text"])
        self.assertIn("30 days in advance in writing", emb["b"]["text"])

    def test_docx_is_passed_as_base64(self):
        out = self.tmp / "p.html"
        run_cli(str(EX / "contract-v1.docx"), str(EX / "contract-v2.docx"), "--out", str(out), "--no-open")
        emb = embedded(out.read_text(encoding="utf-8"))
        self.assertEqual(base64.b64decode(emb["a"]["docx"]), (EX / "contract-v1.docx").read_bytes())
        self.assertNotIn("text", emb["a"])

    def test_stdin_and_title(self):
        out = self.tmp / "p.html"
        code, _, _ = run_cli(str(EX / "readme-old.md"), "-", "--title", "Clearer usage", "--out", str(out), "--no-open",
                             stdin="# tidy-notes\nNew text\n")
        self.assertEqual(code, 0)
        emb = embedded(out.read_text(encoding="utf-8"))
        self.assertEqual(emb["b"], {"name": "Clearer usage", "text": "# tidy-notes\nNew text\n"})

    def test_script_tags_in_documents_cannot_break_out(self):
        a = self.tmp / "a.md"
        b = self.tmp / "b.md"
        a.write_text("hello", encoding="utf-8")
        b.write_text("</script><script>alert(1)</script><!-- x", encoding="utf-8")
        out = self.tmp / "p.html"
        run_cli(str(a), str(b), "--out", str(out), "--no-open")
        html = out.read_text(encoding="utf-8")
        block = re.search(r'id="emb">(.*?)</script>', html, re.S).group(1)
        self.assertNotIn("<", block)
        self.assertEqual(embedded(html)["b"]["text"], "</script><script>alert(1)</script><!-- x")

    def test_bom_is_dropped(self):
        a = self.tmp / "a.txt"
        a.write_bytes("﻿one\n".encode("utf-8"))
        out = self.tmp / "p.html"
        run_cli(str(a), str(a), "--out", str(out), "--no-open")
        self.assertEqual(embedded(out.read_text(encoding="utf-8"))["a"]["text"], "one\n")

    def test_errors(self):
        missing = run_cli(str(self.tmp / "nope.md"), str(EX / "contract-v2.md"), "--no-open")
        self.assertEqual(missing[0], 1)
        self.assertIn("file not found", missing[2])
        doc = self.tmp / "old.doc"
        doc.write_bytes(b"\xd0\xcf\x11\xe0")
        self.assertIn("save old.doc as .docx", run_cli(str(doc), str(doc), "--no-open")[2])
        binary = self.tmp / "x.txt"
        binary.write_bytes(b"\xff\xfe\x00bad")
        self.assertIn("not UTF-8", run_cli(str(binary), str(binary), "--no-open")[2])

    def test_usage_errors_exit_2(self):
        for args in ([str(EX / "contract-v1.md")], ["-", str(EX / "contract-v1.md")]):
            with self.assertRaises(SystemExit) as cm, redirect_stderr(io.StringIO()):
                cli.main(args + ["--no-open"])
            self.assertEqual(cm.exception.code, 2)

    def test_empty_page(self):
        out = self.tmp / "e.html"
        self.assertEqual(run_cli("--out", str(out), "--no-open")[0], 0)
        self.assertIn('<script type="application/json" id="emb"></script>', out.read_text(encoding="utf-8"))

    def test_default_output_goes_to_temp_folder_and_browser_opens(self):
        with mock.patch.object(cli, "out_dir", return_value=self.tmp), \
             mock.patch.object(cli.webbrowser, "open", return_value=True) as opened:
            code, stdout, _ = run_cli(str(EX / "contract-v1.md"), str(EX / "contract-v2.md"))
        self.assertEqual(code, 0)
        path = Path(stdout.strip())
        self.assertEqual(path.parent, self.tmp)
        self.assertTrue(path.name.startswith("comparetext-contract-v1-"))
        opened.assert_called_once_with(path.resolve().as_uri())

    def test_tidy_removes_only_old_previews(self):
        old = self.tmp / "comparetext-old.html"
        new = self.tmp / "comparetext-new.html"
        other = self.tmp / "mine.html"
        for f in (old, new, other):
            f.write_text("x")
        ten_days_ago = time.time() - 10 * 86400
        os.utime(old, (ten_days_ago, ten_days_ago))
        os.utime(other, (ten_days_ago, ten_days_ago))
        cli.tidy(self.tmp)
        self.assertFalse(old.exists())
        self.assertTrue(new.exists())
        self.assertTrue(other.exists())

    def test_module_entry_point(self):
        r = subprocess.run([sys.executable, "-m", "comparetext", "--version"], capture_output=True, text=True,
                           env={**os.environ, "PYTHONPATH": str(ROOT / "src")})
        self.assertEqual(r.returncode, 0)
        self.assertRegex(r.stdout, r"^comparetext \d+\.\d+\.\d+")


class TestBuiltPage(unittest.TestCase):
    page = (ROOT / "src" / "comparetext" / "page.html").read_text(encoding="utf-8")

    def test_page_is_up_to_date(self):
        self.assertEqual(self.page, build_page.build(),
                         "page.html is out of date: run python3 scripts/build_page.py")

    def test_page_loads_nothing_from_the_network(self):
        self.assertNotRegex(self.page, r'<script[^>]+src=')
        self.assertNotRegex(self.page, r'<link[^>]+href=')
        self.assertNotRegex(self.page, r'@import|url\(\s*["\']?https?:')
        own_code = re.sub(r'<script type="text/plain"[^>]*>.*?</script>', "", self.page, flags=re.S)
        # The one request allowed: the --wait answer, sent back to the same local page (relative URL).
        self.assertEqual(re.findall(r"fetch\(([^,)]*)", own_code), ["'reply'"])
        for host in ("cdnjs", "jsdelivr", "unpkg", "googleapis", "XMLHttpRequest", "http://", "https://"):
            self.assertNotIn(host, re.sub(r'<script type="application/json" id="examples">.*?</script>', "", own_code, flags=re.S))

    def test_libraries_are_escaped_not_broken(self):
        for lib in ("mammoth", "docx"):
            block = re.search(rf'<script type="text/plain" id="lib-{lib}">(.*?)</script>', self.page, re.S).group(1)
            self.assertGreater(len(block), 100_000)
            self.assertNotRegex(block, r"(?i)<(!--|/?script)")

    def test_version_matches_package(self):
        from comparetext import __version__
        self.assertIn(f'content="comparetext {__version__}"', self.page)



class TestWait(TempDirTest):
    """--wait: serve the page on 127.0.0.1 and take one answer."""

    def start(self, *extra):
        import threading
        import urllib.request
        old, new = EX / "readme-old.md", EX / "readme-new.md"
        out = io.StringIO()
        result = {}
        with mock.patch("comparetext.cli.webbrowser.open", return_value=True):
            def go():
                with redirect_stdout(out), redirect_stderr(io.StringIO()):
                    result["code"] = cli.main([str(old), str(new), "--wait", *extra])
            t = threading.Thread(target=go)
            t.start()
            for _ in range(750):  # up to 15 s
                if "http://" in out.getvalue():
                    break
                time.sleep(0.02)
        if "http://" not in out.getvalue():
            self.fail("--wait did not print its address within 15 s")
        url = out.getvalue().split()[0]
        return url, out, result, t

    def post(self, url, body, ctype="application/json", origin=None):
        import urllib.error
        import urllib.request
        req = urllib.request.Request(url, data=json.dumps(body).encode(), method="POST",
                                     headers={"Content-Type": ctype, **({"Origin": origin} if origin else {})})
        try:
            with urllib.request.urlopen(req, timeout=5) as r:
                return r.status
        except urllib.error.HTTPError as e:
            return e.code

    def test_page_served_and_answer_printed(self):
        import urllib.request
        url, out, result, t = self.start("--timeout", "1")  # never hang CI for long
        self.assertRegex(url, r"^http://127\.0\.0\.1:\d+/[\w-]{20,}/$")
        with urllib.request.urlopen(url, timeout=5) as r:
            html = r.read().decode()
        self.assertTrue(embedded(html)["reply"])
        base = url.rsplit("/", 2)[0]
        self.assertEqual(self.post(base + "/wrong-token/reply", {"decision": "approve"}), 404)
        self.assertEqual(self.post(url + "reply", {"decision": "maybe"}), 400)
        self.assertEqual(self.post(url + "reply", {"decision": "approve"}, ctype="text/plain"), 415)
        self.assertEqual(self.post(url + "reply", {"decision": "approve"}, origin="http://evil.example"), 403)
        body = {"decision": "changes", "comment": "Keep it short.",
                "notes": [{"old_line": 3, "new_line": 3, "change": "changed", "old": "A small tool",
                           "new": "A tool", "note": "Say what it fixes", "priority": "High"}]}
        self.assertEqual(self.post(url + "reply", body), 200)
        t.join(5)
        self.assertEqual(result["code"], 0)
        text = out.getvalue()
        self.assertIn("decision: request changes", text)
        self.assertIn("  Keep it short.", text)
        self.assertIn("- old line 3, new line 3 (changed), priority High", text)
        self.assertIn("    note: Say what it fixes", text)

    def test_timeout_returns_3(self):
        url, out, result, t = self.start("--timeout", "0.01")
        t.join(5)
        self.assertEqual(result["code"], 3)
        self.assertIn("no answer", out.getvalue())

    def test_wait_needs_two_files_and_no_out(self):
        with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
            cli.parse_args(["--wait"])
        with self.assertRaises(SystemExit), redirect_stderr(io.StringIO()):
            cli.parse_args(["a.md", "b.md", "--wait", "--out", "x.html"])


if __name__ == "__main__":
    unittest.main()
