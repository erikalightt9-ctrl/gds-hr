import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { preview, postPayroll, withholdFromRelease } from '../src/service.mjs';
import { savePriorEarnings, saveThirteenthOverrides, thirteenthLedger, computeFinalPay, finalPayOverview, thirteenthOverview } from '../src/thirteenth.mjs';
import { dates, isRest, monthWorkdays } from '../src/engine.mjs';
import { completeState, admin } from './helpers.mjs';

const payroll = { username: 'pay1', role: 'payroll' };
function fixture() { const store = new Store(':memory:'), s = completeState(); s.loans = []; store.write(s); return store; }
const encode = (store, months, basic = 30000, extra = {}) => savePriorEarnings(store, payroll, { entries: months.map(m => ({ employeeId: 'EMP-001', month: `2026-${m}`, basic, ...extra })) });
const JAN_AUG = ['01', '02', '03', '04', '05', '06', '07', '08'];
function postSeptFirstHalf(store, pay13th = false) {
  const run = preview(store, '2026-09-01', '2026-09-15', pay13th, ['EMP-001']);
  return { run, posted: postPayroll(store, admin, { start: run.start, end: run.end, pay13th, fingerprint: run.fingerprint, employeeIds: ['EMP-001'] }) };
}

test('salary encoded for months before the system counts toward the 13th month, with posted payroll', () => {
  const store = fixture();
  try {
    encode(store, JAN_AUG, 30000, { thirteenthPaid: 0 });
    encode(store, ['03'], 30000, { thirteenthPaid: 5000, notes: 'Mid-year advance' });
    const before = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(before.priorBasic, 240000); assert.equal(before.accrued, 20000); assert.equal(before.paid, 5000); assert.equal(before.balance, 15000);
    assert.deepEqual(before.missingMonths, ['2026-09', '2026-10', '2026-11', '2026-12'].filter(m => m <= new Date().toISOString().slice(0, 7)));
    const { run } = postSeptFirstHalf(store, true), row = run.rows[0];
    assert.equal(row.annualBasic, Math.round((240000 + row.applicableBasic) * 100) / 100, 'payroll uses encoded months');
    assert.equal(row.thirteenthPaid, 5000);
    assert.equal(row.earnings.thirteenth, Math.round((row.annualBasic / 12 - 5000) * 100) / 100);
    assert.match(row.trace.find(t => t.component === 'thirteenth').formula, /encoded for 8 months/);
    const after = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(after.balance, 0, 'paid out in payroll');
    assert.ok(store.db.prepare("SELECT COUNT(*) n FROM audit WHERE kind='prior-earnings'").get().n >= 9, 'every encoded month is audited');
  } finally { store.close(); }
});

test('a month only partly in posted payroll keeps its encoded record (the other cutoff); blanks clear an entry', () => {
  const store = fixture();
  try {
    encode(store, ['09']);
    postSeptFirstHalf(store);
    const l = thirteenthLedger(store, payroll, '2026')[0];
    assert.ok(l.priorBasic > 0, 'Sept 16-30 paid outside the system still counts beside the posted Sept 1-15');
    assert.doesNotThrow(() => encode(store, ['09']));
    encode(store, ['01']); encode(store, ['01'], null);
    assert.deepEqual(thirteenthLedger(store, payroll, '2026')[0].priorMonths, ['2026-09'], 'January cleared; September kept');
    assert.equal(savePriorEarnings(store, payroll, { entries: [{ employeeId: 'EMP-001', month: '2026-12', basic: 1 }] }).saved, 1, 'months ahead (e.g. November, December) can be typed too');
    assert.throws(() => savePriorEarnings(store, payroll, { entries: [{ employeeId: 'NOPE', month: '2026-01', basic: 1 }] }), /Unknown employee/);
    assert.throws(() => savePriorEarnings(store, { username: 'x', role: 'hr_staff' }, { entries: [{ employeeId: 'EMP-001', month: '2026-01', basic: 1 }] }), /permission/);
    assert.throws(() => savePriorEarnings(store, payroll, { entries: [{ employeeId: 'EMP-001', month: '2026-13', basic: 1 }] }));
    assert.equal(thirteenthOverview(store, payroll, '2026').postedMonths['EMP-001'], undefined, 'not a whole month from payroll');
  } finally { store.close(); }
});

