import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { preview } from '../src/service.mjs';
import { completeState } from './helpers.mjs';

// Drivers (Dec 1, 2026, HR): on a 12-hour schedule, 8 hours worked or more is a whole day (no late or undertime).
function fixture(fullDayHours, days) {
  const store = new Store(':memory:'), s = completeState();
  s.loans = []; s.employees[0].restDays = [0]; s.employees[0].scheduleStart = '08:00';
  s.attendance = days.map(([date, timeIn, timeOut]) => ({ ...completeState().attendance[0], id: `a-${date}`, employeeId: 'EMP-001', date, scheduledIn: '08:00', timeIn, timeOut, approved: true, breaks: [], offsetMinutes: 0, exception: false }));
  store.write(s);
  store.db.prepare("INSERT INTO employee_profiles(employee_id,section,data) VALUES('EMP-001','attendance',?)").run(JSON.stringify({ scheduleEnd: '20:00', hoursPerDay: 12, mealBreakMinutes: 0, fullDayHours }));
  return store;
}
const days = [['2026-09-02', '07:49', '18:17'], ['2026-09-03', '09:30', '18:00'], ['2026-09-04', '08:00', '15:00']];
const dayLoss = (row, d) => row.trace.filter(t => t.date === d && t.amount < 0 && (t.component === 'undertime' || (t.component === 'basic' && /Late|Undertime/.test(t.formula)))).length;

test('with "whole day after 8 h", 8 hours worked or more is a whole day: no undertime, late still counts', () => {
  const on = fixture(8, days), off = fixture(null, days);
  try {
    const row = preview(on, '2026-09-01', '2026-09-15', false, ['EMP-001']).rows[0], plain = preview(off, '2026-09-01', '2026-09-15', false, ['EMP-001']).rows[0];
    assert.ok(dayLoss(plain, '2026-09-02') && dayLoss(plain, '2026-09-03'), 'without the setting the short days lose pay');
    assert.equal(dayLoss(row, '2026-09-02'), 0, '10.5 h worked: whole day');
    assert.ok(row.late.some(l => l.date === '2026-09-03' && l.deduction > 0), 'late start: late still deducted (Dec 1, 2026, HR)');
    assert.ok(!row.trace.some(t => t.date === '2026-09-03' && /^Undertime/.test(t.formula) && t.amount), 'but no undertime');
    assert.ok(row.trace.some(t => t.date === '2026-09-03' && /no undertime \(late still counts\)/.test(t.formula)), 'explained in the trace');
    assert.ok(dayLoss(row, '2026-09-04') > 0, 'only 7 h worked: undertime still deducted');
  } finally { on.close(); off.close(); }
});

test('a rest day worked 8 hours or more is 1 regular day at the daily rate (drivers)', () => {
  const sunday = '2026-09-06', on = fixture(8, [[sunday, '06:44', '18:16']]), off = fixture(null, [[sunday, '06:44', '18:16']]);
  try {
    const row = preview(on, '2026-09-01', '2026-09-15', false, ['EMP-001']).rows[0], plain = preview(off, '2026-09-01', '2026-09-15', false, ['EMP-001']).rows[0];
    const line = row.trace.find(t => t.date === sunday && t.component === 'restDay');
    assert.match(line.formula, /1 regular day/);
    assert.ok(Math.abs(row.earnings.restDay - line.amount) < 0.01, 'only the one day is paid for the rest day');
    assert.ok(plain.earnings.restDay > row.earnings.restDay, 'without the setting the rest-day premium on the hours applies');
    assert.equal(row.earnings.restOT || 0, 0);
  } finally { on.close(); off.close(); }
});

test('a holiday worked 8 hours or more is paid as the whole 12-hour day (drivers; Dec 3, 2026, HR)', () => {
  const holiday = '2026-09-08', withHoliday = (fullDayHours, timeOut) => {
    const store = fixture(fullDayHours, [[holiday, '08:00', timeOut]]), s = store.read();
    s.holidays = [{ id: 'h', date: holiday, name: 'Test special day', kind: 'special', basis: 'Test' }]; store.write(s);
    return store;
  };
  const short = withHoliday(8, '18:17'), full = withHoliday(null, '20:00'), plain = withHoliday(null, '18:17'), under = withHoliday(8, '15:00');
  try {
    const premium = store => preview(store, '2026-09-01', '2026-09-15', false, ['EMP-001']).rows[0].earnings.specialHoliday || 0;
    assert.ok(premium(full) > 0);
    assert.equal(premium(short), premium(full), '10.28 h worked = the same premium as the full 12 h');
    assert.ok(premium(plain) < premium(full), 'without the setting only the hours worked get the premium');
    assert.ok(premium(under) < premium(full), 'under 8 h: hours worked only');
  } finally { [short, full, plain, under].forEach(s => s.close()); }
});
