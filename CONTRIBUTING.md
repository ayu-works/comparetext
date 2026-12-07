# Contributing

Thanks for helping. Issues and pull requests are welcome.

## Layout

- `web/` – the page source: `index.html`, `style.css`, `diff.js` (the diff engine, no DOM) and `app.js` (the page). Bundled libraries are in `web/vendor/`.
- `scripts/build_page.py` – joins `web/` into one offline file, `src/comparetext/page.html`.
- `src/comparetext/cli.py` – the `comparetext` command.
- `plugin/` – the Claude Code plugin and its skill. `.claude-plugin/marketplace.json` lets people add this repo as a plugin source.
- `examples/` – made-up documents for demos and tests. Never add real documents.

## Working on it

```bash
python3 scripts/build_page.py              # after any change in web/
python3 -m unittest discover -s tests      # command and built-page tests
node --test tests/diff.test.mjs            # diff engine tests (Node 22+)
node tests/browser/check.mjs               # end-to-end check in headless Chrome
node tests/browser/check.mjs --screenshot docs/screenshot.png   # refresh the screenshot
node scripts/make_demo_gif.mjs             # refresh docs/demo.gif (needs ffmpeg)
PYTHONPATH=src python3 -m comparetext examples/contract-v1.md examples/contract-v2.md
```

The built `page.html` is committed so that installs from git work. CI fails if it is out of date.

## Rules

- The page must work offline. No CDN links, no network calls. A test checks this.
- The command uses the Python standard library only.
- Keep the diff engine (`web/diff.js`) free of DOM code so it stays testable.
- Use made-up text in examples, tests and screenshots.
