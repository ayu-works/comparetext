# Changelog

## 0.1.0 – unreleased

First public version, based on a compare page first built for personal use.

- `comparetext OLD NEW` opens a side-by-side comparison in your browser. Works offline.
- Reads `.md`, `.txt` and `.docx`. `.docx` files are read by the page itself, so pandoc is no longer needed.
- Proposed text can come from stdin (`comparetext old.md -`), for agents.
- Claude Code plugin with a `review-edit` skill: Claude shows the comparison and waits for your yes before changing a document.
- `--wait`: the page gets **Approve** and **Request changes** buttons. One click sends your decision and row notes back to the command (and to Claude) from the same tab. Served on 127.0.0.1 only; the command stops after the answer or after `--timeout` minutes.
- Notes and priorities per row; export to Word or to an HTML page that keeps your notes.
- "Try an example" button with a made-up contract.
- The page never goes online: CDN fallbacks removed.
- The page no longer keeps the last comparison in browser storage unless you switch it on. "Clear saved notes" removes everything it stored.
- Excel export removed (its library was unmaintained and had security advisories).
- Updated libraries: mammoth 1.13.0, docx 9.16.0.
- A notice appears when documents are too different for a precise comparison.
- Needs Python 3.10 or newer.
