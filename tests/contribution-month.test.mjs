import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { completeState, admin } from './helpers.mjs';
import { addContributionEmployee } from '../src/contribution-encode.mjs';
import { monthlyContributions, firstMonthWorkdays } from '../src/contribution-report.mjs';
import { saveMonthEdit } from '../src/contribution-month.mjs';

function fixture() { const store = new Store(':memory:'); store.write(completeState()); return store; }
const setStart = (store, id, startDate) => { const s = store.read(); s.employees = s.employees.map(e => (e.id === id ? { ...e, startDate, restDays: [0] } : e)); store.write(s); };

test('first month: remitted only with 15 or more workdays from the start date, otherwise listed as not included', () => {
  const store = fixture();
  try {
    addContributionEmployee(store, admin, { lastName: 'Bay', firstName: 'Eric', employeeNumber: 'N-1', monthlySalary: 25000, startMonth: '2026-10' });
    assert.equal(firstMonthWorkdays({ startDate: '2026-10-22', restDays: [0] }, '2026-10'), 9, 'Oct 22-31 less Sunday Oct 25');
    assert.equal(firstMonthWorkdays({ startDate: '2026-10-22', restDays: [0] }, '2026-11'), null, 'not the first month');
    setStart(store, 'N-1', '2026-10-22');
    const oct = monthlyContributions(store, '2026-10');
    assert.ok(!oct.people.some(p => p.employeeId === 'N-1'));
    assert.deepEqual(oct.excluded.map(x => [x.employeeId, x.workdays]), [['N-1', 9]]);
    assert.ok(monthlyContributions(store, '2026-11').people.some(p => p.employeeId === 'N-1'), 'remitted from the next month');
    setStart(store, 'N-1', '2026-10-13');   // Oct 13-31: 17 workdays
    assert.ok(monthlyContributions(store, '2026-10').people.some(p => p.employeeId === 'N-1'));
  } finally { store.close(); }
});

test('month edit: any amount of one month (employer share included); blank boxes clear it; HR / Admin only; audited', () => {
  const store = fixture();
  try {
    addContributionEmployee(store, admin, { lastName: 'Cheng', firstName: 'Demry', employeeNumber: 'CEO-1', monthlySalary: 22000, startMonth: '2026-09' });
    const before = monthlyContributions(store, '2026-10').people.find(p => p.employeeId === 'CEO-1');
    saveMonthEdit(store, admin, { employeeId: 'CEO-1', month: '2026-10', values: { sssER: 0, phER: 0, piER: 0, sssEE: 0 }, reason: 'Not yet registered' });
    const p = monthlyContributions(store, '2026-10').people.find(x => x.employeeId === 'CEO-1');
    assert.equal(p.sssER, 0); assert.equal(p.phER, 0); assert.equal(p.piER, 0); assert.equal(p.sssEE, 0);
    assert.equal(p.computed.sssER, before.sssER); assert.equal(p.edited.reason, 'Not yet registered');
    assert.equal(p.deductions, Math.round((p.phEE + p.piEE) * 100) / 100);
    assert.equal(monthlyContributions(store, '2026-11').people.find(x => x.employeeId === 'CEO-1').sssER, before.sssER, 'other months unchanged');
    assert.throws(() => saveMonthEdit(store, { username: 'p', role: 'payroll' }, { employeeId: 'CEO-1', month: '2026-10', values: {} }), /permission/i);
    assert.throws(() => saveMonthEdit(store, admin, { employeeId: 'CEO-1', month: '2026-10', values: { sssER: -1 } }));
    saveMonthEdit(store, admin, { employeeId: 'CEO-1', month: '2026-10', values: {} });
    assert.equal(monthlyContributions(store, '2026-10').people.find(x => x.employeeId === 'CEO-1').sssER, before.sssER, 'back to computed');
    assert.deepEqual(store.audit().filter(a => a.kind === 'contributions').map(a => a.action).slice(0, 2), ['clear-contribution-month', 'edit-contribution-month']);
  } finally { store.close(); }
});

