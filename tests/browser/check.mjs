// End-to-end check of the built page in headless Chrome, using the DevTools protocol directly
// (Node 22+, no npm packages). Run: node tests/browser/check.mjs [--screenshot docs/screenshot.png]
// Needs Chrome or Chromium; set CHROME=/path/to/chrome if it is not found.
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, existsSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const shotPath = args.includes('--screenshot') ? resolve(args[args.indexOf('--screenshot') + 1]) : null;

function findChrome() {
  const c = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium', '/usr/bin/chromium-browser', 'C:/Program Files/Google/Chrome/Application/chrome.exe'];
  return c.find(p => p && existsSync(p));
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
let failures = 0;
const ok = (cond, what) => { console.log((cond ? '  ok   ' : '  FAIL ') + what); if (!cond) failures++; };

const work = mkdtempSync(join(tmpdir(), 'comparetext-check-'));
const downloads = join(work, 'downloads'); mkdirSync(downloads);
const py = process.platform === 'win32' ? 'python' : 'python3';
const cli = (...a) => execFileSync(py, ['-m', 'comparetext', ...a, '--no-open'],
  { cwd: ROOT, env: { ...process.env, PYTHONPATH: join(ROOT, 'src') }, encoding: 'utf8' }).trim();

const pages = {
  md: cli('examples/contract-v1.md', 'examples/contract-v2.md', '--out', join(work, 'md.html')),
  docx: cli('examples/contract-v1.docx', 'examples/contract-v2.docx', '--out', join(work, 'docx.html')),
  empty: cli('--out', join(work, 'empty.html')),
};

const chromePath = findChrome();
if (!chromePath) { console.log('Chrome not found: skipping browser check (set CHROME=...)'); process.exit(0); }
const profile = join(work, 'profile');
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1400,900',
  // CI machines are throwaway and some block Chrome's sandbox; never needed on a normal machine.
  ...(process.env.CI ? ['--no-sandbox'] : []), 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe'] });
let chromeErr = '';
chrome.stderr.on('data', d => { chromeErr = (chromeErr + d).slice(-4000); });

let port;
for (let i = 0; i < 300 && !port; i++) { // up to 30 s: a cold start on CI can be slow
  await sleep(100);
  try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {}
}
if (!port) { console.error('Chrome did not start within 30 s. Its output:\n' + chromeErr); chrome.kill(); process.exit(1); }
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const ws = new WebSocket(targets.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));

let seq = 0; const pending = new Map(); const errors = []; const network = [];
ws.addEventListener('message', ev => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); return; }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map(a => a.value ?? a.description).join(' '));
  if (m.method === 'Network.requestWillBeSent') network.push(m.params.request.url);
});
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const evaluate = async expr => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const waitFor = async (expr, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await evaluate(expr)) return true; await sleep(100); } return false; };
const open = async file => { await send('Page.navigate', { url: pathToFileURL(file).href }); await sleep(300); await waitFor('document.readyState==="complete"'); };
const waitDownload = async (ext, ms = 15000) => {
  const t = Date.now();
  while (Date.now() - t < ms) { const f = readdirSync(downloads).find(n => n.endsWith(ext)); if (f) { await sleep(300); return join(downloads, f); } await sleep(150); }
  return null;
};

await send('Runtime.enable'); await send('Page.enable'); await send('Network.enable');
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: downloads });
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });

const counts = () => evaluate(`(()=>({a:document.querySelectorAll('#tb tr.add').length,r:document.querySelectorAll('#tb tr.del').length,c:document.querySelectorAll('#tb tr.chg').length,txt:document.getElementById('counts').textContent,ins:[...document.querySelectorAll('#tb .ins')].map(e=>e.textContent).join('|')}))()`);

