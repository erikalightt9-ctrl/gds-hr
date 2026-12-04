import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Store } from '../src/store.mjs';
import { createEmployee, updateEmployee, directory, dashboard, employeeForm, archiveEmployee, readSettings, saveSettings, leaveCredits, saveLeaveCredits } from '../src/hr201.mjs';
import { upload201, reviewDocument, employeeChecklist, documentSummary, document201Content, setNotApplicable } from '../src/documents201.mjs';
import { recordView } from '../src/memo-tracking.mjs';
import { saveMemoDraft, submitMemo, memosForApproval, publishMemo, myMemos, acknowledgeMemo, memoSummary, startRevision, listMemos } from '../src/memos.mjs';
import { saveTraining, assignParticipants, updateParticipant, trainingsForEmployee, participationRows } from '../src/trainings.mjs';
import { saveMySheet, reviewSheet, listSheets } from '../src/datasheets.mjs';
import { completeState } from './helpers.mjs';

// Fictional demonstration people only.
const admin = { id: 'a', username: 'admin', role: 'admin' }, hr = { username: 'hr.manager', role: 'hr' }, staff = { username: 'hr.staff', role: 'hr_staff' };
const PDF = Buffer.from('%PDF-1.4\n% demo\n').toString('base64');
const form = (first, last, extra = {}) => ({
  personal: { firstName: first, lastName: last, birthDate: '1995-03-14', ...extra.personal },
  contact: { workEmail: `${first.toLowerCase()}@example.test`, mobile: '09170000000', ...extra.contact },
  emergency: { name: 'Demo Contact', relationship: 'Sibling', contact: '09170000001' },
  employment: { dateHired: '2026-09-01', department: 'Operations', position: 'Analyst', classification: 'Probationary', ...extra.employment },
});
const localTodayDemo = () => new Date(Date.now() + 8 * 3600e3).toISOString().slice(0, 10);
function fresh() { const store = new Store(':memory:'); const s = completeState(); s.employees = []; store.write(s); return store; }

