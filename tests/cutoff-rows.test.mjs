import test from 'node:test';
import assert from 'node:assert/strict';
import { cutoffRows } from '../src/cutoff-rows.mjs';

const row = (employeeId, sss) => ({ employeeId, deductions: { SSS: sss } });
const run = (rows, postedAt, status = 'posted') => ({ status, start: '2026-11-16', end: '2026-11-30', postedAt, rows });

test('cutoff rows: every posted run of the cutoff counts (held employees posted later in their own run)', () => {
  const state = { runs: [run([row('A', 100), row('B', 200)], '2026-11-23'), run([row('C', 300)], '2026-11-26'), run([row('D', 1)], '2026-11-20', 'reversed')] };
  const out = cutoffRows(state, '2026-11-16', '2026-11-30', () => [row('A', 9), row('B', 9), row('C', 9)]);
  assert.deepEqual(out.rows.map(r => [r.employeeId, r.deductions.SSS]), [['A', 100], ['B', 200], ['C', 300]]);
  assert.equal(out.draft, false);
});

test('cutoff rows: someone not posted yet comes from the draft and the cutoff is marked draft', () => {
  const state = { runs: [run([row('A', 100)], '2026-12-03')] };
  const out = cutoffRows(state, '2026-11-16', '2026-11-30', () => [row('A', 9), row('P', 1050)]);
  assert.deepEqual(out.rows.map(r => [r.employeeId, r.deductions.SSS]), [['A', 100], ['P', 1050]]);
  assert.equal(out.draft, true); assert.deepEqual(out.waiting, ['P']);
});

test('cutoff rows: nothing posted = the draft', () => {
  const out = cutoffRows({ runs: [] }, '2026-11-16', '2026-11-30', () => [row('A', 9)]);
  assert.equal(out.draft, true); assert.equal(out.rows.length, 1);
});
