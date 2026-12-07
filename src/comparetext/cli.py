"""comparetext command: put two documents into the compare page and open it.

Usage:
  comparetext OLD NEW [--title TEXT] [--out FILE] [--no-open]
  comparetext OLD NEW --wait [--timeout MINUTES]
  comparetext OLD -          read the proposed version from stdin
  comparetext                open the empty page

OLD and NEW can be .md, .markdown, .txt or .docx. Neither file is changed.
The page is written to a temporary folder (or --out) and opened in your browser.

With --wait, the page is served on this computer only (127.0.0.1) and shows
Approve / Request changes. The command waits for that click, prints the answer
and the reader's notes, and stops. Exit code 0 means an answer came back,
3 means nobody answered before the time limit (2 is a usage error).
"""
from __future__ import annotations

import argparse
import base64
import datetime as _dt
import http.server
import json
import os
import re
import secrets
import sys
import threading
import tempfile
import time
import webbrowser
from pathlib import Path

from . import __version__

ANCHOR = '<script type="application/json" id="emb"></script>'
KEEP_DAYS = 7


class UserError(Exception):
    """A problem the user can fix; printed without a traceback."""


def page_template() -> str:
    page = (Path(__file__).with_name("page.html")).read_text(encoding="utf-8")
    if page.count(ANCHOR) != 1:
        raise UserError("the bundled page is damaged (no empty #emb block); reinstall comparetext")
    return page


def out_dir() -> Path:
    d = Path(tempfile.gettempdir()) / "comparetext"
    d.mkdir(parents=True, exist_ok=True)
    return d


def tidy(folder: Path, days: int = KEEP_DAYS) -> None:
    """Delete previews this command wrote more than `days` ago."""
    cutoff = time.time() - days * 86400
    for f in folder.glob("comparetext-*.html"):
        try:
            if f.stat().st_mtime < cutoff:
                f.unlink()
        except OSError:
            pass


def doc_entry(path: str | None, label: str, stdin_text: str | None = None) -> dict:
    """Return {"name", "text"} or {"name", "docx"} for the page."""
    if path == "-":
        return {"name": label, "text": stdin_text or ""}
    p = Path(path)
    if not p.is_file():
        raise UserError(f"file not found: {path}")
    ext = p.suffix.lower()
    if ext == ".docx":
        return {"name": p.name, "docx": base64.b64encode(p.read_bytes()).decode("ascii")}
    if ext == ".doc":
        raise UserError(f"old .doc files are not supported: save {p.name} as .docx first")
    # Any other extension is accepted as long as it is UTF-8 text (e.g. .rst, .adoc).
    try:
        text = p.read_text(encoding="utf-8-sig")
    except UnicodeDecodeError:
        raise UserError(f"{p.name} is not UTF-8 text; use .md, .txt or .docx") from None
    return {"name": p.name, "text": text}


def build_page(a: dict | None, b: dict | None, reply: bool = False) -> str:
    page = page_template()
    if a is None:
        return page
    data = {"a": a, "b": b, "notes": {}}
    if reply:
        data["reply"] = True
    payload = json.dumps(data, ensure_ascii=False)
    # Inside <script>, "<" must not start "</script" or "<!--": escape every "<".
    payload = payload.replace("<", "\\u003c")
    return page.replace(ANCHOR, '<script type="application/json" id="emb">' + payload + "</script>", 1)


def safe_stem(name: str) -> str:
    stem = re.sub(r"\.[A-Za-z0-9]+$", "", name)
    stem = re.sub(r"[^\w\- ]+", "", stem).strip()[:60]
    return stem or "document"


def open_in_browser(path: Path) -> bool:
    try:
        return webbrowser.open(path.resolve().as_uri())
    except Exception:
        return False


MAX_REPLY_BYTES = 2_000_000