test('confirmed month: each company confirmed on its own, kept as confirmed, edits refused, only the System Administrator reopens (reason), audited', async () => {
  const { confirmContributionMonth } = await import('../src/contribution-report.mjs');
  const { reopenMonth, confirmationInfo } = await import('../src/contribution-confirm.mjs');
  const store = fixture();
  try {
    addContributionEmployee(store, admin, { lastName: 'Cheng', firstName: 'Demry', employeeNumber: 'CEO-1', monthlySalary: 22000, startMonth: '2026-09' });
    const st = store.read(); st.employees = st.employees.map(e => (e.id === 'CEO-1' ? { ...e, department: 'PDMN' } : e)); store.write(st);
    const live = monthlyContributions(store, '2026-10'), ops = live.people.find(p => p.employeeId === 'EMP-001');
    assert.equal(ops.company, 'Operations');
    assert.equal(live.people.find(p => p.employeeId === 'CEO-1').company, 'PDMN');
    assert.throws(() => confirmContributionMonth(store, { username: 'p', role: 'payroll' }, { month: '2026-10', company: 'Operations' }), /permission/i);
    assert.throws(() => confirmContributionMonth(store, { ...admin, companies: ['PDMN'] }, { month: '2026-10', company: 'Operations' }), /outside your access/);
    const info = confirmContributionMonth(store, admin, { month: '2026-10', company: 'Operations' });
    assert.ok(info.companies.Operations.confirmed.at); assert.equal(info.companies.PDMN, undefined);
    assert.throws(() => confirmContributionMonth(store, admin, { month: '2026-10', company: 'Operations' }), /already confirmed/);
    assert.throws(() => confirmContributionMonth(store, admin, { month: '2026-10', company: 'Nobody' }), /no contributions/);
    assert.throws(() => saveMonthEdit(store, admin, { employeeId: 'EMP-001', month: '2026-10', values: { sssER: 0 } }), /confirmed/);
    // The other company is still open: it follows payroll and can be edited.
    saveMonthEdit(store, admin, { employeeId: 'CEO-1', month: '2026-10', values: { phER: 1 } });
    const s = store.read(); s.employees = s.employees.map(e => (e.id === 'EMP-001' ? { ...e, monthlySalary: 60000 } : e)); store.write(s);
    const mixed = monthlyContributions(store, '2026-10');
    assert.deepEqual(mixed.confirmedCompanies, ['Operations']); assert.equal(mixed.confirmed, false);
    assert.deepEqual(mixed.people.find(p => p.employeeId === 'EMP-001'), ops, 'confirmed company kept as confirmed');
    assert.equal(mixed.people.find(p => p.employeeId === 'CEO-1').phER, 1, 'open company follows edits');
    assert.equal(mixed.employer.ph, Math.round((ops.phER + 1) * 100) / 100);
    confirmContributionMonth(store, admin, { month: '2026-10', company: 'PDMN' });
    assert.equal(monthlyContributions(store, '2026-10').confirmed, true);
    assert.throws(() => reopenMonth(store, { username: 'h', role: 'hr' }, { month: '2026-10', company: 'Operations', reason: 'Wrong figures' }), /permission/i);
    assert.throws(() => reopenMonth(store, admin, { month: '2026-10', company: 'Operations', reason: '' }));
    reopenMonth(store, admin, { month: '2026-10', company: 'Operations', reason: 'Wrong figures' });
    const after = confirmationInfo(store, '2026-10');
    assert.equal(after.companies.Operations.confirmed, null); assert.equal(after.companies.Operations.history[0].reason, 'Wrong figures');
    assert.ok(after.companies.PDMN.confirmed, 'reopening one company leaves the other confirmed');
    assert.notDeepEqual(monthlyContributions(store, '2026-10').people.find(p => p.employeeId === 'EMP-001'), ops, 'reopened company follows payroll again');
    const actions = store.db.prepare("SELECT action FROM audit WHERE kind='contributions' ORDER BY rowid").all().map(r => r.action);
    assert.ok(actions.includes('confirm-contribution-month') && actions.includes('reopen-contribution-month'));
  } finally { store.close(); }
});

test('confirmed month saved before companies were separated counts for the companies of its people', async () => {
  const { confirmContributionMonth } = await import('../src/contribution-report.mjs');
  const { confirmationInfo } = await import('../src/contribution-confirm.mjs');
  const store = fixture();
  try {
    const live = monthlyContributions(store, '2026-10');
    // An older whole-month record holding only the Operations employee (no company field on the people).
    store.db.exec('CREATE TABLE IF NOT EXISTS contribution_confirmations (month TEXT PRIMARY KEY, data TEXT NOT NULL)');
    const people = live.people.map(p => Object.fromEntries(Object.entries(p).filter(([k]) => k !== 'company')));
    store.db.prepare('INSERT INTO contribution_confirmations VALUES(?,?)').run('2026-10', JSON.stringify({ month: '2026-10', history: [], confirmed: { at: '2026-12-03T08:18:00Z', by: 'admin', wasDraft: true }, report: { draft: true, people, excluded: [], employer: live.employer, totals: live.totals } }));
    addContributionEmployee(store, admin, { lastName: 'Paj', firstName: 'Mark', employeeNumber: 'P-1', monthlySalary: 20000, startMonth: '2026-09' });
    const st = store.read(); st.employees = st.employees.map(e => (e.id === 'P-1' ? { ...e, department: 'PDMN' } : e)); store.write(st);
    assert.ok(confirmationInfo(store, '2026-10').companies.Operations.confirmed);
    const r = monthlyContributions(store, '2026-10');
    assert.ok(r.people.some(p => p.employeeId === 'P-1'), 'the other company is not frozen by the older record');
    assert.deepEqual(r.confirmedCompanies, ['Operations']);
    assert.throws(() => saveMonthEdit(store, admin, { employeeId: 'EMP-001', month: '2026-10', values: { sssER: 0 } }), /confirmed/);
    confirmContributionMonth(store, admin, { month: '2026-10', company: 'PDMN' });
    const info = confirmationInfo(store, '2026-10');
    assert.ok(info.companies.Operations.confirmed && info.companies.PDMN.confirmed, 'older record split, both confirmed');
    assert.equal(store.db.prepare("SELECT COUNT(*) n FROM contribution_confirmations WHERE month='2026-10'").get().n, 0);
  } finally { store.close(); }
});
