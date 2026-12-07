// Tests for the diff engine (web/diff.js). Run: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const require = createRequire(import.meta.url);
const CT = require('../web/diff.js');
const lines = s => s.split('\n');
const kinds = r => r.rows.map(x => x.k).join(',');
const marked = (p, set) => [...set].sort((a, b) => a - b).map(i => p.tk[i].t).filter(t => t.trim());

test('identical documents have no changes', () => {
  const r = CT.diffLines(lines('a\nb\nc'), lines('a\nb\nc'));
  assert.equal(r.nBlocks, 0);
  assert.deepEqual(r.counts, { a: 0, r: 0, c: 0 });
  assert.equal(kinds(r), 'same,same,same');
});

test('added, removed and changed lines', () => {
  const r = CT.diffLines(
    lines('Title\nFee is 12,000 EUR.\nLate fees apply.\nEnd'),
    lines('Title\nFee is 14,500 EUR.\nEnd\nNew clause'));
  assert.deepEqual(r.counts, { a: 1, r: 1, c: 1 });
  assert.equal(kinds(r), 'same,chg,del,same,add');
  assert.equal(r.nBlocks, 2);
});

test('a reworded line is paired, not shown as remove + add', () => {
  const r = CT.diffLines(lines('Notice must be given 14 days in advance.'),
    lines('Notice must be given 30 days in advance in writing.'));
  assert.equal(kinds(r), 'chg');
});

test('word-level diff marks only the changed words', () => {
  const w = CT.wordDiff('Notice must be given 14 days in advance.', 'Notice must be given 30 days in advance in writing.');
  assert.deepEqual(marked(w.px, w.dx), ['14']);
  assert.deepEqual(marked(w.py, w.dy), ['30', 'in', 'writing.']);
});

test('curly and straight quotes count as the same', () => {
  const r = CT.diffLines(['He said “yes” and it’s fine'], ['He said "yes" and it\'s fine']);
  assert.equal(r.nBlocks, 0);
});

test('markdown is parsed for display', () => {
  assert.equal(CT.parse('## Heading').cls, 'h2');
  assert.equal(CT.parse('- item').pre, '• ');
  const p = CT.parse('a **bold** word');
  assert.ok(p.tk.some(t => t.t === 'bold' && t.b));
  assert.equal(CT.plain(CT.parse('1. first')), '1. first');
});

test('blank-line changes do not count as change blocks', () => {
  const r = CT.diffLines(lines('a\n\nb'), lines('a\n\n\nb'));
  assert.equal(r.nBlocks, 0);
  assert.deepEqual(r.counts, { a: 0, r: 0, c: 0 });
});

test('empty documents', () => {
  assert.deepEqual(CT.diffLines([''], ['']).counts, { a: 0, r: 0, c: 0 });
  assert.equal(CT.diffLines([], ['x', 'y']).counts.a, 2);
  assert.equal(CT.diffLines(['x', 'y'], []).counts.r, 2);
});

test('very different large documents fall back to a coarse diff and say so', () => {
  const a = Array.from({ length: 3000 }, (_, i) => 'left line ' + i);
  const b = Array.from({ length: 3000 }, (_, i) => 'right row ' + (i * 7));
  const r = CT.diffLines(a, b);
  assert.equal(r.coarse, true);
  assert.equal(r.counts.a + r.counts.r + r.counts.c, 3000, 'every line is still shown');
  assert.equal(CT.diffLines(['x'], ['y']).coarse, false, 'flag resets on the next diff');
});

test('the example contracts give the expected summary', () => {
  const read = f => readFileSync(new URL('../examples/' + f, import.meta.url), 'utf8').replace(/\n$/, '').split('\n');
  const r = CT.diffLines(read('contract-v1.md'), read('contract-v2.md'));
  assert.deepEqual(r.counts, { a: 1, r: 1, c: 7 });
});
