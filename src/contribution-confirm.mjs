// Confirming a Government Contributions month (Dec 3, 2026, HR): HR / Admin press Confirmed once the payroll period's
// figures are checked. The month's report (people, totals, employer share) is kept exactly as shown at that moment, so
// later payroll changes or edits no longer move it; month edits are refused while it is confirmed. Only the System
// Administrator reopens a confirmed month (reason required; earlier confirmations are kept in its history). Audited.
import { z } from 'zod';
import { AppError, permit } from './service.mjs';
import { fullNameOf } from './staff-names.mjs';

const MONTH = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Choose a month.');
const ensure = store => store.db.exec('CREATE TABLE IF NOT EXISTS contribution_confirmations (month TEXT PRIMARY KEY, data TEXT NOT NULL)');
const load = (store, month) => { ensure(store); return JSON.parse(store.db.prepare('SELECT data FROM contribution_confirmations WHERE month=?').get(month)?.data ?? 'null'); };
const save = (store, rec) => store.db.prepare('INSERT INTO contribution_confirmations VALUES(?,?) ON CONFLICT(month) DO UPDATE SET data=excluded.data').run(rec.month, JSON.stringify(rec));

// The confirmed report of a month (null when the month is not confirmed now).
export function confirmedMonth(store, month) {
  const rec = load(store, month);
  return rec?.confirmed ? rec : null;
}
// What the page shows about the month's confirmation (who / when, and earlier confirmations that were reopened).
export function confirmationInfo(store, month) {
  const rec = load(store, month);
  if (!rec) return { confirmed: null, history: [] };
  const name = u => fullNameOf(store, u);
  return {
    confirmed: rec.confirmed ? { at: rec.confirmed.at, by: name(rec.confirmed.by), wasDraft: !!rec.confirmed.wasDraft } : null,
    history: (rec.history || []).map(h => ({ ...h, by: name(h.by), reopenedBy: name(h.reopenedBy) })),
  };
}
// compute(month) = the live report (monthlyContributions without the confirmation), passed in to avoid an import cycle.
export function confirmMonth(store, actor, input, compute) {
  permit(actor, ['admin', 'hr']);
  const month = MONTH.parse(input?.month);
  return store.transaction(() => {
    const before = load(store, month);
    if (before?.confirmed) throw new AppError('This month is already confirmed.', 409);
    const report = compute(month);
    if (report.recorded) throw new AppError('This month was recorded from the remittance sheet and cannot be confirmed again.', 409);
    if (!report.people.length) throw new AppError('There are no contributions to confirm for this month.', 409);
    const { draft, people, excluded, employer, totals } = report;
    const rec = { month, history: before?.history || [], confirmed: { at: new Date().toISOString(), by: actor.username, wasDraft: !!draft }, report: { draft, people, excluded, employer, totals } };
    save(store, rec);
    store.log(actor, 'confirm-contribution-month', 'contributions', month, before ? { confirmed: null } : null, { month, wasDraft: !!draft, employees: people.length, totals, employer });
    return confirmationInfo(store, month);
  });
}
export function reopenMonth(store, actor, input) {
  permit(actor, ['admin']);
  const v = z.object({ month: MONTH, reason: z.string().trim().min(5, 'Give the reason for reopening (5 characters or more).').max(500) }).strict().parse(input || {});
  return store.transaction(() => {
    const rec = load(store, v.month);
    if (!rec?.confirmed) throw new AppError('This month is not confirmed.', 409);
    const after = { month: v.month, history: [...(rec.history || []), { ...rec.confirmed, totals: rec.report.totals, reopenedAt: new Date().toISOString(), reopenedBy: actor.username, reason: v.reason }], confirmed: null, report: null };
    save(store, after);
    store.log(actor, 'reopen-contribution-month', 'contributions', v.month, { confirmed: rec.confirmed, totals: rec.report.totals }, { reason: v.reason });
    return confirmationInfo(store, v.month);
  });
}
