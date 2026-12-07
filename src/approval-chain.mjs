// Approval chains (Nov 24, 2026; role / workflow spec, Phase 2). A request passes its steps in order, each by the role
// that owns it, and every step is recorded on the request (approvals: step, decision, by, at, note):
//   leave     Supervisor (staffing) → HR (eligibility and balance) → approver (Company Admin / System Administrator)
//   overtime  Supervisor (the work) → HR / approver (hours against attendance)
// A step with nobody to take it (no Supervisor account for the employee's team) is recorded as skipped. One person
// holding several roles completes the steps they own in one action. A Company Admin / System Administrator may decide
// before a waiting Supervisor only with a written reason (recorded as an override). Anyone who owns the current or a
// later step may reject, with a reason. Approved requests are final, as before.
import { AppError } from './service.mjs';
import { ensure as ensureRequests, CATEGORIES as REQUEST_CATEGORIES, STATUS_LABELS as REQUEST_STATUS } from './attendance-requests.mjs';
import { documentSummary } from './documents201.mjs';
import { recentExplanations } from './memo-tracking.mjs';
import { listMemos } from './memos.mjs';
import { HR_TEAM } from './roles.mjs';

export const STEP_LABELS = { supervisor: 'Supervisor', verify: 'HR verification', approve: 'Approval' };
const STEP_ROLES = {
  supervisor: ['dept_manager'],
  verify: ['hr_staff', 'maker', 'hr', 'admin'],
  approve: ['hr', 'admin'],
};
export const CHAINS = { leave: ['supervisor', 'verify', 'approve'], overtime: ['supervisor', 'approve'] };
const OVERRIDERS = ['hr', 'admin'];

// Supervisor logins of an employee's team: enabled Supervisor / Approver accounts linked to someone in the same
// department (company), never the employee themselves.
export function supervisorsFor(store, employeeId) {
  const state = store.read(), employee = state.employees.find(e => e.id === employeeId);
  if (!employee) return [];
  return store.db.prepare("SELECT username, employee_id FROM users WHERE role='dept_manager' AND (disabled IS NULL OR disabled=0) AND employee_id IS NOT NULL").all()
    .filter(u => u.employee_id !== employeeId && state.employees.find(e => e.id === u.employee_id)?.department === employee.department)
    .map(u => u.username);
}
// The next step still open, or null when every step is done.
export function stageOf(kind, record) {
  const done = new Set((record.approvals || []).map(a => a.step));
  return CHAINS[kind].find(s => !done.has(s)) || null;
}
const canTake = (actor, step, record, store) => STEP_ROLES[step].includes(actor.role)
  && (step !== 'supervisor' || supervisorsFor(store, record.employeeId).includes(actor.username));

// Applies a decision; returns { approvals, final: 'approved' | 'rejected' | null, stage }.
export function decide(store, actor, kind, record, { decision, note = '' }) {
  const now = new Date().toISOString(), approvals = [...(record.approvals || [])];
  const steps = CHAINS[kind], open = steps.filter(s => !approvals.some(a => a.step === s));
  if (!open.length) throw new AppError('This request has already passed every approval step.');
  const mine = open.filter(s => canTake(actor, s, record, store));
  if (decision === 'reject') {
    if (!mine.length) throw new AppError(`Waiting for ${STEP_LABELS[open[0]]}: you have no step to decide on this request.`, 403);
    if (note.trim().length < 3) throw new AppError('Give the reason for the rejection.');
    approvals.push({ step: mine[0], decision: 'rejected', by: actor.username, at: now, note: note.trim() });
    return { approvals, final: 'rejected', stage: null };
  }
  for (const step of open) {
    if (canTake(actor, step, record, store)) { approvals.push({ step, decision: step === 'supervisor' ? 'endorsed' : step === 'verify' ? 'verified' : 'approved', by: actor.username, at: now, note: note.trim() }); continue; }
    if (step === 'supervisor') {
      const supervisors = supervisorsFor(store, record.employeeId);
      if (!supervisors.length) { approvals.push({ step, decision: 'skipped', by: 'system', at: now, note: 'No Supervisor account for this team' }); continue; }
      if (OVERRIDERS.includes(actor.role) && mine.some(s => s !== 'supervisor')) {
        if (note.trim().length < 5) throw new AppError(`Waiting for the Supervisor's check (${supervisors.join(', ')}). To decide without it, write the reason in the remarks.`);
        approvals.push({ step, decision: 'overridden', by: actor.username, at: now, note: note.trim() }); continue;
      }
    }
    break;   // the next step belongs to someone else
  }
  if (approvals.length === (record.approvals || []).length) throw new AppError(`Waiting for ${STEP_LABELS[open[0]]}: you have no step to decide on this request.`, 403);
  const stage = stageOf(kind, { approvals });
  return { approvals, final: stage ? null : 'approved', stage };
}
// The step actually waiting: a Supervisor step with no Supervisor account for the team is passed over (it is recorded
// as skipped when the request is decided), so the request waits for the next step instead.
function liveStage(kind, record, store) {
  const stage = stageOf(kind, record);
  if (stage !== 'supervisor' || supervisorsFor(store, record.employeeId).length) return stage;
  return stageOf(kind, { approvals: [...(record.approvals || []), { step: 'supervisor' }] });
}
export const stageLabel = (kind, record) => { const s = record.status === 'pending' ? stageOf(kind, record) : null; return s ? `Waiting for ${STEP_LABELS[s]}` : ''; };