test('HR adds an employee with an automatic number; it persists after reopening; duplicates are flagged', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'hr201-')), file = path.join(dir, 'hr.sqlite');
  try {
    let store = new Store(file); const s = completeState(); s.employees = []; store.write(s);
    const a = createEmployee(store, staff, form('Ana', 'Demo'));
    assert.equal(a.created.id, 'EMP-2026-0001');
    const b = createEmployee(store, hr, form('Ben', 'Sample'));
    assert.equal(b.created.id, 'EMP-2026-0002');
    const dup = createEmployee(store, hr, form('Ana', 'Demo'));
    assert.equal(dup.created, null); assert.equal(dup.duplicates[0].id, 'EMP-2026-0001');
    assert.throws(() => createEmployee(store, hr, form('Cy', 'Test', { contact: { workEmail: 'not-an-email' } })), /valid email/);
    assert.throws(() => createEmployee(store, { username: 'v', role: 'viewer' }, form('Di', 'Test')), /permission/i);
    store.close();
    store = new Store(file);
    const people = directory(store, hr);
    assert.deepEqual(people.map(p => p.id).sort(), ['EMP-2026-0001', 'EMP-2026-0002']);
    assert.equal(people.find(p => p.id === 'EMP-2026-0001').position, 'Analyst');
    // Changing the displayed number keeps the stable internal id.
    updateEmployee(store, hr, 'EMP-2026-0001', { ...form('Ana', 'Demo'), employeeNumber: 'GDS-0099' });
    assert.equal(directory(store, hr).find(p => p.id === 'EMP-2026-0001').number, 'GDS-0099');
    store.close();
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('uploading and verifying a required document updates completion and the dashboard', () => {
  const store = fresh();
  try {
    const id = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const before = documentSummary(store, hr);
    const list = employeeChecklist(store, hr, id), required = list.requiredCount;
    assert.equal(list.items.find(i => i.requirement.id === 'contract').status, 'Missing');
    // The contract carries salary: HR Staff files it only with the Salary permission (Nov 24, 2026).
    const payStaff = { ...staff, permissions: { salary: true, sensitive: false } };
    assert.throws(() => upload201(store, staff, id, { requirementId: 'contract', name: 'contract.pdf', mime: 'application/pdf', data: PDF }), /restricted/);
    const doc = upload201(store, payStaff, id, { requirementId: 'contract', name: 'contract.pdf', mime: 'application/pdf', data: PDF });
    assert.equal(employeeChecklist(store, hr, id).items.find(i => i.requirement.id === 'contract').status, 'Submitted');
    assert.equal(employeeChecklist(store, hr, id).completeCount, 0, 'unreviewed documents are not complete');
    reviewDocument(store, payStaff, doc.id, { decision: 'Verified' });
    const after = employeeChecklist(store, hr, id);
    assert.equal(after.completeCount, 1); assert.equal(after.percent, Math.round(100 / required));
    assert.equal(documentSummary(store, hr).missingDocuments, before.missingDocuments - 1);
    // Replacing a verified document needs a reason and keeps the old version.
    assert.throws(() => upload201(store, hr, id, { requirementId: 'contract', name: 'v2.pdf', mime: 'application/pdf', data: PDF }), /reason/);
    upload201(store, hr, id, { requirementId: 'contract', name: 'v2.pdf', mime: 'application/pdf', data: PDF, replaceReason: 'Signed copy' });
    const item = employeeChecklist(store, hr, id).items.find(i => i.requirement.id === 'contract');
    assert.equal(item.versions.length, 2); assert.equal(item.status, 'Submitted');
    // Expired documents are not complete.
    assert.throws(() => upload201(store, hr, id, { requirementId: 'valid-id', name: 'id.pdf', mime: 'application/pdf', data: PDF }), /Choose which ID/, 'the ID type is required');
    const idDoc = upload201(store, hr, id, { requirementId: 'valid-id', name: 'id.pdf', mime: 'application/pdf', data: PDF, expiryDate: '2020-01-01', idType: 'Passport' });
    assert.equal(idDoc.idType, 'Passport', 'the ID type is kept with the file');
    assert.equal(idDoc.name, 'Passport ID.pdf', 'the file is named after the chosen ID'); assert.equal(idDoc.originalName, 'id.pdf');
    reviewDocument(store, hr, idDoc.id, { decision: 'Verified' });
    assert.equal(employeeChecklist(store, hr, id).items.find(i => i.requirement.id === 'valid-id').status, 'Expired');
    assert.throws(() => reviewDocument(store, hr, idDoc.id, { decision: 'Rejected' }), /reason/);
    // NBI clearance is kept on file from hiring: a past expiry date never makes it Expired.
    const nbi = upload201(store, hr, id, { requirementId: 'nbi', name: 'nbi.pdf', mime: 'application/pdf', data: PDF, expiryDate: '2018-04-04' });
    reviewDocument(store, hr, nbi.id, { decision: 'Verified' });
    assert.equal(employeeChecklist(store, hr, id).items.find(i => i.requirement.id === 'nbi').status, 'Verified', 'NBI does not expire');
    setNotApplicable(store, hr, id, 'nbi', { notApplicable: true, reason: 'Transferred from affiliate with clearance on file' });
    assert.equal(employeeChecklist(store, hr, id).items.find(i => i.requirement.id === 'nbi').status, 'Not Applicable');
    assert.throws(() => upload201(store, hr, id, { requirementId: 'contract', name: 'x.pdf', mime: 'application/pdf', data: Buffer.from('not a pdf').toString('base64') }), /does not match/);
    const dash = dashboard(store, hr);
    assert.equal(dash.totals.total, 1); assert.equal(dash.totals.newHires, dash.asOf >= '2026-09-01' && dash.asOf <= '2026-10-01' ? 1 : dash.totals.newHires);
  } finally { store.close(); }
});

test('restricted documents and other teams stay private, including direct requests', () => {
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const b = createEmployee(store, hr, form('Ben', 'Other', { employment: { department: 'Finance' } })).created.id;
    assert.throws(() => upload201(store, staff, a, { requirementId: 'medical', name: 'm.pdf', mime: 'application/pdf', data: PDF }), /restricted/i);
    const med = upload201(store, hr, a, { requirementId: 'medical', name: 'm.pdf', mime: 'application/pdf', data: PDF });
    assert.throws(() => document201Content(store, staff, med.id), /restricted/);
    assert.ok(document201Content(store, hr, med.id).content.length);
    assert.equal(employeeChecklist(store, staff, a).items.find(i => i.requirement.id === 'medical').current, null);
    // Department manager linked to Ana (Operations) cannot open Ben (Finance).
    const manager = { username: 'mgr', role: 'dept_manager', employeeId: a };
    assert.deepEqual(directory(store, manager).map(p => p.id), [a]);
    assert.throws(() => employeeForm(store, manager, b), /outside your assigned team/);
    assert.throws(() => document201Content(store, manager, med.id), /permission/i);
    // Employees reach only their own uploads; government numbers are masked for HR Staff.
    const ben = { username: 'ben', role: 'employee', employeeId: b };
    assert.throws(() => document201Content(store, ben, med.id), /restricted/);
    updateEmployee(store, hr, a, { ...form('Ana', 'Demo'), government: { tin: '123-456-789', sss: '', philHealth: '', pagIbig: '' } });
    assert.equal(employeeForm(store, staff, a).form.government.tin, '•••• 789');
    assert.equal(employeeForm(store, hr, a).form.government.tin, '123-456-789');
    archiveEmployee(store, hr, b, { reason: 'Resigned (demo)' });
    assert.equal(directory(store, hr).find(p => p.id === b).status, 'Archived');
    assert.throws(() => archiveEmployee(store, staff, a, { reason: 'test' }), /permission/i);
  } finally { store.close(); }
});

