import test from 'node:test';
import assert from 'node:assert/strict';
import { wrapLines, tablePdf } from '../src/export.mjs';

const LONG = 'GDS CAPITAL INC. - SSS ID NO. 00000000000000 | PHIC ID NO. 0000000000 | HDMF ID NO. 000000000000 | Payroll period NOVEMBER 2026 · processed DECEMBER 2026 · From posted payroll | Generated 2026-12-03';

test('PDF subtitle: a long line wraps onto two lines inside the page, words kept whole', () => {
  const lines = wrapLines(LONG, 400, 9);
  assert.equal(lines.length, 2);
  assert.ok(lines[1].endsWith('...'), 'text beyond two lines is cut with ...');
  assert.ok(!lines[0].endsWith(' '));
  assert.deepEqual(wrapLines('Short line', 400, 9), ['Short line']);
});

test('PDF subtitle: the report PDF prints the subtitle in pieces, never one line past the page', () => {
  const pdf = tablePdf({ title: 'GDS CAPITAL INC. · NOVEMBER 2026 · Government contributions', subtitle: LONG.replace('GDS CAPITAL INC. - ', ''), headers: ['#', 'Name', 'Amount'], rows: [[1, 'A', 10]] }).toString('latin1');
  const shown = [...pdf.matchAll(/\/F1 9 Tf [\d.]+ [\d.]+ Td \((.*?)\) Tj/g)].map(m => m[1]);
  assert.ok(shown.length >= 2, 'subtitle split');
  assert.ok(shown.some(t => t.includes('Generated')) || shown.some(t => t.endsWith('...')));
});
