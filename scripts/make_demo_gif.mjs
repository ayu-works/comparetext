// Record docs/demo.gif: a captioned walkthrough of the page, driven in headless Chrome.
// Needs Node 22+, Chrome and ffmpeg. Run: node scripts/make_demo_gif.mjs [out.gif]
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = resolve(process.argv[2] || join(ROOT, 'docs', 'demo.gif'));
const W = 1100, H = 660;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chromePath = [process.env.CHROME, '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium'].find(p => p && existsSync(p));
if (!chromePath) throw new Error('Chrome not found: set CHROME=/path/to/chrome');

const work = mkdtempSync(join(tmpdir(), 'comparetext-gif-'));
const page = execFileSync(process.platform === 'win32' ? 'python' : 'python3',
  ['-m', 'comparetext', '--out', join(work, 'empty.html'), '--no-open'],
  { cwd: ROOT, env: { ...process.env, PYTHONPATH: join(ROOT, 'src') }, encoding: 'utf8' }).trim();

const profile = join(work, 'profile');
const chrome = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--hide-scrollbars', `--window-size=${W},${H}`, 'about:blank'], { stdio: 'ignore' });
let port;
for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
const target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r, { once: true }));
let seq = 0; const pending = new Map();
ws.addEventListener('message', ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise(res => { const id = ++seq; pending.set(id, res); ws.send(JSON.stringify({ id, method, params })); }).then(m => { if (m.error) throw new Error(m.error.message); return m.result; });
const js = async expr => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result.value;

await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
await send('Page.navigate', { url: pathToFileURL(page).href });
await sleep(800);

// Caption bubble at the bottom of the frame.
await js(`(()=>{const d=document.createElement('div');d.id='cap';d.style.cssText='position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99;background:#1f3864;color:#fff;font:600 17px/1.3 -apple-system,Segoe UI,sans-serif;padding:10px 18px;border-radius:10px;box-shadow:0 4px 14px rgba(0,0,0,.25);white-space:nowrap';document.body.appendChild(d)})()`);
const caption = t => js(`document.getElementById('cap').textContent=${JSON.stringify(t)}`);

const frames = [];
const shot = async seconds => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  const f = join(work, `f${String(frames.length).padStart(3, '0')}.png`);
  writeFileSync(f, Buffer.from(r.data, 'base64'));
  frames.push({ f, seconds });
};
const key = k => js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'${k}',bubbles:true}))`);

await caption('Run: comparetext old.docx new.docx   (or drop two files here)');
await shot(2.4);
await js(`document.getElementById('example').click()`); await sleep(500);
await caption('Old and new side by side, changes marked word by word');
await shot(2.8);
for (let i = 0; i < 3; i++) {
  await key('j'); await sleep(140);
  await caption('Press j and k to jump between changes');
  await shot(1.1);
}
await js(`document.getElementById('only').click()`); await sleep(300);
await js(`window.scrollTo(0,0)`); await sleep(200);
await caption('Show changes only');
await shot(2.4);
const note = 'Confirm the dates for the two payments';
await js(`document.querySelectorAll('#tb tr.chg')[3].scrollIntoView({block:'center'})`); await sleep(200);
for (const n of [10, 22, note.length]) {
  await js(`(()=>{const td=document.querySelectorAll('#tb tr.chg')[3].querySelector('td.nt');td.textContent=${JSON.stringify(note)}.slice(0,${n});td.dispatchEvent(new Event('input',{bubbles:true}))})()`);
  await caption('Add a note to any line');
  await shot(n === note.length ? 0.9 : 0.35);
}
await js(`(()=>{const s=document.querySelectorAll('#tb tr.chg')[3].querySelector('select');s.value='High';s.dispatchEvent(new Event('change',{bubbles:true}))})()`); await sleep(350);
await caption('Set a priority. Notes are saved in your browser');
await shot(2.2);
await js(`window.scrollTo(0,0)`); await sleep(200);
await caption('Export to Word, or save the page with your notes. All offline');
await shot(3.2);

ws.close(); chrome.kill();

// Assemble with ffmpeg: concat with per-frame durations, then a shared palette.
const list = frames.map(x => `file '${x.f}'\nduration ${x.seconds}`).join('\n') + `\nfile '${frames.at(-1).f}'\n`;
writeFileSync(join(work, 'list.txt'), list);
const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
ff('-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-vf', 'fps=10,scale=880:-1:flags=lanczos,palettegen=max_colors=128:stats_mode=diff', join(work, 'pal.png'));
ff('-f', 'concat', '-safe', '0', '-i', join(work, 'list.txt'), '-i', join(work, 'pal.png'),
  '-lavfi', 'fps=10,scale=880:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle', '-loop', '0', OUT);
rmSync(work, { recursive: true, force: true });
console.log(`wrote ${OUT} (${Math.round(readFileSync(OUT).length / 1024)} KB, ${frames.length} frames)`);
