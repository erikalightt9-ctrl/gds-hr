import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { completeState } from './helpers.mjs';
import { applyLeave } from '../src/portal.mjs';

// Dec 2, 2026, HR: SIL / vacation leave cannot be filed without credits left; the employee files Unpaid Leave / Absent.
const worker = { id: 'worker', username: 'employee1', role: 'employee', employeeId: 'EMP-001' };
function fixture(usedBefore) {
  const store = new Store(':memory:'), state = completeState();
  state.attendance = []; state.employees[0].leaveEligibility = ['sil', 'unpaid'];
  store.write(state);
  store.db.prepare("INSERT INTO employee_profiles(employee_id,section,data) VALUES('EMP-001','leave',?)").run(JSON.stringify({ entitlements: [{ typeId: 'sil', annualDays: null, effectiveYear: 2026, manualCredits: 2, usedBefore }], remarks: '' }));
  return store;
}
const day = d => ({ typeId: 'sil', startDate: d, endDate: d, reason: 'Back pain' });

test('no SIL credits left: filing SIL is refused and Unpaid Leave / Absent is accepted', () => {
  const store = fixture(2);
  try {
    assert.throws(() => applyLeave(store, worker, day('2026-09-21')), /Not enough Service Incentive Leave \(SIL\) credits: 0 days left.*Unpaid Leave \/ Absent/);
    assert.equal(applyLeave(store, worker, { ...day('2026-09-21'), typeId: 'unpaid' }).status, 'pending');
  } finally { store.close(); }
});

test('pending requests count against the credits left', () => {
  const store = fixture(1);
  try {
    assert.equal(applyLeave(store, worker, day('2026-09-21')).status, 'pending');
    assert.throws(() => applyLeave(store, worker, day('2026-09-22')), /0 days left/);
  } finally { store.close(); }
});
