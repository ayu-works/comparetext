# comparetext

**See an AI edit before you accept it.**

comparetext shows two versions of a document side by side and marks every change, down to the word. Use it with Claude Code so the agent shows you its edit and waits for your yes, or run it by hand on any two files. It runs offline. Nothing is uploaded.

![comparetext: two versions of a sample contract side by side, with changes marked, notes and priorities](https://raw.githubusercontent.com/ayu-works/comparetext/main/docs/demo.gif)

## Install

```bash
uv tool install comparetext      # or: pipx install comparetext   or: pip install comparetext
```

Needs Python 3.10 or newer. No other dependencies.

## Use it by hand

```bash
comparetext contract-v1.docx contract-v2.docx
comparetext notes-old.md notes-new.md --title "Tighter summary"
comparetext                       # empty page: drop two files on it
```

The page opens in your browser. You can:

- jump between changes with `j` and `k`, or show changes only;
- add a note and a priority to any row;
- export to Word, or save the page with your notes as one HTML file to send to someone.

Try it without installing: open the [web demo](https://ayu-works.github.io/comparetext/) and press **Try an example**.

## Use it with Claude Code

Add the plugin once:

```text
/plugin marketplace add ayu-works/comparetext
/plugin install comparetext@comparetext
```

From then on, before Claude changes a document (a README, docs, notes, a policy, a contract), it:

1. writes its proposed version to a temporary file, leaving your file alone;
2. runs `comparetext` so you see the old and new versions side by side;
3. tells you in a line what changed and waits;
4. applies the edit only after you say yes. Click **Approve** on the page, or say yes in the chat.

To ask for changes, type notes on the rows you want changed (and an overall note if you like), then click **Request changes**. Claude reads your notes straight from the page, revises, and shows you the next version. Nothing to download or paste.

## Use it with Codex

Codex reads skills from `~/.agents/skills/`. Install the command and the same skill in one go (macOS and Linux):

```bash
uv tool install comparetext && mkdir -p ~/.agents/skills/review-edit && curl -fsSL https://raw.githubusercontent.com/ayu-works/comparetext/main/plugin/skills/review-edit/SKILL.md -o ~/.agents/skills/review-edit/SKILL.md
```

Restart Codex. It then shows you a comparison before changing a document, the same way.

## Other agents

Other agents can do the same: run `comparetext ORIGINAL PROPOSED --wait`, or pipe the proposed text in with `comparetext ORIGINAL - --wait`. The command waits for the click, then prints the decision and the notes as plain text and stops (exit code 0; 3 if nobody answered within `--timeout` minutes, default 30). Without `--wait`, it only opens the page.

## Privacy

- The command writes one HTML file to your temporary folder and opens it. It deletes its own previews after 7 days.
- The page makes no network requests. Its libraries are bundled inside it.
- With `--wait`, the command runs a small web server on `127.0.0.1` (your computer only) for that one page, at a random address. The page sends your answer back to it, and the server stops right after. Nothing leaves your computer.
- Notes you type are kept in your browser's local storage so they survive a reload. **Clear saved notes** removes them. The page does not remember the last comparison unless you switch that on.

## How it works

The page compares the documents line by line (Myers diff), then pairs up lines that were reworded so they show as changed rather than removed and added. Inside each changed line it marks the words that differ. Markdown is shown formatted. `.docx` files are converted to Markdown-style text by [mammoth](https://github.com/mwilliamson/mammoth.js), inside the page.

## Limits

- It compares text, not layout. Fonts, images and page breaks in `.docx` are ignored.
- If the original is `.docx` and the proposal is Markdown, some formatting differences can show up as changes.
- Documents that differ in more than 2,500 places get an approximate comparison; the page says so.
- Old `.doc` files are not supported. Save them as `.docx` first.

## Contributing

See [CONTRIBUTING.md](https://github.com/ayu-works/comparetext/blob/main/CONTRIBUTING.md). Bug reports with two small made-up files that show the problem are the most helpful.

## Licence

Apache-2.0. See [LICENSE](https://github.com/ayu-works/comparetext/blob/main/LICENSE). Bundled libraries and their licences are listed in [NOTICE](https://github.com/ayu-works/comparetext/blob/main/NOTICE).