try {
  console.log('Markdown pair from the command');
  await open(pages.md);
  ok(await waitFor('!document.getElementById("tbl").hidden'), 'comparison table is shown');
  const cm = await counts();
  ok(cm.c > 0 && cm.a > 0 && cm.r > 0, `added/removed/changed rows present (${cm.txt})`);
  ok(cm.ins.includes('30') && cm.ins.includes('writing.'), 'word-level highlights mark "30" and "in writing."');
  ok((await evaluate('document.getElementById("thA").textContent')).endsWith('contract-v1.md'), 'column A is labelled with the original file');

  console.log('Word export');
  await evaluate('document.getElementById("bDocx").click()');
  const docx = await waitDownload('.docx');
  ok(!!docx, 'a .docx file is downloaded');
  if (docx) ok(readFileSync(docx).subarray(0, 2).toString() === 'PK', 'it is a zip (Word) file');
  ok(await evaluate('!document.getElementById("msg").textContent.includes("failed")'), 'no export error message');

  console.log('Notes and "save page with notes"');
  await evaluate(`(()=>{const td=document.querySelector('#tb tr.chg td.nt');td.textContent='Check with legal';td.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await sleep(400);
  ok(await evaluate('document.getElementById("nst").textContent==="Notes: saved"'), 'note is saved in the browser');
  await evaluate('document.getElementById("bHtml").click()');
  const saved = await waitDownload('.html');
  ok(!!saved, 'page with notes is downloaded');
  if (saved) {
    await open(saved);
    ok(await waitFor('!document.getElementById("tbl").hidden'), 'saved page reopens with the comparison');
    ok(await evaluate('[...document.querySelectorAll("#tb td.nt")].some(td=>td.textContent==="Check with legal")'), 'the note is inside the saved page');
    await evaluate('document.getElementById("bDocx").click()');
    ok(!!(await waitDownload('notes.docx', 1)) || !!(await waitFor('document.getElementById("bDocx").textContent==="Word (.docx)"', 8000)), 'Word export still works from the saved page');
  }

  console.log('.docx pair from the command');
  await open(pages.docx);
  ok(await waitFor('!document.getElementById("tbl").hidden'), 'comparison table is shown for .docx files');
  const cd = await counts();
  ok(cd.c === cm.c && cd.a === cm.a && cd.r === cm.r, `same changes as the Markdown pair (${cd.txt})`);
  ok(await evaluate('!!document.querySelector("#tb .h1")'), 'Word headings come through as headings');

  console.log('Empty page and privacy defaults');
  await open(pages.empty);
  await sleep(500);
  ok(await evaluate('document.getElementById("tbl").hidden'), 'empty page shows no comparison (nothing remembered by default)');
  ok(await evaluate('localStorage.getItem("comparetext:last")===null'), 'no document text kept in browser storage');
  await evaluate('document.getElementById("example").click()');
  ok(await waitFor('!document.getElementById("tbl").hidden'), '"Try an example" loads the sample contract');
  await evaluate('document.getElementById("clear").click()');
  ok(await evaluate('!Object.keys(localStorage).some(k=>k.startsWith("comparetext:notes:"))'), '"Clear saved notes" empties browser storage');

  console.log('--wait: answer Claude from the page');
  const waiter = spawn(py, ['-m', 'comparetext', 'examples/readme-old.md', 'examples/readme-new.md', '--wait', '--no-open', '--timeout', '1'],
    { cwd: ROOT, env: { ...process.env, PYTHONPATH: join(ROOT, 'src') } });
  let wout = ''; waiter.stdout.on('data', d => { wout += d; });
  const wexit = new Promise(r => waiter.on('exit', r));
  for (let i = 0; i < 100 && !wout.includes('http://'); i++) await sleep(50);
  const waitUrl = wout.split(/\s+/)[0];
  ok(/^http:\/\/127\.0\.0\.1:\d+\//.test(waitUrl), 'the command prints a local address');
  await send('Page.navigate', { url: waitUrl }); await sleep(300); await waitFor('document.readyState==="complete"');
  ok(await waitFor('!document.getElementById("tbl").hidden && !document.getElementById("reply").hidden'), 'page shows the comparison and the answer bar');
  await evaluate('document.getElementById("rNo").click()');
  ok(await waitFor('document.getElementById("rst").textContent.includes("Add a note")'), '"Request changes" with no notes asks for a note first');
  await evaluate(`(()=>{const td=document.querySelector('#tb tr.chg td.nt');td.textContent='Say what it fixes';td.dispatchEvent(new Event('input',{bubbles:true}));const c=document.getElementById('rcom');c.value='Keep it short';})()`);
  await evaluate('document.getElementById("rNo").click()');
  ok(await waitFor('document.getElementById("rst").textContent.startsWith("Sent to Claude")'), 'the page confirms the answer was sent');
  const code = await Promise.race([wexit, sleep(5000).then(() => 'timeout')]);
  ok(code === 0, 'the command stops with exit code 0');
  ok(wout.includes('decision: request changes') && wout.includes('note: Say what it fixes') && wout.includes('Keep it short'), 'the command prints the decision and notes');
  if (code === 'timeout') waiter.kill();

  if (shotPath) {
    await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
    await open(pages.md);
    await waitFor('!document.getElementById("tbl").hidden');
    await evaluate(`(()=>{const tr=document.querySelectorAll('#tb tr.chg')[3];const td=tr.querySelector('td.nt');td.textContent='Confirm the dates for the two payments';td.dispatchEvent(new Event('input',{bubbles:true}));const s=tr.querySelector('select');s.value='High';s.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await sleep(300);
    const img = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: 1400, height: 900, scale: 1 } });
    mkdirSync(dirname(shotPath), { recursive: true });
    writeFileSync(shotPath, Buffer.from(img.data, 'base64'));
    console.log('wrote ' + shotPath);
  }
} catch (e) { failures++; console.log('  FAIL ' + e.message); }

console.log('Whole run');
ok(errors.length === 0, 'no script errors' + (errors.length ? ': ' + errors.join(' / ') : ''));
const online = network.filter(u => !/^(file|blob|data|about|chrome|devtools):/.test(u) && !/^http:\/\/127\.0\.0\.1:\d+\//.test(u));
ok(online.length === 0, 'no network requests' + (online.length ? ': ' + online.join(', ') : ''));

ws.close(); chrome.kill();
await sleep(300);
try { rmSync(work, { recursive: true, force: true }); } catch {}
console.log(failures ? `${failures} check(s) failed` : 'all browser checks passed');
process.exit(failures ? 1 : 0);