test('an employee data sheet updates the same record only after HR approval', () => {
  const store = fresh();
  try {
    const id = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const me = { username: 'ana', role: 'employee', employeeId: id };
    const fields = { personal: { firstName: 'Ana', lastName: 'Demo', middleName: 'Marie', preferredName: 'Annie' }, contact: { mobile: '09179999999', personalEmail: 'ana.personal@example.test', currentAddress: 'Demo Street 1' }, emergency: { name: 'New Contact', relationship: 'Parent', contact: '09171111111' }, government: { tin: '', sss: '01-2345678-9', philHealth: '', pagIbig: '' } };
    saveMySheet(store, me, fields, false);
    assert.equal(listSheets(store, hr).length, 0, 'drafts are private to the employee');
    const sheet = saveMySheet(store, me, fields, true);
    assert.equal(employeeForm(store, hr, id).form.contact.mobile, '09170000000', 'nothing changes before approval');
    assert.throws(() => reviewSheet(store, staff, sheet.id, { decision: 'approve' }), /permission/i);
    reviewSheet(store, staff, sheet.id, { decision: 'under-review' });
    reviewSheet(store, hr, sheet.id, { decision: 'approve' });
    const after = employeeForm(store, hr, id).form;
    assert.equal(after.contact.mobile, '09179999999'); assert.equal(after.personal.middleName, 'Marie'); assert.equal(after.emergency.name, 'New Contact'); assert.equal(after.government.sss, '01-2345678-9');
    assert.equal(directory(store, hr).length, 1, 'no duplicate employee');
    assert.equal(after.contact.workEmail, 'ana@example.test', 'HR-only fields untouched');
  } finally { store.close(); }
});

test('memos: the HR Maker prepares a Notice to Explain, submits it, the administrator approves and it reaches the employee at once', () => {
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const maker = { username: 'maker.demo', role: 'maker' }, ana = { role: 'employee', username: 'ana', employeeId: a };
    const memo = saveMemoDraft(store, maker, null, { title: 'Demo notice', category: 'Notice to Explain', issueDate: localTodayDemo(), body: 'Fictional notice text.', recipients: { mode: 'employees', employees: [a] }, ackRequired: true, signatory: 'Ms. Demo Signer' });
    assert.throws(() => publishMemo(store, maker, memo.id), /permission/i, 'the maker cannot issue');
    submitMemo(store, maker, memo.id);
    assert.throws(() => submitMemo(store, maker, memo.id), /already waiting/);
    assert.equal(memosForApproval(store).length, 1);
    assert.equal(listMemos(store, admin).find(m => m.id === memo.id).awaitingApproval, true);
    assert.equal(myMemos(store, ana).length, 0, 'not delivered before approval');
    const issued = publishMemo(store, admin, memo.id);
    assert.equal(issued.versions[0].signatory, 'Ms. Demo Signer', 'the chosen name is kept for the From line and signature');
    assert.equal(issued.versions[0].approvedBy, 'admin'); assert.equal(issued.versions[0].preparedBy, 'maker.demo');
    assert.equal(issued.submitted, null); assert.equal(memosForApproval(store).length, 0);
    assert.equal(myMemos(store, ana).length, 1, 'approved = sent to the recipient');
    // Editing a submitted draft withdraws the submission.
    const second = saveMemoDraft(store, maker, null, { title: 'Second demo', category: 'Notice to Explain', issueDate: localTodayDemo(), body: 'Text.', recipients: { mode: 'employees', employees: [a] } });
    submitMemo(store, maker, second.id);
    saveMemoDraft(store, maker, second.id, { title: 'Second demo, changed', category: 'Notice to Explain', issueDate: localTodayDemo(), body: 'Text.', recipients: { mode: 'employees', employees: [a] } });
    assert.equal(memosForApproval(store).length, 0);
  } finally { store.close(); }
});

