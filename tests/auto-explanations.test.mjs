import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { punch, submitExplanation, reviewExplanation } from '../src/portal.mjs';
import { preview } from '../src/service.mjs';
import { completeState } from './helpers.mjs';

// Dec 3, 2026 (HR): explanations are accepted automatically (Late confirmed) with an offset equal to the recorded late
// minutes. The offset is for the record only: the lateness stays and 15 min or more is still deducted, once.
function setup(attendance = []) {
  const store = new Store(':memory:'), s = completeState();
  s.loans = []; s.employees[0].restDays = [0]; s.employees[0].scheduleStart = '09:00';
  s.attendance = attendance.map(([date, timeIn, timeOut]) => ({ ...completeState().attendance[0], id: `a-${date}`, employeeId: 'EMP-001', date, scheduledIn: '09:00', timeIn, timeOut, approved: true, breaks: [], offsetMinutes: 0, exception: false }));
  store.write(s);
  store.db.prepare('INSERT INTO employee_profiles(employee_id,section,data) VALUES(?,?,?)').run('EMP-001', 'attendance', JSON.stringify({ scheduleEnd: '18:00', hoursPerDay: 8, mealBreakMinutes: 60 }));
  return store;
}
const worker = { id: 'w', username: 'employee1', role: 'employee', employeeId: 'EMP-001' };
const hr = { id: 'h', username: 'hr1', role: 'hr' };
const explain = (date, requestedOffset = 0) => ({ date, reason: 'Traffic / transportation delay', explanation: 'Heavy traffic on EDSA.', requestedOffset });
const lateOf = (store, date) => preview(store, '2026-11-01', '2026-11-30', false, ['EMP-001']).rows[0].late.find(l => l.date === date);

test('submitted explanation is accepted at once with the offset = recorded late minutes (not the employee figure)', () => {
  const store = setup([['2026-11-25', '09:18', '18:00']]);
  try {
    const e = submitExplanation(store, worker, explain('2026-11-25', 60));
    assert.deepEqual([e.status, e.outcome, e.approvedOffset, e.lateMinutes, e.autoApproved, e.reviewedBy], ['approved', 'confirmed', 18, 18, true, 'system']);
    const audit = store.db.prepare("SELECT action FROM audit WHERE kind='explanations'").all().map(r => r.action);
    assert.ok(audit.includes('submit') && audit.includes('auto-approve'));
    assert.equal(store.read().attendance[0].offsetMinutes, 0, 'attendance record unchanged');
  } finally { store.close(); }
});

test('the late time is still deducted in full and only once, also on dates when offsets used to count', () => {
  for (const date of ['2026-11-25', '2026-11-18']) {
    const store = setup([[date, '09:18', '18:00']]);
    try {
      const before = lateOf(store, date);
      submitExplanation(store, worker, explain(date));
      const after = lateOf(store, date);
      assert.equal(after.deductibleMinutes, 18, date);
      assert.equal(after.deduction, before.deduction, `${date}: same deduction as without the explanation`);
    } finally { store.close(); }
  }
});

test('explained before time out: the record built at time out carries no offset; under 15 min is accepted too', () => {
  const store = setup();
  try {
    const at = hm => new Date(`2026-11-25T${hm}:00+08:00`), read = (kind, now) => ({ kind, requestId: crypto.randomUUID(), latitude: 14.55, longitude: 121.02, accuracy: 15, capturedAt: now.toISOString() });
    punch(store, worker, read('in', at('09:20')), at('09:20'));
    const e = submitExplanation(store, worker, explain('2026-11-25'));
    assert.equal(e.approvedOffset, 20);
    punch(store, worker, read('out', at('18:00')), at('18:00'));
    assert.equal(store.read().attendance.find(a => a.date === '2026-11-25').offsetMinutes, 0);
    assert.equal(lateOf(store, '2026-11-25').deductibleMinutes, 20);
  } finally { store.close(); }
});

test('no time in on record: left for HR; HR can correct an automatic decision once, with a reason', () => {
  const store = setup([['2026-11-24', '09:30', '18:00']]);
  try {
    assert.equal(submitExplanation(store, worker, explain('2026-11-23')).status, 'pending');
    const auto = submitExplanation(store, worker, explain('2026-11-24'));
    const changed = reviewExplanation(store, hr, auto.id, { status: 'rejected', outcome: 'confirmed', approvedOffset: 0, note: 'Wrong day on record' });
    assert.deepEqual([changed.status, changed.hrReviewedBy, changed.automaticDecision.approvedOffset], ['rejected', 'hr1', 30]);
    assert.throws(() => reviewExplanation(store, hr, auto.id, { status: 'approved', outcome: 'confirmed', approvedOffset: 0, note: 'again' }), /already reviewed/);
  } finally { store.close(); }
});