test('final pay: unpaid salary, pro-rated 13th month, leave conversion, separation pay, less loans', () => {
  const store = fixture();
  try {
    encode(store, JAN_AUG);
    postSeptFirstHalf(store);
    const s = store.read();
    s.loans = [{ id: 'l1', employeeId: 'EMP-001', type: 'Salary Loan', reference: 'SL-1', principal: 5000, balance: 4000, startDate: '2026-01-01', endDate: '2026-12-31', monthlyAmortization: 1000, perPayroll: 500, terms: 10, remainingTerms: 8, authorized: true, interestTotal: 0, interestBalance: 200, applicationId: '' }];
    store.write(s);
    const emp = s.employees[0], workdays = dates('2026-09-16', '2026-09-30').filter(d => !isRest(emp, d)).length;
    const r = computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-30', separationCause: 'redundancy', convertLeave: ['sil'] });
    const item = label => r.items.find(i => i.label.startsWith(label));
    assert.equal(item('Unpaid salary').amount, Math.round(workdays * emp.monthlySalary / monthWorkdays(emp, '2026-09') * 100) / 100, 'each day at salary ÷ the month’s working days (unrounded rate)');
    assert.match(item('Unpaid salary').basis, /paid through 2026-09-15/);
    const ledger = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(item('Pro-rated 13th month').amount, Math.round((ledger.totalBasic + item('Unpaid salary').amount) / 12 * 100) / 100);
    assert.equal(r.yearsOfService, 2, '1 year 8 months: a fraction of 6 months or more counts as a year');
    assert.equal(item('Separation pay').amount, 60000);
    assert.match(item('Unused').basis, /unused day/, 'SIL converted at the daily rate');
    assert.equal(item('Salary Loan').amount, 4200, 'principal + interest outstanding');
    assert.equal(r.net, Math.round((r.gross - r.deductions) * 100) / 100);
    assert.equal(r.releaseDue, '2026-10-30');
    const retrench = computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-30', separationCause: 'retrenchment', unpaidDays: 3, deductLoans: false });
    assert.equal(retrench.items.find(i => i.label === 'Separation pay').amount, 30000, 'half a month × 2 years, at least one month');
    assert.equal(retrench.items.find(i => i.label === 'Unpaid salary').amount, Math.round(3 * r.dailyRate * 100) / 100);
    assert.ok(!retrench.items.some(i => i.side === 'deductions'));
    assert.throws(() => computeFinalPay(store, { username: 'e', role: 'employee', employeeId: 'EMP-001' }, { employeeId: 'EMP-001', separationDate: '2026-09-30' }), /permission/);
    assert.throws(() => computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2024-01-01' }), /start date/);
    computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-30', save: true });
    assert.equal(finalPayOverview(store, payroll).records.length, 1);
    assert.equal(store.db.prepare("SELECT COUNT(*) n FROM audit WHERE kind='final-pay'").get().n, 1);
  } finally { store.close(); }
});

test('basic pay from a finalized payroll appears on the 13th month page by month, automatically', () => {
  const store = fixture();
  try {
    const { posted } = postSeptFirstHalf(store);
    const amount = thirteenthOverview(store, payroll, '2026').postedBasic['EMP-001']['2026-09'];
    assert.equal(amount, posted.rows[0].applicableBasic);
    assert.ok(amount > 0);
  } finally { store.close(); }
});

test('HR can type a different Total earned or 13th month pay for a year; blank goes back to the computation', () => {
  const store = fixture();
  try {
    encode(store, JAN_AUG, 30000);
    saveThirteenthOverrides(store, payroll, { year: '2026', entries: [{ employeeId: 'EMP-001', totalBasic: 250000, thirteenth: null }] });
    let l = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(l.totalBasic, 250000); assert.equal(l.computedTotal, 240000); assert.equal(l.accrued, 20833.33, '13th follows the typed total'); assert.ok(l.totalEdited);
    saveThirteenthOverrides(store, payroll, { year: '2026', entries: [{ employeeId: 'EMP-001', totalBasic: 250000, thirteenth: 21000 }] });
    l = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(l.accrued, 21000); assert.ok(l.thirteenthEdited);
    saveThirteenthOverrides(store, payroll, { year: '2026', entries: [{ employeeId: 'EMP-001', totalBasic: null, thirteenth: null }] });
    l = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(l.totalBasic, 240000); assert.equal(l.accrued, 20000); assert.ok(!l.totalEdited && !l.thirteenthEdited);
    assert.equal(store.db.prepare("SELECT COUNT(*) n FROM audit WHERE kind='thirteenth-overrides'").get().n, 3);
    assert.throws(() => saveThirteenthOverrides(store, { username: 'v', role: 'viewer' }, { year: '2026', entries: [{ employeeId: 'EMP-001', totalBasic: 1 }] }));
  } finally { store.close(); }
});

test('final pay: a finalized payroll paid after the last day is paid with the final pay (net), not as extra days', () => {
  const store = fixture();
  try {
    encode(store, JAN_AUG, 30000);
    const { run } = postSeptFirstHalf(store), row = run.rows[0];
    const r = computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-15' });
    const unpaid = r.items.find(i => i.label === 'Unpaid salary 2026-09-01 to 2026-09-15');
    assert.equal(unpaid.amount, row.net, 'salary day 2026-09-22 is after the last day');
    assert.ok(!r.items.some(i => i.label === 'Unpaid salary'), 'no extra days after the paid cutoff');
    const ledger = thirteenthLedger(store, payroll, '2026')[0];
    assert.equal(r.items.find(i => i.label === 'Pro-rated 13th month pay').amount, Math.round((ledger.totalBasic / 12 - ledger.paid) * 100) / 100, '13th month = Total earned ÷ 12');
    const s = store.read(); s.employees = s.employees.map(x => x.id === 'EMP-001' ? { ...x, endDate: '2026-09-15' } : x); store.write(s);
    assert.equal(computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-10-08' }).separationDate, '2026-09-15', 'never past the resignation date on record');
    s.employees = s.employees.map(x => x.id === 'EMP-001' ? { ...x, endDate: undefined } : x); store.write(s);
    const later = computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-25' });
    assert.ok(!later.items.some(i => i.label.startsWith('Unpaid salary 2026-09-01')), 'already paid on 2026-09-22');
    // Salary release recorded (paid before salary day): not paid again in the final pay.
    const s2 = store.read(); s2.runs = s2.runs.map(x => x.status === 'posted' && x.start === '2026-09-01' ? { ...x, releasedAt: '2026-09-16T08:00:00.000Z', release: { date: '2026-09-16', reference: 'BDO batch 1', by: 'admin', at: '2026-09-16T08:00:00.000Z' } } : x); store.write(s2);
    const released = computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-15' });
    assert.ok(!released.items.some(i => i.label.startsWith('Unpaid salary 2026-09-01')), 'released payroll is already paid');
    // Employee left out of that release: the cutoff is still paid with the final pay.
    const runId = store.read().runs.find(x => x.status === 'posted' && x.start === '2026-09-01').id;
    assert.throws(() => withholdFromRelease(store, admin, runId, { employeeIds: ['EMP-001'], reason: '' }), /reason/);
    withholdFromRelease(store, admin, runId, { employeeIds: ['EMP-001'], reason: 'Held for final pay' });
    const held = computeFinalPay(store, payroll, { employeeId: 'EMP-001', separationDate: '2026-09-15' });
    const item = held.items.find(i => i.label.startsWith('Unpaid salary 2026-09-01'));
    assert.ok(item && /not paid in the salary release/.test(item.basis || item.note || JSON.stringify(item)), 'withheld cutoff is paid in the final pay');
  } finally { store.close(); }
});