test('memos reach only their recipients and an acknowledgement clears the pending count', () => {
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const b = createEmployee(store, hr, form('Ben', 'Other', { employment: { department: 'Finance' } })).created.id;
    const memo = saveMemoDraft(store, staff, null, { title: 'Demo policy update', issueDate: '2026-10-01', body: 'Fictional memo text.', recipients: { mode: 'departments', departments: ['Operations'] }, ackRequired: true, ackDeadline: '2026-10-10' });
    assert.equal(myMemos(store, { role: 'employee', username: 'ana', employeeId: a }).length, 0, 'drafts are not delivered');
    assert.throws(() => publishMemo(store, staff, memo.id), /permission/i);
    publishMemo(store, hr, memo.id);
    const ana = { role: 'employee', username: 'ana', employeeId: a }, ben = { role: 'employee', username: 'ben', employeeId: b };
    assert.equal(myMemos(store, ana).length, 1); assert.equal(myMemos(store, ben).length, 0);
    assert.equal(memoSummary(store, hr).pending, 1);
    assert.throws(() => acknowledgeMemo(store, ben, memo.id, 1), /not addressed/);
    assert.throws(() => acknowledgeMemo(store, ana, memo.id, 1), /viewed/, 'acknowledgment only after viewing');
    recordView(store, ana, memo.id, 1);
    acknowledgeMemo(store, ana, memo.id, 1);
    assert.equal(memoSummary(store, hr).pending, 0);
    assert.ok(myMemos(store, ana)[0].acknowledgedAt);
    startRevision(store, hr, memo.id);
    assert.throws(() => publishMemo(store, hr, memo.id), /what changed/);
    assert.throws(() => publishMemo(store, hr, memo.id, { changeNote: 'Clarified section 2' }), /Another HR Manager/, 'the preparer cannot issue');
    publishMemo(store, { username: 'admin2', role: 'admin' }, memo.id, { changeNote: 'Clarified section 2' });
    assert.equal(memoSummary(store, hr).pending, 1, 'a revision needs its own acknowledgement');
    assert.equal(listMemos(store, hr)[0].version, 2);
    // The System Administrator may issue their own revision with a written reason (no second approver available).
    const sysadmin = { username: 'admin2', role: 'admin' };
    startRevision(store, sysadmin, memo.id);
    assert.throws(() => publishMemo(store, sysadmin, memo.id, { changeNote: 'Typo fixed' }), /reason for issuing it without a second approver/);
    assert.throws(() => publishMemo(store, sysadmin, memo.id, { changeNote: 'Typo fixed', selfApproveReason: 'short' }), /second approver/);
    const issued = publishMemo(store, sysadmin, memo.id, { changeNote: 'Typo fixed', selfApproveReason: 'Only administrator login available' });
    assert.equal(issued.versions.at(-1).selfApproved.reason, 'Only administrator login available');
    assert.throws(() => { startRevision(store, hr, memo.id); publishMemo(store, hr, memo.id, { changeNote: 'Again', selfApproveReason: 'HR manager alone today' }); }, /Another HR Manager/, 'only the System Administrator may issue their own memo');
  } finally { store.close(); }
});

