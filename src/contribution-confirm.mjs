// Confirming a Government Contributions month (Dec 3, 2026, HR): HR / Admin press Confirmed once the payroll period's
// figures are checked. Each company (employee department) is confirmed on its own (Dec 3, 2026, HR: GDS Capital and
// PDMN are checked separately). The confirmed company's people are kept exactly as shown at that moment, so later
// payroll changes or edits no longer move them; month edits for its employees are refused while it is confirmed.
// Only the System Administrator reopens a confirmed company (reason required; earlier confirmations stay in its
// history). Audited. A confirmation saved before companies were separated (key = month only) counts for the
// companies of the people it holds.
import { z } from 'zod';
import { AppError, permit } from './service.mjs';
import { fullNameOf } from './staff-names.mjs';

const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.');
const COMPANY = z.string().trim().max(120);
const SEP = '|';
const ensure = store => store.db.exec('CREATE TABLE IF NOT EXISTS contribution_confirmations (month TEXT PRIMARY KEY, data TEXT NOT NULL)');
const save = (store, key, rec) => store.db.prepare('INSERT INTO contribution_confirmations VALUES(?,?) ON CONFLICT(month) DO UPDATE SET data=excluded.data').run(key, JSON.stringify(rec));

const ownCompany = (actor, company) => { if (actor?.companies?.length && !actor.companies.includes(company)) throw new AppError('This company is outside your access.', 403); };
// The company of an employee: their department ('' = none).
export const companyOf = (state, employeeId) => state.employees.find(e => e.id === employeeId)?.department || '';

// Every company's confirmation record of a month: Map company -> { company, confirmed, people, excluded, history }.
function records(store, month) {
  ensure(store);
  const rows = store.db.prepare('SELECT month, data FROM contribution_confirmations WHERE month=? OR month LIKE ?').all(month, `${month}${SEP}%`);
  const out = new Map(), state = rows.length ? store.read() : null;
  const legacy = rows.find(r => r.month === month);
  if (legacy) {
    // Older whole-month record: split by the companies of the people it holds.
    const rec = JSON.parse(legacy.data);
    const people = rec.report?.people || [], excluded = rec.report?.excluded || [];
    const companies = new Set([...people, ...excluded].map(p => p.company ?? companyOf(state, p.employeeId)));
    if (!companies.size && rec.history?.length) companies.add('');
    for (const c of companies) {
      const mine = p => (p.company ?? companyOf(state, p.employeeId)) === c;
      out.set(c, { month, company: c, history: rec.history || [], confirmed: rec.confirmed || null, people: rec.confirmed ? people.filter(mine).map(p => ({ ...p, company: c })) : [], excluded: rec.confirmed ? excluded.filter(mine) : [] });
    }
  }
  for (const r of rows) if (r.month !== month) { const rec = JSON.parse(r.data); out.set(rec.company, rec); }
  return out;
}
// Move an older whole-month record into one record per company (done before any confirm / reopen of that month).
function splitLegacy(store, month) {
  const legacy = store.db.prepare('SELECT 1 FROM contribution_confirmations WHERE month=?').get(month);
  if (!legacy) return;
  const parts = records(store, month);
  store.db.prepare('DELETE FROM contribution_confirmations WHERE month=?').run(month);
  for (const [c, rec] of parts) if (!store.db.prepare('SELECT 1 FROM contribution_confirmations WHERE month=?').get(`${month}${SEP}${c}`)) save(store, `${month}${SEP}${c}`, rec);
}

// Confirmed companies of a month: Map company -> record (only those confirmed now).
export function confirmedCompanies(store, month) {
  return new Map([...records(store, month)].filter(([, rec]) => rec.confirmed));
}
// Is this employee's company confirmed for the month?
export function isConfirmedFor(store, month, employeeId) {
  const conf = confirmedCompanies(store, month);
  if (!conf.size) return false;
  return conf.has(companyOf(store.read(), employeeId)) || [...conf.values()].some(rec => rec.people.some(p => p.employeeId === employeeId));
}
// What the page shows: per company, who confirmed and when, and earlier confirmations that were reopened.
export function confirmationInfo(store, month) {
  const name = u => fullNameOf(store, u);
  const companies = {};
  for (const [c, rec] of records(store, month)) {
    companies[c] = {
      confirmed: rec.confirmed ? { at: rec.confirmed.at, by: name(rec.confirmed.by), wasDraft: !!rec.confirmed.wasDraft, employees: rec.people.length } : null,
      history: (rec.history || []).map(h => ({ ...h, by: name(h.by), reopenedBy: name(h.reopenedBy) })),
    };
  }
  return { companies };
}
// compute(month) = the live report (monthlyContributions without confirmations), passed in to avoid an import cycle.
export function confirmMonth(store, actor, input, compute) {
  permit(actor, ['admin', 'hr']);
  const v = z.object({ month: MONTH, company: COMPANY }).strict().parse({ month: input?.month, company: input?.company ?? '' });
  ownCompany(actor, v.company);
  return store.transaction(() => {
    splitLegacy(store, v.month);
    const before = records(store, v.month).get(v.company);
    if (before?.confirmed) throw new AppError(`${v.company || 'This company'} is already confirmed for this month.`, 409);
    const report = compute(v.month);
    if (report.recorded) throw new AppError('This month was recorded from the remittance sheet and cannot be confirmed again.', 409);
    const people = report.people.filter(p => p.company === v.company), excluded = (report.excluded || []).filter(p => p.company === v.company);
    if (!people.length) throw new AppError(`There are no contributions of ${v.company || 'this company'} to confirm for this month.`, 409);
    const rec = { month: v.month, company: v.company, history: before?.history || [], confirmed: { at: new Date().toISOString(), by: actor.username, wasDraft: !!report.draft }, people, excluded };
    save(store, `${v.month}${SEP}${v.company}`, rec);
    const sum = k => Math.round(people.reduce((s, p) => s + (p[k] || 0), 0) * 100) / 100;
    store.log(actor, 'confirm-contribution-month', 'contributions', `${v.month} ${v.company}`.trim(), before ? { confirmed: null } : null, { month: v.month, company: v.company, wasDraft: !!report.draft, employees: people.length, employeeShare: sum('sssEE') + sum('phEE') + sum('piEE'), employerShare: sum('sssER') + sum('phER') + sum('piER') });
    return confirmationInfo(store, v.month);
  });
}
export function reopenMonth(store, actor, input) {
  permit(actor, ['admin']);
  const v = z.object({ month: MONTH, company: COMPANY.default(''), reason: z.string().trim().min(5, 'Give the reason for reopening (5 characters or more).').max(500) }).strict().parse(input || {});
  ownCompany(actor, v.company);
  return store.transaction(() => {
    splitLegacy(store, v.month);
    const rec = records(store, v.month).get(v.company);
    if (!rec?.confirmed) throw new AppError(`${v.company || 'This company'} is not confirmed for this month.`, 409);
    const after = { month: v.month, company: v.company, history: [...(rec.history || []), { ...rec.confirmed, employees: rec.people.length, reopenedAt: new Date().toISOString(), reopenedBy: actor.username, reason: v.reason }], confirmed: null, people: [], excluded: [] };
    save(store, `${v.month}${SEP}${v.company}`, after);
    store.log(actor, 'reopen-contribution-month', 'contributions', `${v.month} ${v.company}`.trim(), { confirmed: rec.confirmed, employees: rec.people.length }, { reason: v.reason });
    return confirmationInfo(store, v.month);
  });
}
