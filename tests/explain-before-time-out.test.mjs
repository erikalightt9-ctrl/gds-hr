import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { punch, submitExplanation } from '../src/portal.mjs';
import { completeState } from './helpers.mjs';

// Dec 3, 2026 (HR): from Dec 3, a late time in (15+ minutes) must be explained before the employee can time out.
function setup() {
  const store = new Store(':memory:'), s = completeState();
  s.attendance = []; s.employees[0].restDays = [0]; s.employees[0].scheduleStart = '09:00';
  store.write(s);
  store.db.prepare('INSERT INTO employee_profiles(employee_id,section,data) VALUES(?,?,?)').run('EMP-001', 'attendance', JSON.stringify({ scheduleEnd: '18:00', hoursPerDay: 8, mealBreakMinutes: 60 }));
  return store;
}
const worker = { id: 'w', username: 'employee1', role: 'employee', employeeId: 'EMP-001' };
const reading = (kind, now) => ({ kind, requestId: crypto.randomUUID(), latitude: 14.55, longitude: 121.02, accuracy: 15, capturedAt: now.toISOString() });
const at = (date, hm) => new Date(`${date}T${hm}:00+08:00`);

test('late 15+ minutes from Dec 3: time out is refused until the explanation is sent, then recorded', () => {
  const store = setup();
  try {
    punch(store, worker, reading('in', at('2026-12-03', '09:33')), at('2026-12-03', '09:33'));
    const out = reading('out', at('2026-12-03', '18:05'));
    assert.throws(() => punch(store, worker, out, at('2026-12-03', '18:05')), /^Error: Late explanation: \[2026-12-03\] your time in at 9:33 AM on 2026-12-03 was 33 minutes after your schedule \(9:00 AM\)/);
    submitExplanation(store, worker, { date: '2026-12-03', reason: 'Traffic / transportation delay', explanation: 'Heavy traffic on EDSA.', requestedOffset: 0 });
    assert.equal(punch(store, worker, out, at('2026-12-03', '18:05')).kind, 'out');
  } finally { store.close(); }
});

test('under 15 minutes late, or a late day before Dec 3, does not block time out', () => {
  const store = setup();
  try {
    punch(store, worker, reading('in', at('2026-12-02', '09:40')), at('2026-12-02', '09:40'));
    punch(store, worker, reading('out', at('2026-12-02', '18:00')), at('2026-12-02', '18:00'));
    punch(store, worker, reading('in', at('2026-12-03', '09:10')), at('2026-12-03', '09:10'));
    assert.equal(punch(store, worker, reading('out', at('2026-12-03', '18:00')), at('2026-12-03', '18:00')).kind, 'out');
  } finally { store.close(); }
});