test('training assignment, attendance and completion show in the profile and reports', () => {
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const t = saveTraining(store, staff, null, { title: 'Demo safety orientation', date: '2026-09-15', startTime: '09:00', endTime: '11:00', venue: 'Training room', required: true });
    assignParticipants(store, staff, t.id, { employeeIds: [a] });
    const ana = { role: 'employee', username: 'ana', employeeId: a };
    updateParticipant(store, ana, t.id, a, { registration: 'confirmed' });
    assert.throws(() => updateParticipant(store, ana, t.id, a, { completion: 'completed' }), /registration only/);
    assert.throws(() => updateParticipant(store, staff, t.id, a, { completion: 'completed' }), /attendance before/);
    updateParticipant(store, staff, t.id, a, { attendance: 'attended', completion: 'completed' });
    const mine = trainingsForEmployee(store, a)[0];
    assert.equal(mine.registration, 'confirmed'); assert.equal(mine.attendance, 'attended'); assert.equal(mine.completion, 'completed');
    assert.equal(participationRows(store, hr)[0].completion, 'completed');
    assert.throws(() => saveTraining(store, staff, null, { title: 'Bad times', date: '2026-09-15', startTime: '11:00', endTime: '09:00' }), /after the start/);
  } finally { store.close(); }
});

test('settings: only administrators change them; classifications drive the form', () => {
  const store = fresh();
  try {
    const s = readSettings(store);
    assert.throws(() => saveSettings(store, hr, s), /permission/i);
    saveSettings(store, admin, { ...s, classifications: ['Regular', 'Probationary', 'Consultant'], idFormat: { prefix: 'GDS', includeYear: false, digits: 3 } });
    assert.equal(createEmployee(store, hr, form('Ana', 'Demo', { employment: { classification: 'Consultant' } })).created.id, 'GDS-001');
    assert.throws(() => createEmployee(store, hr, form('Ben', 'Demo', { employment: { classification: 'Fixed-Term' } })), /classification/);
  } finally { store.close(); }
});

test('employees see their own profile in the shared layout data, never anyone else’s; their own IDs are shown in full', () => {
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id, b = createEmployee(store, hr, form('Ben', 'Other')).created.id;
    updateEmployee(store, hr, a, { ...form('Ana', 'Demo'), government: { tin: '123-456-789', sss: '', philHealth: '', pagIbig: '' } });
    const ana = { username: 'ana', role: 'employee', employeeId: a };
    const own = employeeForm(store, ana, a);
    assert.equal(own.form.contact.mobile, '09170000000');
    assert.equal(own.form.emergency.name, 'Demo Contact');
    assert.equal(own.form.government.tin, '123-456-789', 'employees see their own numbers in full');
    assert.equal(own.canEdit, false);
    assert.throws(() => employeeForm(store, ana, b), /only open your own/);
  } finally { store.close(); }
});

test('a requirement the employee uploads from their account lands in the HR record and notifies HR', () => {
  const store = fresh();
  try {
    const id = createEmployee(store, hr, form('Lia', 'Demo')).created.id;
    const me = { username: 'lia', role: 'employee', employeeId: id };
    const missing = list => list.items.filter(i => i.requirement.required && ['Missing', 'Rejected', 'Expired'].includes(i.status)).map(i => i.requirement.id);
    assert.ok(missing(employeeChecklist(store, me, id)).includes('nbi'), 'the employee sees what is not yet complied');
    const mine = employeeChecklist(store, me, id).items.map(i => i.requirement.id);
    assert.ok(!mine.includes('contract') && !mine.includes('job-description'), 'company-provided documents are not on the employee list');
    assert.ok(employeeChecklist(store, hr, id).items.some(i => i.requirement.id === 'contract'), 'HR still tracks them');
    upload201(store, me, id, { requirementId: 'nbi', name: 'nbi.pdf', mime: 'application/pdf', data: PDF, expiryDate: '2030-01-01' });
    assert.ok(!missing(employeeChecklist(store, me, id)).includes('nbi'), 'uploading lifts the signal');
    const hrView = employeeChecklist(store, hr, id).items.find(i => i.requirement.id === 'nbi');
    assert.equal(hrView.status, 'Submitted'); assert.equal(hrView.current.uploadedBy, 'lia');
    assert.ok(documentSummary(store, hr).pendingReview >= 1, 'HR bell counts it for review');
    assert.match(store.db.prepare('SELECT message FROM notifications WHERE employee_id IS NULL ORDER BY rowid DESC LIMIT 1').get().message, /uploaded “NBI clearance”/);
  } finally { store.close(); }
});

