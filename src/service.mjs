import { randomUUID } from 'node:crypto';
import { schemas } from './schema.mjs';
import { calculatePayroll, attendanceMinutes, isRest, leaveBalance, leaveSplit, leaveFraction, ruleOn } from './engine.mjs';
import { markOvertimePaid, unmarkOvertimePaid } from './overtime-carry.mjs';
import { markCaseAdjustments, unmarkCaseAdjustments } from './attendance-cases.mjs';
import { payDateFor, payslipReleased, manilaNow } from './paydays.mjs';

import { decide as decideChain } from './approval-chain.mjs';
import { localToday } from './profiles.mjs';
export class AppError extends Error { constructor(message, status = 400) { super(message); this.status = status; } }
// Leave of this many days or more needs a supporting document (November 2026 policy); shorter leave only when HR asks.
export const PROOF_FROM_DAYS = 2;   // kept for reference only: supporting documents are optional (Nov 11, 2026)
export function permit(actor, roles) { if (!actor || !roles.includes(actor.role)) throw new AppError('You do not have permission for this action.', 403); }
export const entityRoles = { employees: ['admin', 'hr'], attendance: ['admin', 'hr'], leaves: ['admin', 'hr'], leaveTypes: ['admin'], holidays: ['admin', 'hr'], loans: ['admin', 'payroll'], adjustments: ['admin', 'payroll', 'hr'], deductions: ['admin', 'hr'], rules: ['admin', 'hr'] };
function overlaps(a, b, c, d) { return a <= d && b >= c; }
function affectedPeriod(kind, value) {
  if (['attendance', 'holidays', 'adjustments'].includes(kind)) return [value.date, value.date];
  if (kind === 'leaves') return [value.startDate, value.endDate];
  if (kind === 'rules') return [value.effectiveDate, '9999-12-31'];
  return null;
}
function assertUnlocked(state, kind, value) {
  const period = affectedPeriod(kind, value);
  // A day with an open incomplete-attendance case may be corrected after its payroll is posted: the difference is then
  // settled by the next payroll (src/attendance-cases.mjs). Every other posted day stays locked.
  if (kind === 'attendance' && (state.attendanceCases || []).some(c => c.employeeId === value.employeeId && c.date === value.date && c.status === 'open')) return;
  if (period && state.runs.some(r => r.status === 'posted' && overlaps(...period, r.start, r.end) && (!value.employeeId || r.rows.some(row => row.employeeId === value.employeeId)))) throw new AppError('This record affects posted payroll and is locked. Use an approved adjustment in an open cutoff.');
}
function validateBrackets(brackets, name) {
  const sorted = [...brackets].sort((a, b) => a.from - b.from);
  sorted.forEach((b, i) => {
    if ((b.to !== null && b.to <= b.from) || (i && (sorted[i - 1].to === null || b.from < sorted[i - 1].to))) throw new AppError(`${name} brackets overlap or have invalid boundaries.`);
  });
}
// `trusted` is for internal callers (e.g. the 201 form) that have already checked a narrower permission.
export function saveRecord(store, actor, kind, input, { trusted = false, salaryChange = null } = {}) {
  if (!schemas[kind]) throw new AppError('Unknown record type.', 404);
  if (!trusted) permit(actor, entityRoles[kind]);
  const recordInput = { ...input };
  const correctionReason = kind === 'attendance' ? recordInput.correctionReason : undefined;
  if (kind === 'attendance') delete recordInput.correctionReason;
  const value = schemas[kind].parse(recordInput);
  return store.transaction(() => {
    const state = store.read(), previous = state[kind].find(x => x.id === value.id);
    // Salaries change only through an approved salary change (reason, effective date, second approver; salary-changes.mjs).
    if (kind === 'employees' && previous && previous.monthlySalary != null && value.monthlySalary !== previous.monthlySalary && !salaryChange) throw new AppError('A salary is changed through Compensation → Request salary change (reason, effective date and a second approver), not edited directly.');
    if (kind === 'employees' && value.monthlySalary != null && (previous?.monthlySalary ?? null) === null) {
      store.db.exec('CREATE TABLE IF NOT EXISTS salary_changes (id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, status TEXT NOT NULL, data TEXT NOT NULL)');
      const at = new Date().toISOString();
      store.db.prepare('INSERT INTO salary_changes(id,employee_id,status,data) VALUES(?,?,?,?)').run(randomUUID(), value.id, 'initial', JSON.stringify({ employeeId: value.id, employeeName: value.name, before: { monthlySalary: null }, after: { monthlySalary: value.monthlySalary }, effectiveDate: value.startDate || at.slice(0, 10), reason: 'Starting salary entered', status: 'initial', requestedBy: actor.username, requestedAt: at, decidedBy: actor.username, decidedAt: at }));
    }
    if (kind === 'employees' && previous) {
      const personal = store.db.prepare("SELECT data FROM employee_profiles WHERE employee_id=? AND section='personal'").get(value.id);
      if (personal && value.name !== previous.name) throw new AppError('Update the name in Personal Information so all name fields stay synchronized.');
      const employment = store.db.prepare("SELECT data FROM employee_profiles WHERE employee_id=? AND section='employment'").get(value.id);
      if (employment && value.active !== previous.active) {
        const before = JSON.parse(employment.data), after = { ...before, employeeStatus: value.active ? 'Active' : 'Inactive' };
        store.db.prepare("UPDATE employee_profiles SET data=? WHERE employee_id=? AND section='employment'").run(JSON.stringify(after), value.id);
        store.log(actor, 'update', 'profile:employment', value.id, before, after);
      }
    }
    assertUnlocked(state, kind, value); if (previous) assertUnlocked(state, kind, previous);
    if (kind === 'attendance' && previous && value.id.startsWith('clock-') && (value.employeeId !== previous.employeeId || value.date !== previous.date)) throw new AppError('Clock-linked attendance must retain its original employee and work date.');
    const employee = value.employeeId ? state.employees.find(e => e.id === value.employeeId) : null;
    if (value.employeeId && !employee) throw new AppError('Employee ID does not exist.');
    if (employee?.draft) throw new AppError('Complete this draft employee profile before adding attendance, leave, loans or payroll adjustments.');
    if (kind === 'employees' && value.draft && state.runs.some(r => r.rows.some(row => row.employeeId === value.id))) throw new AppError('An employee with posted payroll cannot be changed back to a draft.');
    if (kind === 'employees' && value.leaveEligibility.some(id => !state.leaveTypes.some(t => t.id === id))) throw new AppError('Unknown leave eligibility type.');
    if (kind === 'employees' && previous && state.runs.some(r => r.rows.some(row => row.employeeId === value.id)) && (value.startDate !== previous.startDate || (value.endDate && state.runs.some(r => r.end > value.endDate && r.rows.some(row => row.employeeId === value.id)))) ) throw new AppError('Employment dates cannot rewrite posted payroll.');
    if (kind === 'attendance') {
      if (value.status === 'present') attendanceMinutes(value);
      if (value.date < employee.startDate || (employee.endDate && value.date > employee.endDate)) throw new AppError('Attendance is outside employment dates.');
      if (state.attendance.some(a => a.id !== value.id && a.employeeId === value.employeeId && a.date === value.date)) throw new AppError('Attendance already exists for this employee and date.');
      if (value.status === 'present' && state.leaves.some(l => l.employeeId === value.employeeId && l.status === 'approved' && value.date >= l.startDate && value.date <= l.endDate && !isRest(employee, value.date) && !(l.partialDates || []).includes(value.date))) throw new AppError('Attendance conflicts with approved leave.');   // a half-day leave date keeps its worked half
      if (value.status === 'present') {
        const mins = attendanceMinutes(value);
        for (const a of state.attendance.filter(a => a.employeeId === value.employeeId && a.id !== value.id && a.status === 'present')) {
          if (Math.abs(Date.parse(a.date) - Date.parse(value.date)) > 86400000) continue;
          const old = attendanceMinutes(a);
          if (mins.length && old.length && mins[0] <= old.at(-1) && mins.at(-1) >= old[0]) throw new AppError('This shift overlaps another attendance record.');
        }
      }
    }
    if (kind === 'leaves') {
      const type = state.leaveTypes.find(t => t.id === value.typeId);
      if (!type) throw new AppError('Leave type does not exist.');
      if (!type.approvalRequired && value.status === 'pending') value.status = 'approved';
      const prior = state.leaves.find(l => l.id === value.id);
      if (prior?.status === 'approved' && value.status !== 'approved') throw new AppError('Approved leave is final and cannot be cancelled, rejected or set back to pending.');
      // Supporting documents are optional (Nov 11, 2026): HR may ask for one, but approval never waits for it.
      value.proofStatus = prior?.proofStatus ?? '';
      for (const key of ['proofNote', 'proofReviewedBy', 'proofReviewedAt']) value[key] = prior?.[key] ?? '';
      // HR typing a new reference (e.g. a paper certificate received in person) counts as HR confirming it.
      if (prior && ['required', 'rejected'].includes(prior.proofStatus) && value.documentReference.trim() && value.documentReference !== prior.documentReference) {
        Object.assign(value, { proofStatus: 'verified', proofNote: 'Recorded by HR', proofReviewedBy: actor.username, proofReviewedAt: new Date().toISOString() });
      }
      if (value.startDate < employee.startDate || (employee.endDate && value.endDate > employee.endDate)) throw new AppError('Leave is outside employment dates.');
      const attendanceProfile = (state.employeeProfiles || []).find(p => p.employeeId === employee.id && p.section === 'attendance');
      const split = leaveSplit(employee, attendanceProfile, ruleOn(state, value.startDate), type, value.startDate, value.endDate, value.startTime, value.endTime);
      if (split.invalidDate) throw new AppError(`The leave time on ${split.invalidDate} is outside the work schedule. Check the start and end times.`);
      const scheduled = split.countedDates;
      value.days = split.days; value.partialDates = split.partialDates; // Server-derived from the dates and times.
      if (!scheduled.length) throw new AppError('Choose at least one scheduled leave day.');
      value.countedDates = scheduled; // Server-derived; callers cannot rewrite the counted dates.
      if (!['rejected', 'cancelled'].includes(value.status) && state.leaves.some(l => l.id !== value.id && l.employeeId === value.employeeId && !['rejected', 'cancelled'].includes(l.status) && overlaps(value.startDate, value.endDate, l.startDate, l.endDate))) throw new AppError('Leave dates overlap an existing request.');
      if (value.status === 'approved') {
        if (!value.eligibilityVerified || !employee.leaveEligibility.includes(type.id)) throw new AppError('HR must verify eligibility and enable this leave type in the employee profile.');
        const eligibleOn = new Date(`${employee.startDate}T00:00:00Z`);
        eligibleOn.setUTCMonth(eligibleOn.getUTCMonth() + type.minServiceMonths);
        if (value.startDate < eligibleOn.toISOString().slice(0, 10)) throw new AppError('The minimum service requirement for this leave type has not been met.');
        const without = { ...state, leaves: state.leaves.filter(l => l.id !== value.id) };
        if (type.balanceRequired) {
          const reservation = { ...value, countedDates: [] };   // partialDates kept: a half day reserves 0.5
          without.leaves.push(reservation);
          for (const day of scheduled) {
            const bal = leaveBalance(without, employee, type, day);
            if (bal.available < leaveFraction(value, day)) throw new AppError(`Insufficient leave balance on ${day}: ${bal.available} days available.`);
            reservation.countedDates.push(day);
          }
        }
        // Work recorded on a half-day leave date is the other half of the day; whole leave days cannot have work.
        if (state.attendance.some(a => a.employeeId === value.employeeId && a.status === 'present' && a.date >= value.startDate && a.date <= value.endDate && !isRest(employee, a.date) && !value.partialDates.includes(a.date))) throw new AppError('Leave conflicts with recorded work. For a half day, enter the leave times.');
      }
    }
    if (kind === 'holidays' && state.holidays.some(h => h.id !== value.id && h.date === value.date)) throw new AppError('A holiday classification already exists for that date. Edit the existing record.');
    // A loan used in posted payroll keeps its amounts; only its future schedule (skipped cutoffs, which cutoff it is
    // deducted in) may change, as that never alters a posted deduction.
    const prior = previous && kind === 'loans' ? (schemas.loans.safeParse(previous).data || previous) : previous;   // with the same defaults as `value`
    const differs = k => JSON.stringify(prior[k]) !== JSON.stringify(value[k]);
    const scheduleOnly = prior && Object.keys({ ...prior, ...value }).every(k => ['skipCutoffs', 'deductOn'].includes(k) || !differs(k)) && ['skipCutoffs', 'deductOn'].some(differs);
    if (kind === 'loans' && previous && !scheduleOnly && state.runs.some(r => r.rows.some(row => row.loanDeductions.some(l => l.loanId === value.id)))) throw new AppError('A loan used in posted payroll is immutable. Record a separately authorized adjustment or new loan.');
    if (kind === 'loans' && state.loans.some(l => l.id !== value.id && l.employeeId === value.employeeId && l.reference === value.reference)) throw new AppError('Duplicate employee loan reference.');
    if (kind === 'rules') {
      // Approved rates can be corrected until a posted payroll uses them; after that the version is locked for audit integrity.
      if (previous && state.runs.some(run => run.status === 'posted' && run.ruleId === previous.id)) throw new AppError('This rules version is used by posted payroll and is locked. Create a new version with a later effective date.');
      if (state.rules.some(r => r.id !== value.id && r.approvedBy && r.effectiveDate === value.effectiveDate)) throw new AppError('An approved rules version already uses that effective date.');
      Object.entries(value.contributions).forEach(([name, brackets]) => validateBrackets(brackets, name));
      validateBrackets(value.taxBrackets, 'Tax');
      // An approved version is locked (only the Admin review checkboxes may change); changes need a new version.
      if (previous?.approvedBy) {
        const REVIEW = ['contributionsReviewed', 'calendarReviewedYears', 'updatedAt', 'approvedBy', 'approvedAt'];
        const parsed = schemas.rules.safeParse(previous), was = parsed.success ? parsed.data : previous;
        const changed = Object.keys({ ...was, ...value }).filter(k => !REVIEW.includes(k) && JSON.stringify(was[k]) !== JSON.stringify(value[k]));
        if (changed.length) throw new AppError(`This rules version was approved by ${previous.approvedBy}${previous.approvedAt ? ` on ${previous.approvedAt.slice(0, 10)}` : ''} and is locked. Create a new version with a later effective date to change: ${changed.slice(0, 6).join(', ')}.`);
        if (!value.approvedBy) throw new AppError('An approved rules version cannot be unapproved. Create a new version instead.');
        value.approvedBy = previous.approvedBy; value.approvedAt = previous.approvedAt || '';
      } else { value.approvedBy = value.approvedBy ? actor.username : ''; value.approvedAt = value.approvedBy ? new Date().toISOString() : ''; }
      value.updatedAt = new Date().toISOString();
    }
    if (kind === 'attendance' && (previous || correctionReason !== undefined) && (typeof correctionReason !== 'string' || correctionReason.trim().length < 3 || correctionReason.length > 2000)) throw new AppError('Enter a reason for the attendance correction or approval (3–2,000 characters).');
    state[kind] = [...state[kind].filter(x => x.id !== value.id), value];
    state.version++; store.write(state); store.log(actor, previous ? 'update' : 'create', kind, value.id, previous, value);
    if (kind === 'attendance' && (previous || correctionReason)) {
      const correction = { reason: correctionReason.trim(), correctedBy: actor.username, approver: actor.username, at: new Date().toISOString(), before: previous || null, after: value };
      store.db.prepare('INSERT INTO attendance_corrections VALUES(?,?,?,?)').run(randomUUID(), value.employeeId, value.id, JSON.stringify(correction));
      store.log(actor, 'correction', 'attendance-correction', value.id, previous, { ...value, correction });
      store.notify(value.employeeId, `HR updated attendance for ${value.date}: ${correction.reason}`);
    }
    return value;
  });
}
// Only a profile with no work, pay, document or login history may be removed; others keep their audit trail.
function assertNoEmployeeHistory(store, state, id) {
  const linked = ['attendance', 'leaves', 'loans', 'adjustments'].some(k => state[k].some(x => x.employeeId === id))
    || state.runs.some(r => r.rows.some(row => row.employeeId === id))
    || ['employee_documents', 'clock_events', 'attendance_explanations', 'attendance_corrections'].some(t => store.db.prepare(`SELECT 1 FROM ${t} WHERE employee_id=?`).get(id));
  if (linked) throw new AppError('This employee has attendance, leave, payroll or document history and cannot be deleted. Set Employee status to Resigned or Inactive instead.');
  if (store.db.prepare('SELECT 1 FROM users WHERE employee_id=?').get(id)) throw new AppError('This employee has a portal login and cannot be deleted. Disable the login in Account & access and set Employee status to Inactive instead.');
}
export function deleteRecord(store, actor, kind, id) {
  if (!schemas[kind]) throw new AppError('Unknown record type.', 404);
  permit(actor, entityRoles[kind]);
  return store.transaction(() => {
    const state = store.read(), value = state[kind].find(x => x.id === id);
    if (!value) throw new AppError('Record not found.', 404);
    assertUnlocked(state, kind, value);
    if (kind === 'employees') { assertNoEmployeeHistory(store, state, id); store.db.prepare('DELETE FROM employee_profiles WHERE employee_id=?').run(id); }
    else if (['leaveTypes', 'loans', 'rules', 'attendance'].includes(kind)) throw new AppError('This record type cannot be deleted. Preserve its history and use a documented correction.');
    else if (kind === 'leaves' && value.status === 'approved') throw new AppError('Approved leave is final and cannot be deleted.');
    state[kind] = state[kind].filter(x => x.id !== id); state.version++;
    store.write(state); store.log(actor, 'delete', kind, id, value, null);
  });
}
// Send a finalized payroll's payslips to the employees now (before salary day if needed): each employee gets the
// payslip in My payslips and a notice in their bell. Sending again only re-notifies those not yet told.
export function releasePayslips(store, actor, runId, input = {}) {
  if (!(actor.finance || actor.role === 'admin')) throw new AppError('You do not have permission for this action. The Finance / Releasing Officer or the System Administrator records the salary release.', 403);
  const reference = String(input.reference || '').trim().slice(0, 120), releaseDate = /^\d{4}-\d{2}-\d{2}$/.test(input.date || '') ? input.date : localToday();
  return store.transaction(() => {
    const state = store.read(), run = state.runs.find(r => r.id === runId);
    if (!run) throw new AppError('Payroll not found.', 404);
    if (run.status !== 'posted') throw new AppError('Finalize this payroll first; only final payslips can be sent.');
    if (!run.releasedAt) {
      if (reference.length < 2) throw new AppError('Enter the payment reference of the salary release (e.g. bank batch number).');
      run.releasedAt = new Date().toISOString(); run.releasedBy = actor.username; run.release = { date: releaseDate, reference, by: actor.username, at: run.releasedAt }; state.version++; store.write(state);
    }
    let notified = 0;
    for (const row of run.rows) {
      const key = `payslip-notice:${run.id}:${row.employeeId}`;
      if (store.db.prepare('SELECT value FROM hr_counters WHERE key=?').get(key)) continue;
      store.db.prepare('INSERT INTO hr_counters(key,value) VALUES(?,1)').run(key);
      store.notify(row.employeeId, `Your payslip for ${run.start} to ${run.end} is now available in My payslips.`);
      notified++;
    }
    store.log(actor, 'release-payslips', 'runs', run.id, null, { start: run.start, end: run.end, notified, release: run.release || null });
    return { id: run.id, releasedAt: run.releasedAt, releasedBy: run.releasedBy, employees: run.rows.length, notified };
  });
}
// Record that some employees of a released payroll were not paid in that release (e.g. pay held for final pay).
// The list is kept on the run (withheld); final pay then still pays that cutoff. No notice is sent to the employee.
export function withholdFromRelease(store, actor, runId, input = {}) {
  if (!(actor.finance || actor.role === 'admin')) throw new AppError('You do not have permission for this action. The Finance / Releasing Officer or the System Administrator records the salary release.', 403);
  const ids = [...new Set((Array.isArray(input.employeeIds) ? input.employeeIds : []).map(String))], reason = String(input.reason || '').trim().slice(0, 300);
  if (reason.length < 5) throw new AppError('Give the reason these employees were not paid in this release.');
  return store.transaction(() => {
    const state = store.read(), run = state.runs.find(r => r.id === runId);
    if (!run) throw new AppError('Payroll not found.', 404);
    if (run.status !== 'posted') throw new AppError('Only a finalized payroll can have a salary release.');
    const unknown = ids.filter(id => !run.rows.some(row => row.employeeId === id));
    if (unknown.length) throw new AppError('These employees are not in this payroll: ' + unknown.join(', '));
    const before = structuredClone(run.withheld || []), at = new Date().toISOString();
    run.withheld = ids.map(id => before.find(w => w.employeeId === id) || { employeeId: id, reason, by: actor.username, at });
    state.version++; store.write(state);
    store.log(actor, 'withhold-from-release', 'runs', run.id, { withheld: before }, { withheld: run.withheld, reason });
    return { id: run.id, withheld: run.withheld };
  });
}
// Reverse a posted payroll: the run is kept (status "reversed") for the audit trail, its loan repayments are
// undone so balances and remaining terms return to their pre-posting values, and the cutoff can be posted again.
export function reversePayroll(store, actor, runId, input) {
  permit(actor, ['admin']);
  const reason = String(input?.reason ?? '').trim();
  if (reason.length < 5) throw new AppError('Give a reason for reversing this payroll.');
  return store.transaction(() => {
    const state = store.read(), run = state.runs.find(r => r.id === runId);
    if (!run) throw new AppError('Payroll not found.', 404);
    if (run.status !== 'posted') throw new AppError('Only posted payroll can be reversed.');
    const ids = new Set(run.rows.map(r => r.employeeId));
    if (state.runs.some(r => r.status === 'posted' && r.id !== run.id && r.start > run.end && r.rows.some(row => ids.has(row.employeeId)))) throw new AppError('A later payroll is posted for these employees. Reverse the later payroll first.');
    for (const row of run.rows) for (const d of row.loanDeductions || []) {
      const loan = state.loans.find(l => l.id === d.loanId); if (!loan) continue;
      const before = structuredClone(loan);
      loan.balance = d.previousBalance;
      loan.remainingTerms = d.previousTerms ?? Math.min(loan.terms, loan.remainingTerms + 1);
      if (d.previousInterest !== undefined) loan.interestBalance = d.previousInterest;
      store.log(actor, 'payroll-reversal', 'loans', loan.id, before, loan);
    }
    const wasReleased = payslipReleased(run, manilaNow());
    unmarkOvertimePaid(store, run.id);
    unmarkCaseAdjustments(store, run.id);
    run.status = 'reversed'; run.reversedBy = actor.username; run.reversedAt = new Date().toISOString(); run.reversalReason = reason;
    state.version++; store.write(state);
    // Employees are told only when the payslip was already visible to them (on or after salary day).
    if (wasReleased) for (const row of run.rows) store.notify(row.employeeId, `Your payslip for ${run.start} to ${run.end} was withdrawn for correction.`);
    store.log(actor, 'reverse', 'runs', run.id, null, { start: run.start, end: run.end, reason });
    return run;
  });
}
// HR decision on an employee's leave request. Approval re-runs every leave check (eligibility, balance, overlap,
// posted payroll) through saveRecord; balances are derived from approved leave, so the employee's and HR's views
// always show the same figure and nothing is deducted twice. Cancelling approved leave restores the credits.
export function reviewLeave(store, actor, id, input) {
  permit(actor, ['admin', 'hr', 'hr_staff', 'maker', 'dept_manager']);
  // Approved leave is final (November 2026 policy): it cannot be cancelled or revoked afterwards.
  if (input?.decision === 'cancel') throw new AppError('Approved leave is final and cannot be cancelled.');
  const decision = ['approve', 'reject'].includes(input?.decision) ? input.decision : null, remarks = String(input?.remarks ?? '').trim();
  if (!decision) throw new AppError('Choose approve or reject.');
  if (remarks.length > 1000) throw new AppError('Keep remarks under 1,000 characters.');
  if (decision === 'reject' && remarks.length < 3) throw new AppError('Give the employee a reason for the rejection.');
  const leave = store.read().leaves.find(l => l.id === id);
  if (!leave) throw new AppError('Leave request not found.', 404);
  if (leave.status !== 'pending') throw new AppError(`This request is already ${leave.status}.`);
  // Approval chain (Nov 24, 2026): Supervisor (staffing) → HR verification → approver; see src/approval-chain.mjs.
  const step = decideChain(store, actor, 'leave', leave, { decision, note: remarks });
  if (!step.final) return saveRecord(store, actor, 'leaves', { ...leave, approvals: step.approvals }, { trusted: true });
  const status = step.final;
  return saveRecord(store, actor, 'leaves', { ...leave, approvals: step.approvals, status, hrRemarks: remarks, decidedBy: actor.username, decidedAt: new Date().toISOString(), ...(status === 'approved' ? { eligibilityVerified: true } : {}) }, { trusted: true });
}
// Live payroll: days after today (Manila) are not credited until they arrive (engine state.asOf).
export const manilaToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(now);
export const preview = (store, start, end, pay13th = false, employeeIds = null) => calculatePayroll({ ...store.read(), asOf: manilaToday() }, start, end, pay13th, employeeIds);
export function postPayroll(store, actor, request) {
  // Payroll chain (Nov 24, 2026): Payroll prepares and checks the draft; the Company Admin / System Administrator
  // approves and finalizes it; Finance then records the salary release (releasePayslips) and payslips appear.
  permit(actor, ['admin', 'hr']);
  return store.transaction(() => {
    const state = store.read();
    const existing = state.runs.find(run => run.status === 'posted' && run.fingerprint === request.fingerprint);
    if (existing) return existing; // Idempotent retry after a successful commit.
    const computed = calculatePayroll({ ...state, asOf: manilaToday() }, request.start, request.end, request.pay13th, request.employeeIds);
    if (computed.fingerprint !== request.fingerprint) throw new AppError('Records changed after preview. Recalculate and review payroll.', 409);
    if (computed.blockers.length) throw new AppError(`Resolve payroll blockers before posting: ${computed.blockers.slice(0, 5).join(' ')}`);
    // Employees with attendance items still waiting for HR's payroll decision are held out of this run (listed on it);
    // everyone else is processed. They are posted later, once each item has a documented decision.
    // Audit trail on the run: who approved each HR-approved record (the latest approving change in the audit log).
    const approver = store.db.prepare("SELECT actor, at FROM audit WHERE kind='attendance' AND record_id=? AND after_json LIKE '%\"approved\":true%' ORDER BY at DESC LIMIT 1");
    const withApprovers = row => ({ ...row, attendanceValidation: (row.attendanceValidation || []).map(x => (x.status === 'hr-approved' && x.recordId && x.source === 'record approved by HR' ? (a => (a ? { ...x, by: a.actor, at: a.at } : x))(approver.get(x.recordId)) : x)) });
    const postable = computed.rows.filter(row => !row.held).map(withApprovers);
    if (!postable.length) throw new AppError(`Nothing to post: every employee has attendance items waiting for HR's payroll decision (${computed.reviewItems.length}). Record the decisions in the payroll review list.`);
    const sum = key => Math.round(postable.reduce((total, row) => total + (row[key] || 0), 0) * 100) / 100;
    const heldRows = computed.rows.filter(row => row.held).map(row => ({ employeeId: row.employeeId, employeeName: row.employeeName, items: row.reviewItems }));
    const posting = { ...computed, rows: postable, heldEmployees: heldRows, reviewItems: computed.reviewItems, totals: { ...computed.totals, gross: sum('gross'), deductions: sum('totalDeductions'), net: sum('net'), employer: sum('employerTotal') } };
    const run = { ...posting, id: randomUUID(), status: 'posted', postedBy: actor.username, postedAt: new Date().toISOString(), sources: { employeeProfiles: state.employeeProfiles || [], employees: state.employees, attendance: state.attendance.filter(a => a.date >= request.start && a.date <= request.end), leaves: state.leaves.filter(l => overlaps(l.startDate, l.endDate, request.start, request.end)), rules: state.rules, holidays: state.holidays, loans: structuredClone(state.loans), adjustments: state.adjustments.filter(a => a.date >= request.start && a.date <= request.end), leaveTypes: state.leaveTypes, overtimeRequests: (state.overtimeRequests || []).filter(o => o.date >= request.start && o.date <= request.end) } };
    for (const row of run.rows) for (const deduction of row.loanDeductions) {
      const loan = state.loans.find(l => l.id === deduction.loanId), before = structuredClone(loan);
      loan.balance = deduction.remainingBalance; loan.remainingTerms = deduction.remainingTerms;
      if (deduction.remainingInterest !== undefined) loan.interestBalance = deduction.remainingInterest;
      store.log(actor, 'payroll-deduction', 'loans', loan.id, before, loan);
    }
    state.runs.push(run); state.version++; store.write(state);
    // Overtime this payroll paid is marked Paid. Overtime worked but not filed is not recorded (HR, Nov 25, 2026): no filing, no overtime.
    markOvertimePaid(store, run);
    markCaseAdjustments(store, run);
    const payDate = payDateFor(run.start, run.end);
    for (const row of run.rows) store.notify(row.employeeId, payDate <= new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date()) ? `Your payslip for ${run.start} to ${run.end} is available.` : `Payroll for ${run.start} to ${run.end} is final. Your payslip will be available on salary day, ${payDate}.`);
    store.log(actor, 'post', 'runs', run.id, null, { start: run.start, end: run.end, totals: run.totals, fingerprint: run.fingerprint });
    return run;
  });
}