def format_reply(reply: dict) -> str:
    """The reader's answer as plain text, for the agent that started the command."""
    lines = [f"decision: {'approve' if reply['decision'] == 'approve' else 'request changes'}"]
    if reply.get("comment"):
        lines.append("overall note:")
        lines += ["  " + l for l in reply["comment"].splitlines()]
    notes = reply.get("notes") or []
    lines.append(f"row notes: {len(notes)}")
    for n in notes:
        where = []
        if n.get("old_line"):
            where.append(f"old line {n['old_line']}")
        if n.get("new_line"):
            where.append(f"new line {n['new_line']}")
        head = "- " + ", ".join(where) + f" ({n.get('change', '?')})"
        if n.get("priority"):
            head += f", priority {n['priority']}"
        lines.append(head)
        if n.get("old"):
            lines.append(f"    old: {n['old']}")
        if n.get("new"):
            lines.append(f"    new: {n['new']}")
        for i, l in enumerate((n.get("note") or "").splitlines() or [""]):
            lines.append(("    note: " if i == 0 else "          ") + l)
    return "\n".join(lines)


def check_reply(data) -> dict:
    """Validate the page's POST body; raise ValueError if it is not a proper answer."""
    if not isinstance(data, dict) or data.get("decision") not in ("approve", "changes"):
        raise ValueError("decision must be approve or changes")
    comment = data.get("comment") or ""
    notes = data.get("notes") or []
    if not isinstance(comment, str) or not isinstance(notes, list):
        raise ValueError("bad comment or notes")
    clean = []
    for n in notes:
        if not isinstance(n, dict):
            raise ValueError("bad note")
        clean.append({
            "old_line": n.get("old_line") if isinstance(n.get("old_line"), int) else None,
            "new_line": n.get("new_line") if isinstance(n.get("new_line"), int) else None,
            "change": str(n.get("change") or ""),
            "old": str(n.get("old") or ""),
            "new": str(n.get("new") or ""),
            "note": str(n.get("note") or ""),
            "priority": str(n.get("priority") or ""),
        })
    return {"decision": data["decision"], "comment": comment, "notes": clean}


class ReplyServer(http.server.ThreadingHTTPServer):
    """Serves one page on 127.0.0.1 under a random path and takes one answer."""

    daemon_threads = True

    def __init__(self, html: str):
        self.token = secrets.token_urlsafe(18)
        self.html = html.encode("utf-8")
        self.reply: dict | None = None
        self.answered = threading.Event()
        super().__init__(("127.0.0.1", 0), _ReplyHandler)

    def server_bind(self):
        # HTTPServer.server_bind looks up the machine's network name (socket.getfqdn),
        # which can take many seconds on some Macs. We only ever serve 127.0.0.1.
        import socketserver
        socketserver.TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    @property
    def url(self) -> str:
        return f"http://127.0.0.1:{self.server_address[1]}/{self.token}/"


