import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { punch } from '../src/portal.mjs';
import { saveProfile } from '../src/profiles.mjs';
import { completeState } from './helpers.mjs';

// Drivers (Dec 1, 2026, HR): a time out more than 1 hour after the scheduled time out asks for the overtime reason,
// and the reason is filed as a pending overtime application for HR.
function setup(ask = true) {
  const store = new Store(':memory:'), s = completeState();
  s.attendance = []; s.employees[0].restDays = [0]; s.employees[0].scheduleStart = '07:00'; s.employees[0].coveredOT = true;
  store.write(s);
  store.db.prepare('INSERT INTO employee_profiles(employee_id,section,data) VALUES(?,?,?)').run('EMP-001', 'attendance', JSON.stringify({ scheduleEnd: '19:00', hoursPerDay: 12, mealBreakMinutes: 0, overtimeReasonAtTimeOut: ask }));
  return store;
}
const worker = { id: 'w', username: 'employee1', role: 'employee', employeeId: 'EMP-001' };
const reading = (kind, now, extra = {}) => ({ kind, requestId: crypto.randomUUID(), latitude: 14.55, longitude: 121.02, accuracy: 15, capturedAt: now.toISOString(), ...extra });
const at = hm => new Date(`2026-11-24T${hm}:00+08:00`);
const otRows = store => store.db.prepare("SELECT data FROM overtime_requests WHERE employee_id='EMP-001'").all().map(r => JSON.parse(r.data));

test('time out more than 1 hour after the schedule asks the overtime reason and files it for HR', () => {
  const store = setup();
  try {
    punch(store, worker, reading('in', at('06:55')), at('06:55'));
    const out = reading('out', at('22:32'));
    assert.throws(() => punch(store, worker, out, at('22:32')), /^Error: Overtime reason: your time out at 10:32 PM is more than 1 hour after your scheduled time out \(7:00 PM\)/);
    const event = punch(store, worker, { ...out, overtimeReason: 'Client trip Makati to BGC' }, at('22:32'));
    assert.equal(event.overtimeReason, 'Client trip Makati to BGC');
    const [filing] = otRows(store);
    assert.deepEqual([filing.status, filing.startTime, filing.endTime, filing.reason], ['pending', '19:00', '22:32', 'Client trip Makati to BGC']);
  } finally { store.close(); }
});

test('no question within 1 hour of the schedule, or without the setting', () => {
  const within = setup(), off = setup(false);
  try {
    punch(within, worker, reading('in', at('07:00')), at('07:00'));
    punch(within, worker, reading('out', at('19:55')), at('19:55'));
    punch(off, worker, reading('in', at('07:00')), at('07:00'));
    punch(off, worker, reading('out', at('22:00')), at('22:00'));
    assert.equal(otRows(within).length + otRows(off).length, 0);
  } finally { within.close(); off.close(); }
});

test('the older attendance form keeps the drivers\' schedule settings', () => {
  const store = setup();
  try {
    const admin = { id: 'a', username: 'admin', role: 'admin' };
    const saved = () => JSON.parse(store.db.prepare("SELECT data FROM employee_profiles WHERE employee_id='EMP-001' AND section='attendance'").get().data);
    saveProfile(store, admin, 'EMP-001', 'attendance', { ...saved(), fullDayHours: 8 });
    const older = Object.fromEntries(Object.entries(saved()).filter(([k]) => !['fullDayHours', 'overtimeReasonAtTimeOut'].includes(k)));
    saveProfile(store, admin, 'EMP-001', 'attendance', older);
    assert.deepEqual([saved().fullDayHours, saved().overtimeReasonAtTimeOut], [8, true]);
  } finally { store.close(); }
});
