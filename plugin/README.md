# comparetext plugin for Claude Code

Adds one skill, `review-edit`. Before Claude changes a document (a README, docs, notes, a policy or a contract in .md, .txt or .docx), it writes the proposed version to a temporary file, opens a side-by-side comparison with the `comparetext` command, and waits for your yes before applying anything. Answer with **Approve** or **Request changes** on the page (your row notes go straight back to Claude), or in the chat.

Setup:

1. Install the command: `uv tool install comparetext` (or `pipx install comparetext`).
2. In Claude Code: `/plugin marketplace add ayu-works/comparetext`, then `/plugin install comparetext@comparetext`.

The comparison runs offline in your browser. Nothing is uploaded. See the main README for details.