class _ReplyHandler(http.server.BaseHTTPRequestHandler):
    server: ReplyServer

    def log_message(self, *args):  # keep stdout for the answer only
        pass

    def _send(self, code: int, body: bytes = b"", ctype: str = "text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.end_headers()
        if body and self.command != "HEAD":
            self.wfile.write(body)

    def _host_ok(self) -> bool:
        # Guards against DNS rebinding: only our own address may be used to reach us.
        port = self.server.server_address[1]
        return self.headers.get("Host") in (f"127.0.0.1:{port}", f"localhost:{port}")

    def do_GET(self):
        if not self._host_ok() or self.path != f"/{self.server.token}/":
            return self._send(404, b"not found")
        self._send(200, self.server.html, "text/html; charset=utf-8")

    def do_POST(self):
        port = self.server.server_address[1]
        if not self._host_ok() or self.path != f"/{self.server.token}/reply":
            return self._send(404, b"not found")
        origin = self.headers.get("Origin")
        if origin is not None and origin not in (f"http://127.0.0.1:{port}", f"http://localhost:{port}"):
            return self._send(403, b"wrong origin")
        if not (self.headers.get("Content-Type") or "").startswith("application/json"):
            return self._send(415, b"send JSON")
        try:
            size = int(self.headers.get("Content-Length") or 0)
        except ValueError:
            size = -1
        if size <= 0 or size > MAX_REPLY_BYTES:
            return self._send(413, b"bad size")
        if self.server.answered.is_set():
            return self._send(409, b"already answered")
        try:
            reply = check_reply(json.loads(self.rfile.read(size).decode("utf-8")))
        except (ValueError, UnicodeDecodeError) as e:
            return self._send(400, str(e).encode("utf-8"))
        self.server.reply = reply
        self.server.answered.set()
        self._send(200, b'{"ok":true}', "application/json")


def wait_for_reply(html: str, open_page: bool, timeout_min: float) -> int:
    server = ReplyServer(html)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        print(server.url, flush=True)
        print(f"Waiting for an answer in the browser (stops after {timeout_min:g} minutes)...", flush=True)
        if open_page and not webbrowser.open(server.url):
            print("Could not open a browser. Open the address above yourself.", file=sys.stderr)
        if not server.answered.wait(timeout_min * 60):
            print("no answer: the time limit ran out. Ask the user in the chat instead.", flush=True)
            return 3
        print(format_reply(server.reply), flush=True)
        return 0
    finally:
        server.shutdown()
        server.server_close()


def parse_args(argv: list[str]) -> argparse.Namespace:
    ap = argparse.ArgumentParser(
        prog="comparetext",
        description="Show two versions of a document side by side, with changes marked. Runs offline.",
        epilog="Example: comparetext contract-v1.docx contract-v2.docx",
    )
    ap.add_argument("old", nargs="?", help="original document (.md, .txt or .docx)")
    ap.add_argument("new", nargs="?", help="proposed document, or - to read it from stdin")
    ap.add_argument("--title", help="label for the proposed version, e.g. 'Shorter intro'")
    ap.add_argument("--out", help="write the page here instead of a temporary folder")
    ap.add_argument("--no-open", action="store_true", help="write the page but don't open a browser")
    ap.add_argument("--wait", action="store_true",
                    help="serve the page on 127.0.0.1 with Approve / Request changes, wait for the answer and print it")
    ap.add_argument("--timeout", type=float, default=30, metavar="MINUTES",
                    help="with --wait: give up after this many minutes (default 30)")
    ap.add_argument("--version", action="version", version=f"comparetext {__version__}")
    ns = ap.parse_args(argv)
    if (ns.old is None) != (ns.new is None):
        ap.error("give two documents (OLD and NEW), or none to open the empty page")
    if ns.old == "-":
        ap.error("only NEW can be read from stdin")
    if ns.wait and ns.old is None:
        ap.error("--wait needs two documents")
    if ns.wait and ns.out:
        ap.error("--wait serves the page instead of writing it; leave out --out")
    if ns.timeout <= 0:
        ap.error("--timeout must be more than 0 minutes")
    return ns


def run(argv: list[str]) -> Path | int:
    ns = parse_args(argv)
    if ns.old is None:
        a = b = None
        stem = "empty"
    else:
        stdin_text = sys.stdin.read() if ns.new == "-" else None
        a = doc_entry(ns.old, "original")
        b = doc_entry(ns.new, "proposed version", stdin_text)
        if ns.title:
            b["name"] = ns.title
        stem = safe_stem(Path(ns.old).name)
    if ns.wait:
        return wait_for_reply(build_page(a, b, reply=True), not ns.no_open, ns.timeout)
    html = build_page(a, b)
    if ns.out:
        out = Path(ns.out)
        out.parent.mkdir(parents=True, exist_ok=True)
    else:
        folder = out_dir()
        tidy(folder)
        stamp = _dt.datetime.now().strftime("%Y%m%d-%H%M%S")
        out = folder / f"comparetext-{stem}-{stamp}-{os.getpid()}.html"
    out.write_text(html, encoding="utf-8")
    print(out)
    if not ns.no_open and not open_in_browser(out):
        print("Could not open a browser. Open the file above yourself.", file=sys.stderr)
    return out


def main(argv: list[str] | None = None) -> int:
    try:
        result = run(sys.argv[1:] if argv is None else argv)
    except UserError as e:
        print(f"comparetext: {e}", file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        print("stopped: no answer.", file=sys.stderr)
        return 130
    return result if isinstance(result, int) else 0


if __name__ == "__main__":
    sys.exit(main())