test('HR types leave credits and leave used before the system in the 201 file; the balance follows', () => {
  const store = fresh();
  try {
    const id = createEmployee(store, hr, form('Lea', 'Demo')).created.id, year = Number(new Date().toISOString().slice(0, 4));
    assert.ok(leaveCredits(store, hr, id, year).types.some(t => t.typeId === 'sil'));
    assert.throws(() => saveLeaveCredits(store, staff, id, { year, items: [] }), /permission/i);
    const after = saveLeaveCredits(store, hr, id, { year, items: [{ typeId: 'sil', eligible: true, manualCredits: 7, usedBefore: 2 }, { typeId: 'vacation', eligible: true, manualCredits: null, usedBefore: 0 }], remarks: 'Encoded from the old leave card' });
    const sil = after.types.find(t => t.typeId === 'sil');
    assert.equal(sil.entitled, 7); assert.equal(sil.usedBefore, 2); assert.equal(sil.available, Math.max(0, 7 + sil.carry - sil.used));
    assert.ok(['sil', 'vacation'].every(x => store.read().employees.find(e => e.id === id).leaveEligibility.includes(x)), 'eligibility saved');
    assert.ok(store.audit().some(a => a.kind === 'profile:leave'), 'audited');
    const cleared = saveLeaveCredits(store, hr, id, { year, items: [{ typeId: 'sil', eligible: true, manualCredits: null, usedBefore: 0 }] }).types.find(t => t.typeId === 'sil');
    assert.equal(cleared.manualCredits, null, 'blank returns to the policy');
  } finally { store.close(); }
});

test('TIN, SSS, PhilHealth and Pag-IBIG are complied by the number on file; no proof file is needed', async () => {
  const { saveProfile } = await import('../src/profiles.mjs');
  const store = fresh();
  try {
    const id = createEmployee(store, hr, form('Nina', 'Demo')).created.id, me = { username: 'nina', role: 'employee', employeeId: id };
    const status = reqId => employeeChecklist(store, me, id).items.find(i => i.requirement.id === reqId);
    assert.equal(status('sss').requirement.name, 'SSS number'); assert.equal(status('sss').status, 'Missing'); assert.ok(status('sss').numberOnly);
    assert.throws(() => upload201(store, me, id, { requirementId: 'sss', name: 'sss.pdf', mime: 'application/pdf', data: PDF }), /no file is needed/);
    saveProfile(store, admin, id, 'government', { sss: '01-2345678-9', tin: '', philHealth: '', pagIbig: '' });
    assert.equal(status('sss').status, 'Verified'); assert.equal(status('tin').status, 'Missing');
    assert.ok(!JSON.stringify(employeeChecklist(store, me, id)).includes('01-2345678-9'), 'the number itself is not exposed in the checklist');
  } finally { store.close(); }
});

test('remittance-only profiles (e.g. the CEO) receive no memos', async () => {
  const { saveProfile } = await import('../src/profiles.mjs');
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const ceo = createEmployee(store, hr, form('Demry', 'Boss')).created.id;
    saveProfile(store, admin, ceo, 'payroll', { status: 'Remittance only' });
    const memo = saveMemoDraft(store, staff, null, { title: 'Everyone memo', issueDate: '2026-10-01', body: 'Fictional memo text.', recipients: { mode: 'all' }, ackRequired: true, ackDeadline: '' });
    publishMemo(store, hr, memo.id);
    assert.equal(myMemos(store, { role: 'employee', username: 'ana', employeeId: a }).length, 1);
    assert.equal(myMemos(store, { role: 'employee', username: 'ceo', employeeId: ceo }).length, 0);
  } finally { store.close(); }
});