// My approvals: pending requests whose current step this person owns (or, for a Company Admin / System
// Administrator, later steps they may complete), newest first.
export function inbox(store, actor) {
  const state = store.read(), types = new Map(state.leaveTypes.map(t => [t.id, t.name])), names = new Map(state.employees.map(e => [e.id, e.name]));
  const items = [];
  for (const l of state.leaves.filter(x => x.status === 'pending')) {
    const stage = liveStage('leave', l, store); if (!stage) continue;
    const mine = canTake(actor, stage, l, store) || (stage === 'supervisor' && OVERRIDERS.includes(actor.role));
    if (!mine || l.employeeId === actor.employeeId) continue;
    items.push({ kind: 'leave', id: l.id, reference: l.reference || '', employeeId: l.employeeId, employeeName: names.get(l.employeeId) || l.employeeId, what: `${types.get(l.typeId) || l.typeId} · ${l.days} day${l.days === 1 ? '' : 's'}`, dates: l.startDate === l.endDate ? l.startDate : `${l.startDate} to ${l.endDate}`, reason: l.reason || '', stage, stageLabel: STEP_LABELS[stage], ownStep: canTake(actor, stage, l, store), history: l.approvals || [] });
  }
  for (const o of store.db.prepare("SELECT data FROM overtime_requests WHERE status='pending'").all().map(r => JSON.parse(r.data))) {
    const stage = liveStage('overtime', o, store); if (!stage) continue;
    const own = canTake(actor, stage, o, store), mine = own || (stage === 'supervisor' && OVERRIDERS.includes(actor.role));
    if (!mine || o.employeeId === actor.employeeId) continue;
    items.push({ kind: 'overtime', id: o.id, reference: '', employeeId: o.employeeId, employeeName: names.get(o.employeeId) || o.employeeId, what: `Overtime · ${o.hours} h${o.startTime ? ` (${o.startTime}–${o.endTime})` : ''}`, dates: o.date, reason: o.reason || '', stage, stageLabel: STEP_LABELS[stage], ownStep: own, history: o.approvals || [] });
  }
  // Other requests waiting for an HR decision. Each is surfaced here but opened on its own screen through the Review
  // button (item.nav): the decision form and its checks live on that screen, so the inbox never duplicates them.
  const peso = n => '₱' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const enrich = extra => ({ reference: '', reason: '', ownStep: true, history: [], stage: 'approve', ...extra });
  // Time corrections (AR-…) → Attendance → Requests.
  if (['admin', 'hr'].includes(actor.role)) {
    ensureRequests(store);
    for (const r of store.db.prepare("SELECT data FROM attendance_requests WHERE status IN ('pending','review') ORDER BY rowid DESC").all().map(x => JSON.parse(x.data)))
      items.push(enrich({ kind: 'attendance', id: r.id, reference: r.reference || '', employeeId: r.employeeId, employeeName: names.get(r.employeeId) || r.employeeName || r.employeeId, what: `Time correction · ${REQUEST_CATEGORIES[r.category] || r.category}`, dates: r.date, reason: r.reason || '', stageLabel: REQUEST_STATUS[r.status] || 'Pending HR approval', nav: { to: 'requests', ref: r.reference || '' }, history: (r.history || []).map(h => ({ step: 'request', decision: h.action, by: h.by })) }));
  }
  // Loan applications → Employee Loans.
  if (['admin', 'hr', 'payroll'].includes(actor.role))
    for (const a of store.db.prepare("SELECT data FROM loan_applications WHERE status='pending' ORDER BY rowid DESC").all().map(x => JSON.parse(x.data)))
      items.push(enrich({ kind: 'loan', id: a.id, employeeId: a.employeeId, employeeName: names.get(a.employeeId) || a.employeeId, what: `Loan · ${a.type} ${peso(a.amount)}${a.months ? ` (${a.months} mo)` : ''}`, dates: (a.appliedAt || '').slice(0, 10), reason: a.purpose || '', stageLabel: 'Waiting for approval', nav: { to: 'loans' } }));
  // Submitted late explanations waiting for HR → Attendance → Explanations.
  if (['admin', 'hr'].includes(actor.role))
    for (const e of store.db.prepare("SELECT data FROM attendance_explanations WHERE json_extract(data,'$.status')='pending' ORDER BY rowid DESC").all().map(x => JSON.parse(x.data)))
      items.push(enrich({ kind: 'explanation', id: e.id, employeeId: e.employeeId, employeeName: names.get(e.employeeId) || e.employeeId, what: `Late explanation${e.lateMinutes != null ? ` · ${e.lateMinutes} min` : ''}`, dates: e.date, reason: e.reason || e.explanation || '', stageLabel: 'To review', nav: { to: 'explanations' } }));
  // 201 document uploads to review → that employee's 201 file.
  if (HR_TEAM.includes(actor.role)) {
    let toReview;
    try { toReview = documentSummary(store, actor).toReview || []; } catch { toReview = []; }
    for (const r of toReview)
      items.push(enrich({ kind: 'document', id: r.employeeId, employeeId: r.employeeId, employeeName: r.name || names.get(r.employeeId) || r.employeeId, what: `201 documents · ${r.requirements.length} to review`, dates: (r.uploadedAt || []).map(d => String(d).slice(0, 10)).sort().at(-1) || '', reason: r.requirements.join(', '), stageLabel: 'To review', nav: { to: 'employee201', id: r.employeeId, tab: 'requirements' } }));
  }
  // Written explanations employees sent on a memo → Memos.
  if (['admin', 'hr'].includes(actor.role)) {
    let titles;
    try { titles = new Map(listMemos(store, actor).map(x => [x.id, x])); } catch { titles = new Map(); }
    for (const x of recentExplanations(store, new Set(titles.keys()))) {
      const t = titles.get(x.memoId) || {};
      items.push(enrich({ kind: 'memo', id: x.memoId, employeeId: x.employeeIds[0] || '', employeeName: x.employeeIds.map(id => names.get(id) || id).join(', '), what: `Memo explanation${t.reference ? ` · ${t.reference}` : ''}`, dates: (x.dates || []).slice().sort().at(-1) || '', reason: t.title || '', stageLabel: 'Employee explanation', nav: { to: 'memos' } }));
    }
  }
  return items.sort((a, b) => String(b.dates).localeCompare(String(a.dates)));
}

// My approvals summary (Nov 25, 2026): leave and overtime requests on which this person recorded a step.
// Approved = an approving step (endorsed / verified / approved / overridden); Rejected = a rejection.
export function myDecisions(store, actor) {
  const leaves = store.read().leaves || [];
  const overtime = store.db.prepare('SELECT data FROM overtime_requests').all().map(r => JSON.parse(r.data));
  let approved = 0, rejected = 0;
  for (const r of [...leaves, ...overtime]) {
    const mine = (r.approvals || []).filter(a => a.by === actor.username);
    if (mine.some(a => a.decision === 'rejected')) rejected += 1;
    else if (mine.some(a => ['endorsed', 'verified', 'approved', 'overridden'].includes(a.decision))) approved += 1;
  }
  // Attendance correction requests this person approved / rejected (recorded in the request history).
  ensureRequests(store);
  for (const r of store.db.prepare('SELECT data FROM attendance_requests').all().map(x => JSON.parse(x.data))) {
    const mine = (r.history || []).filter(h => h.by === actor.username);
    if (mine.some(h => h.action === 'rejected')) rejected += 1;
    else if (mine.some(h => h.action === 'approved')) approved += 1;
  }
  return { approved, rejected };
}
