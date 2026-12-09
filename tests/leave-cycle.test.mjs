import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leaveCycle, leaveBalance } from '../src/engine.mjs';
import { completeState } from './helpers.mjs';

const sil = s => s.leaveTypes.find(t => t.id === 'sil');
const emp = (id, startDate) => ({ id, name: id, department: 'Ops', monthlySalary: 30000, startDate, endDate: '', restDays: [0, 6], scheduleStart: '08:00', active: true, coveredOT: true, coveredNSD: true, coveredHoliday: true, covered13th: true, leaveEligibility: ['sil', 'vacation', 'unpaid'] });
const leave = (employeeId, date) => ({ id: `l-${employeeId}-${date}`, employeeId, typeId: 'sil', startDate: date, endDate: date, days: 1, countedDates: [date], status: 'approved', reason: 'test', documentReference: '', eligibilityVerified: true });

test('pre-2026 hire follows the calendar-year cycle', () => {
  const c = leaveCycle(emp('E', '2025-01-01'), '2026-06-15');
  assert.equal(c.mode, 'calendar');
  assert.equal(c.start, '2026-01-01');
  assert.equal(c.end, '2026-12-31');
  assert.equal(c.nextRenewal, '2027-01-01');
});

test('2026+ hire follows the employment-anniversary cycle', () => {
  const e = emp('E', '2026-07-12');
  const c = leaveCycle(e, '2026-12-09');
  assert.equal(c.mode, 'anniversary');
  assert.equal(c.start, '2026-07-12');
  assert.equal(c.end, '2027-07-11');
  assert.equal(c.nextRenewal, '2027-07-12');
  // Before this year's anniversary -> still the previous cycle.
  assert.equal(leaveCycle(e, '2027-03-01').start, '2026-07-12');
  // On/after the anniversary -> the next cycle.
  assert.equal(leaveCycle(e, '2027-08-01').start, '2027-07-12');
});

test('Feb 29 anniversary falls back to Feb 28 in common years', () => {
  const c = leaveCycle(emp('E', '2028-02-29'), '2029-06-01');
  assert.equal(c.start, '2029-02-28'); // 2029 is not a leap year
});

test('calendar cycle: used resets at the new calendar year', () => {
  const state = completeState();
  const e = emp('CAL', '2025-01-01');
  state.employees = [e];
  state.leaves = [leave('CAL', '2026-05-10')];
  const y26 = leaveBalance(state, e, sil(state), '2026-12-31');
  assert.equal(y26.entitled, 5);
  assert.equal(y26.used, 1);
  assert.equal(y26.available, 4);
  const y27 = leaveBalance(state, e, sil(state), '2027-06-01');
  assert.equal(y27.used, 0);        // resets with the new calendar year
  assert.equal(y27.available, 5);
});

test('anniversary cycle: SIL starts on the first anniversary and used resets each cycle', () => {
  const state = completeState();
  const e = emp('ANN', '2026-02-01');       // eligible for SIL on 2026-02-01 + 12m = 2027-02-01
  state.employees = [e];
  state.leaves = [leave('ANN', '2027-06-10'), leave('ANN', '2028-06-10')];
  // First cycle [2026-02-01 .. 2027-01-31]: not yet 12 months -> no entitlement.
  const c1 = leaveBalance(state, e, sil(state), '2026-12-31');
  assert.equal(c1.entitled, 0);
  assert.equal(c1.cycleStart, '2026-02-01');
  assert.equal(c1.cycleEnd, '2027-01-31');
  // Second cycle [2027-02-01 .. 2028-01-31]: 5 days, one used.
  const c2 = leaveBalance(state, e, sil(state), '2027-12-31');
  assert.equal(c2.entitled, 5);
  assert.equal(c2.used, 1);
  assert.equal(c2.available, 4);
  assert.equal(c2.nextRenewal, '2028-02-01');
  // Third cycle [2028-02-01 ..]: used resets; only the 2028 leave counts.
  const c3 = leaveBalance(state, e, sil(state), '2028-06-15');
  assert.equal(c3.used, 1);
  assert.equal(c3.available, 4);
  assert.equal(c3.cycleStart, '2028-02-01');
});
