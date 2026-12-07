---
name: review-edit
description: Before changing a document (README, docs, notes, a policy, a contract, any .md, .txt or .docx prose), show the user the current and proposed versions side by side with the comparetext command, then wait for a clear yes before applying the edit. Also use when the user asks to compare two versions of a document.
---

# Review a document edit before applying it

The user wants to see document edits before they happen. Show the current and the proposed version side by side, then wait for their decision.

## When to use

- You are about to edit or rewrite prose in a document: README, docs, notes, specs, policies, contracts, letters.
- File types: `.md`, `.markdown`, `.txt`, `.docx`, and other plain-text prose files.
- The user asks to compare two versions of a document.

Skip it for source code and config files (a normal diff works better there), and when the user has said to apply edits without review.

## Steps

1. **Check the command.** Run `comparetext --version`. If it is missing, tell the user it can be installed with `uv tool install comparetext` or `pipx install comparetext`. Until then, show a short unified diff in chat instead and continue from step 4.
2. **Write the proposal to a temporary file.** Do not touch the original yet. Use the same extension as the original for text files. If the original is `.docx`, write the proposal as Markdown (`.md`) and tell the user that formatting such as fonts is not compared.
3. **Open the comparison and wait for the answer.**
   ```bash
   comparetext "<original file>" "<proposal file>" --title "<a few words on what changed>" --wait
   ```
   Run this **in the background**, because it keeps running until the user answers: in Claude Code, set `run_in_background: true` on the Bash tool; in other agents, use their way of starting a command without waiting for it. If you cannot run a command in the background, leave out `--wait` and take the answer in the chat. It serves the page on 127.0.0.1 only, opens it in the browser, and prints the page address. The page has **Approve** and **Request changes** buttons; the user can add notes on any row and an overall note. When they click, the command prints their answer and stops. It runs offline and changes neither file.
   If the browser is not on this machine (SSH, remote or headless session), leave out `--wait`, add `--no-open`, give the user the printed path, and also show a short diff in chat.
4. **Ask and stop.** In one or two lines, say what changed (for example: "Shortened the intro and moved Install above Usage"), and say the comparison is open: they can answer with the buttons on the page or here in the chat. Then end your turn and wait.
5. **Read the answer.** When the command finishes, read its output:
   - `decision: approve`: a clear yes.
   - `decision: request changes`: read the overall note and each row note (it gives the old and new line numbers and text). These are the changes asked for.
   - `no answer` (exit code 3): the time limit ran out. Ask in the chat.
   If the user answers in the chat first, stop the waiting command, and go by the chat answer.
6. **Act on the answer.**
   - Clear yes: apply exactly the text the user reviewed. Then delete the temporary proposal file.
   - Changes requested: revise the proposal, run `comparetext --wait` again, and ask again. In one line, say how you handled each note.
   - No: leave the original unchanged and delete the proposal file.

## Rules

- Never apply the edit before a clear yes. Silence, or "looks interesting", is not a yes. An Approve click on the page is a clear yes.
- A row note that asks for a change overrides an Approve: if the decision is approve but a note asks for something different, ask before applying.
- Apply exactly what was shown. If you change anything after the review, show it again.
- For a `.docx` original, you cannot write the Word file back without losing formatting. After a yes, ask how the user wants it applied (for example, they paste the text into Word themselves, or you save the result as a new `.md` or `.docx` file next to the original).