test('memo PDF: letterhead letter for HR (draft band before issue) and for the employee it is addressed to only', async () => {
  const { memoPdf } = await import('../src/memo-letter.mjs');
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const b = createEmployee(store, hr, form('Ben', 'Other', { employment: { department: 'Finance' } })).created.id;
    const memo = saveMemoDraft(store, staff, null, { title: 'Demo policy update', issueDate: '2026-10-01', body: 'Fictional memo text.\n'.repeat(120), recipients: { mode: 'departments', departments: ['Operations'] }, ackRequired: true, ackDeadline: '' });
    const draft = memoPdf(store, hr, memo.id);
    assert.match(draft.body.subarray(0, 8).toString('latin1'), /^%PDF-/);
    assert.match(draft.body.toString('latin1'), /DRAFT - NOT ISSUED/);
    assert.throws(() => memoPdf(store, { role: 'employee', username: 'ana', employeeId: a }, memo.id), /not addressed to you/);
    publishMemo(store, hr, memo.id);
    const issued = memoPdf(store, hr, memo.id), text = issued.body.toString('latin1');
    assert.ok(!/DRAFT - NOT ISSUED/.test(text)); assert.match(text, /MEMORANDUM/); assert.match(text, /Demo policy update/);
    assert.match(text, /\/Count [2-9]/, 'a long memo runs over several pages');
    assert.equal(issued.filename, `${listMemos(store, hr)[0].reference}.pdf`);
    assert.ok(memoPdf(store, { role: 'employee', username: 'ana', employeeId: a }, memo.id).body.length > 1000);
    assert.throws(() => memoPdf(store, { role: 'employee', username: 'ben', employeeId: b }, memo.id), /not addressed to you/);
  } finally { store.close(); }
});

test('201 checklist: due dates never before tracking began, waived requirements are complied with a reason, inactive staff not counted', async () => {
  const { checklistFor, TRACKING_FROM } = await import('../src/documents201.mjs');
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const e = store.read().employees.find(x => x.id === a);
    const list = checklistFor(store, hr, e, readSettings(store), '2026-11-20');
    const due = list.items.find(i => i.due)?.due;
    assert.ok(!due || due >= TRACKING_FROM, `due ${due} not before tracking began`);
    const missing = list.items.find(i => i.requirement.required && i.status === 'Missing');
    assert.throws(() => setNotApplicable(store, hr, a, missing.requirement.id, { notApplicable: true, reason: 'x', waive: true }), /waiving/);
    setNotApplicable(store, hr, a, missing.requirement.id, { notApplicable: true, reason: 'Waived by HR manager until Dec 31', waive: true });
    assert.equal(checklistFor(store, hr, store.read().employees.find(x => x.id === a), readSettings(store), '2026-11-20').items.find(i => i.requirement.id === missing.requirement.id).status, 'Waived');
    const before = documentSummary(store, hr).employeesMissing;
    archiveEmployee(store, hr, a, { reason: 'Separated (demo)', endDate: '2026-11-19' });
    assert.ok(documentSummary(store, hr).employeesMissing <= before, 'inactive staff are not counted');
  } finally { store.close(); }
});

test('movements: second-person approval, applied on the effective date; separation starts the clearance', async () => {
  const { requestMovement, decideMovement, clearItem, applyDueMovements } = await import('../src/movements.mjs');
  const store = fresh();
  try {
    const a = createEmployee(store, hr, form('Ana', 'Demo')).created.id;
    const other = { username: 'admin2', role: 'admin' };
    const promo = requestMovement(store, hr, { employeeId: a, type: 'promotion', effectiveDate: '2026-01-01', reason: 'Annual review: promoted to team lead', position: 'Team Lead' });
    assert.throws(() => decideMovement(store, hr, promo.id, { decision: 'approve' }), /second HR Manager/);
    assert.equal(decideMovement(store, other, promo.id, { decision: 'approve' }).status, 'applied');
    assert.equal(employeeForm(store, hr, a).form.employment.position, 'Team Lead');
    const sep = requestMovement(store, hr, { employeeId: a, type: 'separation', effectiveDate: '2099-01-31', reason: 'Resignation letter received and accepted', separationKind: 'Resignation' });
    assert.equal(decideMovement(store, other, sep.id, { decision: 'approve' }).status, 'approved', 'future: waits for its date');
    assert.equal(applyDueMovements(store, new Date('2099-02-01T00:00:00Z')), 1);
    const done = clearItem(store, hr, sep.id, { key: 'assets', status: 'cleared', note: 'ID and laptop returned' });
    assert.equal(done.clearance.find(i => i.key === 'assets').status, 'cleared');
    assert.equal(done.clearanceCompleteAt, null, 'other items still pending');
    assert.equal(store.read().employees.find(x => x.id === a).endDate, '2099-01-31');
  } finally { store.close(); }
});
