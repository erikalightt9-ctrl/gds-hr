import { createHash } from 'node:crypto';
import { ISSUE_LABELS, DECISIONS } from './validation-inputs.mjs';
import { carryableFilings, carriedAmounts } from './overtime-carry.mjs';
import { date as dateSchema } from './schema.mjs';
import { qualifiesForUnworkedHoliday } from './holiday-rates.mjs';

// Computed amounts an authorized user may override. Loans (balances), contributions (own approval flow) and the
// 13th month (annual ledger) are not overridable here.
export const OVERRIDE_EARNINGS = ['basic', 'regularOT', 'restDay', 'restOT', 'nsd', 'specialHoliday', 'specialOT', 'regularHoliday', 'regularHolidayOT', 'otherHoliday', 'otherOT', 'additional', 'allowance'];
export const OVERRIDE_DEDUCTIONS = ['absence', 'undertime', 'other', 'tax', 'SSS', 'PhilHealth', 'Pag-IBIG', 'sssLoan', 'pagibigLoan', 'salaryDeduction'];
export const OT_BLOCK = 30;   // minutes: overtime is paid in whole blocks
export const round = v => Math.round((v + Number.EPSILON) * 100) / 100;
const dayMs = 86400000;
export function dates(start, end) {
  dateSchema.parse(start); dateSchema.parse(end);
  if (end < start || (Date.parse(end) - Date.parse(start)) / dayMs > 366) throw new Error('Invalid date range (maximum 366 days).');
  const result = [];
  for (let d = Date.parse(start); d <= Date.parse(end); d += dayMs) result.push(new Date(d).toISOString().slice(0, 10));
  return result;
}
export const weekday = date => new Date(`${date}T00:00:00Z`).getUTCDay();
export const isRest = (employee, date) => employee.restDays.includes(weekday(date));
// Scheduled working days in a calendar month (YYYY-MM): every day that is not the employee's rest day, holidays
// included (Nov 2026: 25 with Sunday rest, 26 with Saturday rest). Independent of the rules divisor used for pay.
export function monthWorkdays(employee, month) {
  const [y, m] = month.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let count = 0;
  for (let day = 1; day <= last; day++) if (!employee.restDays.includes(new Date(Date.UTC(y, m - 1, day)).getUTCDay())) count++;
  return count;
}
// Monthly-paid daily rate: the monthly salary ÷ the employee's own scheduled working days in that month (rest days
// excluded, holidays included; Nov 2026: ÷ 25 with Sunday rest, ÷ 26 with Saturday rest). HR decision Nov 20, 2026:
// replaces the fixed rules divisor (26). Recomputed for every month and whenever the rest days change.
export function monthlyDailyRate(employee, date) {
  const days = monthWorkdays(employee, date.slice(0, 7));
  return employee.monthlySalary && days ? employee.monthlySalary / days : 0;
}
// The schedule in force on a date: a weekday override's non-blank fields, else the base profile, else company rules.
export function scheduleOn(employee, profile = {}, date, rule) {
  const override = profile.daySchedules?.find(s => s.day === weekday(date)) || {};
  const start = override.scheduleStart || employee.scheduleStart || '';
  return {
    start,
    end: override.scheduleEnd || (override.scheduleStart ? '' : profile.scheduleEnd || ''),
    hoursPerDay: override.hoursPerDay ?? profile.hoursPerDay ?? rule?.normalHours ?? 8,
    mealBreakMinutes: override.mealBreakMinutes ?? profile.mealBreakMinutes ?? 60,
    arrangement: override.arrangement || profile.arrangement || '',
    // Flexible day: any start time; only the regular hours must be rendered. Never late, and no overtime.
    // Flexible time (whole schedule, Nov 24, 2026; e.g. event staff working to a call time): any start, never late;
    // the regular hours must be worked (undertime if fewer) and overtime counts after them (with an approved filing).
    // It applies on every workday; a day-specific schedule then only gives that day's hours and meal break.
    // A work-from-home 'present' day is never late and has no overtime (Dec 1, 2026, HR), like a flexible day.
    flexible: !!override.flexible || !!override.autoPresent || !!profile.flexibleTime,
    flexibleOT: !override.flexible && !override.autoPresent && !!profile.flexibleTime,
    // Work-from-home day counted present without time in / out (e.g. Saturdays for office staff).
    autoPresent: !!override.autoPresent,
  };
}
// The attendance a work-from-home "present without time in / out" day stands for: the scheduled start plus the regular
// hours (no overtime), approved. Only on a scheduled workday; real attendance or leave always takes precedence.
export function autoPresentRecord(employee, profile, date, rule) {
  const s = scheduleOn(employee, profile || {}, date, rule);
  if (!s.autoPresent || isRest(employee, date)) return null;
  const start = s.start || '09:00', [h, m] = start.split(':').map(Number), endMin = h * 60 + m + Math.round(s.hoursPerDay * 60);
  return { id: `wfh-${employee.id}-${date}`, employeeId: employee.id, date, status: 'present', scheduledIn: start, timeIn: start, timeOut: `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`, endNextDay: endMin >= 1440, breaks: [], approved: true, offsetMinutes: 0, exception: false, explanation: 'Work from home: present without time in / out', holidayEligible: true, autoPresent: true, regularHoursOnly: true };
}
export const leaveDates = (employee, type, start, end) => dates(start, end).filter(d => type.dayBasis === 'calendar' || !isRest(employee, d));
// Leave with times: each counted day is a whole day, or a half day when the leave covers at most 60% of that day's
// scheduled span (e.g. 14:00-18:00 of a 09:00-18:00 day). Blank times mean the whole scheduled day.
// Returns invalidDate when the time on a day falls outside the work schedule.
export function leaveSplit(employee, profile, rule, type, startDate, endDate, startTime = '', endTime = '') {
  const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  const countedDates = leaveDates(employee, type, startDate, endDate), partialDates = [];
  for (const d of countedDates) {
    const s = scheduleOn(employee, profile || {}, d, rule), from0 = mins(s.start || '09:00');
    let to0 = s.end ? mins(s.end) : from0 + Math.round(s.hoursPerDay * 60) + (s.mealBreakMinutes ?? 60);
    if (to0 <= from0) to0 += 1440;
    let end = d === endDate && endTime ? mins(endTime) : to0;
    if (end <= from0 && to0 > 1440) end += 1440;
    const from = Math.max(from0, d === startDate && startTime ? mins(startTime) : from0), to = Math.min(to0, end);
    if (to <= from) return { countedDates, partialDates, days: 0, invalidDate: d };
    if (to - from <= (to0 - from0) * 0.6) partialDates.push(d);
  }
  return { countedDates, partialDates, days: countedDates.length - partialDates.length / 2 };
}
export const leaveFraction = (leave, d) => ((leave.partialDates || []).includes(d) ? 0.5 : 1);
export function classification(state, employee, date) {
  const kind = state.holidays.find(h => h.date === date)?.kind || 'ordinary';
  return kind === 'ordinary' ? (isRest(employee, date) ? 'rest' : 'ordinary') : `${kind}${isRest(employee, date) ? '-rest' : ''}`;
}
// DOLE Handbook 2024: a regular holiday on a rest day is 200% × 130%, a double regular holiday on a rest day
// is 300% × 130%. Overtime on those days multiplies again by premiumOT (30% of the hourly rate on that day).
export function dayRate(kind, r) {
  return ({ ordinary: 1, rest: r.rest, special: r.special, 'special-rest': r.specialRest,
    regular: r.regular, 'regular-rest': r.regular * r.rest, double: r.double,
    'double-rest': r.double * r.rest, other: r.other, 'other-rest': r.other * r.rest })[kind];
}
// Local Manila wall-clock timestamps represented on a UTC axis (Philippines has no DST).
function stamp(value) {
  if (!/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new Error('Use a local timestamp: YYYY-MM-DDTHH:mm.');
  dateSchema.parse(value.slice(0, 10));
  return Date.parse(`${value}:00Z`);
}
export function workMinutes(start, end, breaks = []) {
  const a = stamp(start), b = stamp(end);
  if (b <= a || b - a > dayMs) throw new Error('A shift must last more than zero and no more than 24 hours.');
  const intervals = breaks.map(x => [stamp(x.start), stamp(x.end)]).sort((x, y) => x[0] - y[0]);
  intervals.forEach(([s, e], i) => {
    if (s < a || e > b || e <= s || (i && s < intervals[i - 1][1])) throw new Error('Breaks must be within the shift and must not overlap.');
  });
  const result = [];
  for (let m = a; m < b; m += 60000) if (!intervals.some(([s, e]) => m >= s && m < e)) result.push(m);
  return result;
}
export function nightMinutes(start, end, breaks) {
  return workMinutes(start, end, breaks).filter(m => { const h = new Date(m).getUTCHours(); return h >= 22 || h < 6; }).length;
}
// Lunch is automatic on regular working days: the scheduled day includes the meal break (9 AM - 6 PM = 8 hours + 1-hour
// lunch), so when no break is recorded the scheduled lunch (from 12:00 PM, mealBreakMinutes long, cut to the time in /
// out) is not work time; undertime and overtime are then measured against the schedule as usual. It applies only when
// the meal break is set on the employee's attendance profile (or that weekday's schedule); recorded breaks are used as
// they are; rest days, flexible days (e.g. Saturday: any 4 hours) and records the system builds at exactly the regular
// hours (work-from-home present, an open time in counted to the scheduled end) are not changed.
export const LUNCH_START = '12:00';
export function withScheduledLunch(record, sched, profile, rest = false) {
  const meal = Number(sched?.mealBreakMinutes) || 0;
  const set = profile?.mealBreakMinutes != null || profile?.daySchedules?.some(d => d.day === weekday(record?.date) && d.mealBreakMinutes != null);
  if (!set || rest || record?.regularHoursOnly || !record?.timeIn || !record.timeOut || record.breaks?.length || meal <= 0 || (sched.flexible && !sched.flexibleOT)) return record;
  const hm = v => v.split(':').map(Number).reduce((h, m) => h * 60 + m), fmt = v => `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
  const a = hm(record.timeIn), b = record.endNextDay ? 1440 : hm(record.timeOut);
  const from = sched.flexibleOT ? a + Math.round((Number(sched.hoursPerDay) || 8) * 30) : hm(LUNCH_START);
  if (sched.flexibleOT && (b - a) <= (Number(sched.hoursPerDay) || 8) * 60) return record;   // short day: no lunch taken off
  const s = Math.max(from, a), e = Math.min(from + meal, b, 1439);
  return e > s ? { ...record, breaks: [{ start: `${record.date}T${fmt(s)}`, end: `${record.date}T${fmt(e)}` }] } : record;
}
export function attendanceMinutes(record) {
  const next = new Date(Date.parse(record.date) + dayMs).toISOString().slice(0, 10);
  return workMinutes(`${record.date}T${record.timeIn}`, `${record.endNextDay ? next : record.date}T${record.timeOut}`, record.breaks);
}
// The period an overtime filing covers, as [start, end) minute stamps on the same scale as attendanceMinutes.
// An end at or before the start is on the next day. Filings without times (older records) cover the whole date.
export function overtimeWindow(filing) {
  const startOfDay = Date.parse(`${filing.date}T00:00:00Z`);
  if (!filing.startTime || !filing.endTime) return [startOfDay, startOfDay + dayMs];
  const start = Date.parse(`${filing.date}T${filing.startTime}:00Z`);
  let end = Date.parse(`${filing.date}T${filing.endTime}:00Z`);
  if (end <= start) end += dayMs;
  return [start, end];
}
function earnedEntitlement(e, t, asOf) {
  if (e.draft || !e.startDate) return 0;
  const eligibilityDate = new Date(`${e.startDate}T00:00:00Z`);
  eligibilityDate.setUTCMonth(eligibilityDate.getUTCMonth() + t.minServiceMonths);
  const eligible = eligibilityDate.toISOString().slice(0, 10);
  if (!e.leaveEligibility.includes(t.id) || asOf < eligible) return 0;
  if (t.accrual === 'none') return 0;
  const year = Number(asOf.slice(0, 4));
  const yearStart = `${year}-01-01`;
  const start = eligible > yearStart ? eligible : yearStart;
  if (t.accrual === 'annual') return t.entitledDays;
  const a = new Date(start), b = new Date(asOf);
  const completed = Math.max(0, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth() + (b.getUTCDate() >= a.getUTCDate() ? 1 : 0));
  return round(t.entitledDays * Math.min(12, completed) / 12);
}
// Leave entitlement cycle. Employees hired before 2026 follow the calendar year (Jan 1 - Dec 31). Employees hired in
// 2026 or later follow a 12-month cycle based on their employment anniversary: a cycle runs from one anniversary to the
// day before the next and renews on the anniversary date. Determined from the original hire date, never the current year.
export function leaveCycle(employee, asOf) {
  const year = Number(asOf.slice(0, 4));
  const hireYear = employee.startDate ? Number(employee.startDate.slice(0, 4)) : 0;
  if (!employee.startDate || hireYear < 2026) {
    return { mode: 'calendar', startYear: year, start: `${year}-01-01`, end: `${year}-12-31`, nextRenewal: `${year + 1}-01-01` };
  }
  const mm = Number(employee.startDate.slice(5, 7)) - 1, dd = Number(employee.startDate.slice(8, 10));
  const anniv = y => { const d = new Date(Date.UTC(y, mm, dd)); return d.getUTCMonth() === mm ? d.toISOString().slice(0, 10) : `${y}-02-28`; };  // Feb 29 -> Feb 28 in common years
  let sy = year; if (asOf < anniv(sy)) sy -= 1;
  const nextRenewal = anniv(sy + 1);
  return { mode: 'anniversary', startYear: sy, start: anniv(sy), end: new Date(Date.parse(nextRenewal) - 86400000).toISOString().slice(0, 10), nextRenewal };
}
const prevDay = d => new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);
const addMonths = (d, n) => { const t = new Date(`${d}T00:00:00Z`), day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + n); const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate(); t.setUTCDate(Math.min(day, last)); return t.toISOString().slice(0, 10); };
export function leaveBalance(state, employee, type, asOf) {
  const cycle = leaveCycle(employee, asOf), sy = cycle.startYear;
  const custom = state.employeeProfiles?.find(p => p.employeeId === employee.id && p.section === 'leave');
  // Credits typed in the 201 file are keyed by the cycle's starting year (the calendar year for pre-2026 hires).
  const override = custom?.entitlements.filter(e => e.typeId === type.id && e.annualDays !== null && e.annualDays !== undefined && e.effectiveYear <= sy).sort((a, b) => b.effectiveYear - a.effectiveYear)[0];
  const priorOverride = custom?.entitlements.filter(e => e.typeId === type.id && e.annualDays !== null && e.annualDays !== undefined && e.effectiveYear <= sy - 1).sort((a, b) => b.effectiveYear - a.effectiveYear)[0];
  // Typed in the 201 file for this exact cycle: credits granted (replaces the policy amount) and days used before the system.
  const manual = custom?.entitlements.find(e => e.typeId === type.id && e.effectiveYear === sy);
  const originalType = type;
  if (override) type = { ...type, entitledDays: override.annualDays };
  const approved = state.leaves.filter(l => l.employeeId === employee.id && l.typeId === type.id && l.status === 'approved');
  const counted = l => l.countedDates || leaveDates(employee, type, l.startDate, l.endDate);
  const usedIn = (from, to) => approved.reduce((s, l) => s + counted(l).filter(d => d >= from && d <= to).reduce((n, d) => n + leaveFraction(l, d), 0), 0);
  const prior = leaveCycle(employee, prevDay(cycle.start));
  const priorEntitlement = earnedEntitlement(employee, priorOverride ? { ...originalType, entitledDays: priorOverride.annualDays } : originalType, prior.end);
  const carryEntitled = Math.min(type.carryOverDays, Math.max(0, priorEntitlement - usedIn(prior.start, prior.end)));
  const expiry = prevDay(addMonths(cycle.start, type.expirationMonths));
  const consumedBeforeExpiry = Math.min(carryEntitled, usedIn(cycle.start, expiry < cycle.end ? expiry : cycle.end));
  // Expired, unused carry is removed; carry already consumed must not consume this cycle's grant twice.
  const carry = asOf <= expiry ? carryEntitled : consumedBeforeExpiry;
  const entitled = manual && manual.manualCredits !== null && manual.manualCredits !== undefined ? manual.manualCredits : earnedEntitlement(employee, type, asOf), used = round(usedIn(cycle.start, cycle.end) + (manual?.usedBefore || 0));
  return { entitled, carry, used, usedBefore: manual?.usedBefore || 0, expired: Math.max(0, carryEntitled - carry), available: round(Math.max(0, entitled + carry - used)), cycleMode: cycle.mode, cycleStart: cycle.start, cycleEnd: cycle.end, nextRenewal: cycle.nextRenewal };
}
// Salary encoded by HR for months before the system went live. A month that already has posted payroll for the
// employee is counted from payroll only, so nothing is counted twice.
// Months whose whole period (1st to month end) is covered by posted payroll for the employee.
export function fullyPostedMonths(state, employeeId) {
  const runs = state.runs.filter(r => r.status === 'posted' && r.rows.some(row => row.employeeId === employeeId));
  const months = new Set(runs.map(r => r.start.slice(0, 7))), full = new Set();
  for (const m of months) {
    const end = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
    if (runs.some(r => r.start === `${m}-01`) && runs.some(r => r.end === end && r.start.startsWith(m))) full.add(m);
  }
  return full;
}
export function priorBasicFor(state, employeeId, year) {
  const postedMonths = fullyPostedMonths(state, employeeId);
  const rows = (state.priorEarnings || []).filter(p => p.employeeId === employeeId && p.month.startsWith(`${year}-`) && !postedMonths.has(p.month));
  return { basic: round(rows.reduce((s, p) => s + p.basic, 0)), thirteenthPaid: round(rows.reduce((s, p) => s + (p.thirteenthPaid || 0), 0)), months: rows.map(p => p.month) };
}
export function ruleOn(state, date) {
  return state.rules.filter(r => r.effectiveDate <= date && r.approvedBy).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
}
function matchBracket(brackets, basis, label, blockers) {
  const matches = brackets.filter(b => basis >= b.from && (b.to === null || basis < b.to));
  if (matches.length !== 1) { blockers.push(`${label}: configure exactly one applicable bracket for basis ${round(basis)}.`); return null; }
  return matches[0];
}
function bracketAmount(brackets, basis, label, blockers) {
  const b = matchBracket(brackets, basis, label, blockers);
  return b ? round(b.fixed + Math.max(0, basis - b.excessOver) * b.rate) : 0;
}
// Monthly employee, employer and EC amounts for one contribution, from the bracket or an employee override.
const OVERRIDE_KEYS = { SSS: ['sssEmployee', 'sssEmployer', 'sssEc'], PhilHealth: ['philHealthEmployee', 'philHealthEmployer'], 'Pag-IBIG': ['pagIbigEmployee', 'pagIbigEmployer'] };
const isSet = v => v !== null && v !== undefined;
export function contributionShares(name, brackets, basis, label, blockers, override = {}) {
  const b = matchBracket(brackets, basis, label, blockers), excess = b ? Math.max(0, basis - b.excessOver) : 0;
  const table = b ? { employee: round(b.fixed + excess * b.rate), employer: round((b.employerFixed || 0) + excess * (b.employerRate || 0)), ec: round(b.ec || 0) } : { employee: 0, employer: 0, ec: 0 };
  const [eeKey, erKey, ecKey] = OVERRIDE_KEYS[name];
  const pick = (key, fallback) => (key && isSet(override[key]) ? override[key] : fallback);
  return { employee: pick(eeKey, table.employee), employer: pick(erKey, table.employer), ec: pick(ecKey, table.ec), overridden: [eeKey, erKey, ecKey].some(k => k && isSet(override[k])) };
}
// Whether a company deduction applies to the cutoff [start, end].
export function deductionApplies(d, start, end) {
  if (d.schedule === 'once') return d.startDate >= start && d.startDate <= end;
  if (d.startDate > end || (d.endDate && d.endDate < start)) return false;
  if (d.schedule === 'first-cutoff') return start.endsWith('-01');
  if (d.schedule === 'second-cutoff') return start.endsWith('-16') || (start.endsWith('-01') && end.slice(8) >= '28');
  return true;
}
// The approved per-employee contribution setting in force on a date: the latest effective date on or before it.
export function activeContributionSetting(changes, employeeId, date) {
  return (changes || []).filter(c => c.employeeId === employeeId && c.status === 'approved' && c.effectiveDate <= date)
    .sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate) || b.reviewedAt.localeCompare(a.reviewedAt))[0] || null;
}
const SETTING_SHARE_KEYS = { SSS: ['sssEmployee', 'sssEmployer', 'sssEc'], PhilHealth: ['philHealthEmployee', 'philHealthEmployer'], 'Pag-IBIG': ['pagIbigEmployee', 'pagIbigEmployer'] };
// Hours per premium component. Attendance-based lines take the breakdown hours; a line whose amount was overridden (or
// has no breakdown hours) is converted back: amount / (hourly rate x multiplier), to 2 decimals.
const PREMIUM_KEYS = ['regularOT', 'restDay', 'restOT', 'specialHoliday', 'specialOT', 'regularHoliday', 'regularHolidayOT', 'nsd'];
export function premiumHours(breakdown = [], earnings = {}, overrides = [], hourly = 0, multipliers = {}) {
  const out = {};
  for (const b of breakdown) {
    const c = b.classification, ot = b.overtime;
    const key = c.startsWith('special') ? (ot ? 'specialOT' : 'specialHoliday') : c.startsWith('regular') || c.startsWith('double') ? (ot ? 'regularHolidayOT' : 'regularHoliday') : c === 'rest' ? (ot ? 'restOT' : 'restDay') : c === 'ordinary' && ot ? 'regularOT' : null;
    if (key) out[key] = (out[key] || 0) + b.hours;
    if (b.night) out.nsd = (out.nsd || 0) + b.hours;
  }
  const overridden = new Set(overrides.map(o => o.component));
  for (const key of PREMIUM_KEYS) {
    const amount = earnings[key] || 0, rate = hourly * (multipliers[key] || 0);
    if (!amount) { delete out[key]; continue; }
    if ((overridden.has(key) || !out[key]) && rate) out[key] = amount / rate;
    if (out[key]) out[key] = Math.round(out[key] * 100) / 100;
  }
  return out;
}

// A late of the grace threshold (15 min) or more is deducted in full even when an offset is approved (HR, Nov 23, 2026;
// applied to every date on Dec 3, 2026: LATE_OFFSET_ENDS is empty, so no date keeps the offset). Shorter lates are
// within grace anyway. Payroll (engine) and the overtime check (overtime.mjs) use the same helper.
export const LATE_OFFSET_ENDS = '';
export const usableLateOffset = (date, lateMinutes, graceMinutes, offsetMinutes) => (date >= LATE_OFFSET_ENDS && lateMinutes >= graceMinutes ? 0 : (offsetMinutes || 0));
export function calculatePayroll(state, start, end, pay13th = false, employeeIds = null) {
  const days = dates(start, end);
  if (start.slice(0, 7) !== end.slice(0, 7)) throw new Error('Payroll cutoffs must be within one calendar month.');
  const blockers = [], rules = ruleOn(state, start);
  if (!rules) blockers.push('No approved payroll rules are effective for this cutoff.');
  const r = rules || state.rules[0];
  if (!r) throw new Error('Configure payroll rules first.');
  if (!r.contributionsReviewed) blockers.push('Contribution and tax parameters require Admin review.');
  if (!r.calendarReviewedYears.includes(Number(start.slice(0, 4)))) blockers.push('The holiday calendar for this year requires Admin review in Payroll Rules.');
  if (state.rules.some(v => v.approvedBy && v.effectiveDate > start && v.effectiveDate <= end)) blockers.push('Rules change within this cutoff. Use a cutoff-aligned effective date.');
  const monthEnd = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const validCutoff = r.cutoff === 'monthly' ? start.endsWith('-01') && end === monthEnd : (start.endsWith('-01') && end.endsWith('-15')) || (start.endsWith('-16') && end === monthEnd);
  if (!validCutoff) blockers.push(`Dates do not match the ${r.cutoff} payroll cutoff.`);
  const factor = r.cutoff === 'monthly' ? 1 : 0.5;
  // Live payroll: with state.asOf (today, Manila) set, a day after it with no record is not credited yet — a
  // work-from-home "present without time in" day or a holiday is credited only once the date has arrived.
  const notYet = d => !!state.asOf && d > state.asOf;
  const chosen = employeeIds?.length ? new Set(employeeIds) : null;
  // Attendance validation (src/attendance-validation.mjs): original punches are System Validated, HR-approved records and
  // corrections are used as approved; anything else is a review item that needs HR's payroll decision (never an
  // automatic absence). Employees with undecided items are held out of posting; the others are processed.
  const V = state.validation || {}, sysValid = new Set(V.systemValidated || []), corrValid = new Set(V.correctionValidated || []), pendingCorr = new Set(V.pendingCorrections || []), punchIssues = V.punchIssues || {}, approvedCorr = V.approvedCorrections || {};
  // 'Remittance only' (e.g. the CEO): government contributions are remitted but the employee is not paid through payroll.
  const remittanceOnly = new Set((state.employeeProfiles || []).filter(p => p.section === 'payroll' && p.status === 'Remittance only').map(p => p.employeeId));
  const rows = state.employees.filter(e => (!chosen || chosen.has(e.id)) && !e.draft && !remittanceOnly.has(e.id) && e.startDate && e.startDate <= end && (!e.endDate || e.endDate >= start)).map(e => {
    const prefix = `${e.id} ${e.name}`;
    const reviewItems = [], validation = [];
    const decisionOf = d => (V.payrollDecisions || []).find(x => x.employeeId === e.id && x.date === d) || null;
    const review = (d, issue, detail) => { reviewItems.push({ employeeId: e.id, employeeName: e.name, date: d, issue, issueLabel: ISSUE_LABELS[issue], detail }); validation.push({ date: d, status: 'review', issue, detail }); };
    const payrollProfile = state.employeeProfiles?.find(p => p.employeeId === e.id && p.section === 'payroll');
    const contributionOverride = state.employeeProfiles?.find(p => p.employeeId === e.id && p.section === 'contributions');
    const attendanceProfile = state.employeeProfiles?.find(p => p.employeeId === e.id && p.section === 'attendance');
    const graceMinutes = attendanceProfile?.graceMinutes ?? r.graceMinutes;
    if (payrollProfile?.status === 'Hold') blockers.push(`${prefix}: payroll is on hold. Release the hold before posting.`);
    if (payrollProfile?.frequency && payrollProfile.frequency !== r.cutoff) blockers.push(`${prefix}: employee payroll frequency differs from the approved cutoff rules.`);
    if (state.runs.some(run => run.status === 'posted' && run.start <= end && run.end >= start && run.rows.some(row => row.employeeId === e.id))) blockers.push(`${prefix}: overlaps a posted payroll.`);
    if (state.runs.some(run => run.status === 'posted' && run.start > end && run.rows.some(row => row.employeeId === e.id))) blockers.push(`${prefix}: payroll must be posted chronologically; a later cutoff has already been posted.`);
    // Daily-paid staff earn their daily rate per scheduled workday; absences then deduct whole days.
    const dailyPaid = payrollProfile?.basis === 'daily';
    // Paid per day worked: monthly salary ÷ the month's scheduled working days × days actually worked. A rest day worked is one more
    // day at the plain daily rate (no rest-day premium); a scheduled day not worked is simply not paid (not a blocker).
    const perDayWorked = payrollProfile?.basis === 'days-worked';
    if (dailyPaid && !payrollProfile.dailyRate) blockers.push(`${prefix}: daily-paid employees need a daily rate in their payroll profile.`);
    // Hourly rate follows the employee's own scheduled hours (a 12-hour driver: daily ÷ 12), else the rules divisor.
    const scheduledHours = attendanceProfile?.hoursPerDay || r.hourlyDivisor;
    // Monthly salary: the daily rate is the salary ÷ this employee's scheduled working days in the cutoff's month (rest
    // days excluded; Nov 2026: 25 with Sunday rest, 26 with Saturday rest), not a fixed divisor (HR decision Nov 20, 2026).
    const monthDays = monthWorkdays(e, start.slice(0, 7));
    const daily = payrollProfile?.dailyRate ?? monthlyDailyRate(e, start), hourly = payrollProfile?.hourlyRate ?? daily / scheduledHours;
    // Attendance adjustments (absences, unpaid leave, lateness, undertime) for monthly-paid staff use the same rate.
    // Daily-paid and per-day-worked staff keep their own rate.
    const adjustmentDivisor = dailyPaid || perDayWorked ? null : monthDays;
    const adjDaily = adjustmentDivisor ? e.monthlySalary / adjustmentDivisor : daily, adjHourly = adjDaily / scheduledHours;
    const allScheduled = days.filter(d => !isRest(e, d));
    const employed = days.filter(d => d >= e.startDate && (!e.endDate || d <= e.endDate));
    const scheduled = employed.filter(d => !isRest(e, d));
    // Monthly-paid: the cutoff pays its own scheduled working days (Nov 1-15, 2026: 12 with Sunday rest, 13 with Saturday
    // rest) at the month's daily rate; no fixed half-month of 13 days. A monthly cutoff pays the whole salary.
    const baseline = dailyPaid || perDayWorked ? round(daily * scheduled.length) : factor === 1 ? round(e.monthlySalary * (allScheduled.length ? scheduled.length / allScheduled.length : 0)) : round(adjDaily * scheduled.length);
    const earnings = { basic: baseline, leavePay: 0, regularOT: 0, restDay: 0, restOT: 0, nsd: 0, specialHoliday: 0, specialOT: 0, regularHoliday: 0, regularHolidayOT: 0, otherHoliday: 0, otherOT: 0, allowance: 0, additional: 0, thirteenth: 0 };
    const deductions = { undertime: 0, absence: 0, SSS: 0, PhilHealth: 0, 'Pag-IBIG': 0, tax: 0, loans: 0, sssLoan: 0, pagibigLoan: 0, salaryDeduction: 0, other: 0 };
    const trace = [], late = [], leaveNotes = [], loanDeductions = [], workBreakdown = [];
    let holidayBase = 0, excludedLeave = 0, additionalBasic = 0, daysPresent = 0, leaveDays = 0, paidLeaveDays = 0;
    const presentOrLeave = new Set();   // dates worked or on approved leave (a half day counts once): the HR "days present"
    let lateDaysLost = 0, lateReduction = 0, lateMinutesUnoffset = 0;   // late time lowers credited days, never a separate deduction
    // Credited working time: each worked day's scheduled minutes (its own schedule, unpaid breaks excluded) less the late
    // and undertime minutes not covered by an offset or exception. Undertime lowers it like lateness; it is not a deduction.
    let creditedMinutes = 0, undertimeLost = 0;
    const undertimeLog = [];
    const add = (side, component, amount, formula, source, date, quantity = null, multiplier = null) => {
      const rounded = round(amount);
      side[component] = round(side[component] + rounded);
      trace.push({ component, side: side === earnings ? 'earnings' : 'deductions', amount: rounded, formula, sourceId: source?.id || r.id, sourceKind: source?.sourceKind || (source?.timeIn !== undefined ? 'attendance' : source?.typeId ? 'leaves' : source?.kind ? 'adjustments' : 'rules'), date, quantity, multiplier });
    };
    trace.push({ component: 'basic', side: 'earnings', amount: baseline, formula: dailyPaid || perDayWorked ? `${daily} × ${scheduled.length} scheduled workdays (${dailyPaid ? 'daily-paid' : 'paid per day worked; days not worked are taken off below'})` : factor === 1 ? `${e.monthlySalary} × ${scheduled.length}/${allScheduled.length || 1} scheduled days employed` : `${round(adjDaily)} (${e.monthlySalary} ÷ ${monthDays} working days in the month) × ${scheduled.length} scheduled working days employed in this cutoff`, sourceId: e.id, sourceKind: 'employees', date: start });
    // Manual entry for exactly this cutoff: "replace" skips attendance; "add" pays the typed hours on top of it.
    const manual = (state.payrollInputs || []).find(i => i.employeeId === e.id && i.start === start && i.end === end) || null;
    // Unworked holiday: special / other use the rules rate (0 = no work, no pay). Regular and double use that rate
    // only when the employee qualifies under the DOLE preceding-workday rule. countBase keeps the 13th-month
    // treatment the absent-record path already had; a day with no attendance record stays in basic as before.
    const priceUnworked = (record, d, rest, kind, countBase) => {
      const holiday = kind.replace('-rest', '');
      if (!['special', 'regular', 'double', 'other'].includes(holiday)) return false;
      let paidRate = Number(r[`${holiday}Unworked`]) || 0;
      // No attendance on a special day that is already the employee's rest day does not create a paid day.
      // Company policy (special unworked above 0) keeps a scheduled workday, or a rest day HR marked off.
      if ((holiday === 'special' || holiday === 'other') && rest && !record) paidRate = 0;
      if ((holiday === 'regular' || holiday === 'double') && !qualifiesForUnworkedHoliday(state, e, d, attendanceProfile)) paidRate = 0;
      const coveredBase = rest ? 0 : 1;
      if (paidRate < coveredBase) add(deductions, 'absence', adjDaily * (coveredBase - paidRate), `${round(adjDaily)} × (${coveredBase} salary credit − ${paidRate} unworked policy)`, record, d);
      if (paidRate > coveredBase) add(earnings, holiday === 'special' ? 'specialHoliday' : 'regularHoliday', daily * (paidRate - coveredBase), `${round(daily)} × (${paidRate} unworked policy − ${coveredBase} salary credit)`, record, d);
      if (countBase) holidayBase += daily * Math.min(coveredBase, paidRate);
      return true;
    };
    for (const d of manual?.mode === 'replace' ? [] : employed) {
      // Real time: a time-in with no time out yet counts as a scheduled workday (lateness from the actual time in);
      // it stays flagged until the time out is recorded.
      const openIn = (state.openClockIns || []).find(c => c.employeeId === e.id && c.workDate === d);
      let record = state.attendance.find(a => a.employeeId === e.id && a.date === d);
      // Incomplete-attendance case of the day with HR's documented treatment (src/attendance-cases.mjs).
      const decided = decisionOf(d);
      const dayCase = (state.attendanceCases || []).find(c => c.employeeId === e.id && c.date === d && c.status === 'open' && c.treatment)
        || (decided ? { id: `decision:${e.id}:${d}`, decision: decided, treatment: { mode: ['credit', 'pay-recorded'].includes(decided.mode) ? 'credit' : 'hold', by: decided.by, note: `${DECISIONS[decided.mode]} — ${decided.note}` } } : null);
      const treatmentNote = dayCase ? `HR ${dayCase.decision ? 'payroll decision' : 'treatment'} by ${dayCase.treatment.by} (${dayCase.decision ? DECISIONS[dayCase.decision.mode].toLowerCase() : dayCase.treatment.mode === 'credit' ? 'credited pending verification' : 'held until corrected'}): ${dayCase.treatment.note}` : '';
      const noteDecided = () => { if (dayCase) validation.push({ date: d, status: 'decided', decision: dayCase.decision?.mode || dayCase.treatment.mode, by: dayCase.treatment.by, note: dayCase.treatment.note }); };
      // Work-from-home 'present' day (Dec 1, 2026, HR): a time in / out on it never changes pay. It is paid as the WFH
      // day (regular hours, never late, no undertime or overtime); the actual punches stay on record.
      if ((record ? record.status === 'present' : openIn) && !state.leaves.some(l => l.employeeId === e.id && l.status === 'approved' && l.startDate <= d && l.endDate >= d)) {
        const wfh = autoPresentRecord(e, attendanceProfile, d, r);
        if (wfh) { trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `Work from home on ${d}: time in ${record?.timeIn || openIn.time} recorded; paid as the regular work-from-home day`, sourceKind: 'attendance', sourceId: record?.id || openIn.id, date: d }); record = wfh; }
      }
      if (!record && openIn && dayCase?.treatment.mode === 'hold') noteDecided();
      if (!record && openIn && dayCase?.treatment.mode === 'hold') trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `Time in ${openIn.time} on ${d} with no time out: ${treatmentNote}`, sourceKind: 'attendance-cases', sourceId: dayCase.id, date: d });
      else if (!record && openIn) {
        const sched = scheduleOn(e, attendanceProfile, d, r), [sh, sm] = (sched.start || openIn.time).split(':').map(Number), [ih, im] = openIn.time.split(':').map(Number);
        // Counted to the scheduled end; a time in at or after that end (e.g. a time out pressed as a time in) still makes a
        // valid, flagged day instead of a shift that ends before it starts.
        const endMin = Math.max(sh * 60 + sm + Math.round(sched.hoursPerDay * 60), ih * 60 + im + 1);
        record = { id: `open-${openIn.id}`, employeeId: e.id, date: d, status: 'present', scheduledIn: sched.start || openIn.time, timeIn: openIn.time, timeOut: `${String(Math.floor(endMin / 60) % 24).padStart(2, '0')}:${String(endMin % 60).padStart(2, '0')}`, endNextDay: endMin >= 1440, breaks: [], approved: false, offsetMinutes: 0, exception: false, explanation: '', holidayEligible: true, regularHoursOnly: true };
        if (dayCase) trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `Time in ${openIn.time} on ${d} with no time out: credited as attended (time in verified), no undertime or overtime until corrected; ${treatmentNote}`, sourceKind: 'attendance-cases', sourceId: dayCase.id, date: d });
        else if (manual?.waiveOpenTimeIn) trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `Waived by ${manual.updatedBy}: time in ${openIn.time} on ${d} with no time out counted as a scheduled day`, sourceKind: 'payroll-inputs', sourceId: `${e.id}:${start}`, date: d });
        else review(d, 'missing-punch', `Time in ${openIn.time} with no time out`);
        if (dayCase) noteDecided();
      }
      // Work-from-home day set as present without time in / out, unless on approved leave.
      if (!record && !notYet(d) && !state.leaves.some(l => l.employeeId === e.id && l.status === 'approved' && l.startDate <= d && l.endDate >= d)) record = autoPresentRecord(e, attendanceProfile, d, r);
      const leave = state.leaves.find(l => l.employeeId === e.id && l.status === 'approved' && l.startDate <= d && l.endDate >= d);
      const rest = isRest(e, d), kind = classification(state, e, d);
      const half = leave && !rest && leaveFraction(leave, d) === 0.5;
      let leaveCoverMinutes = 0, leaveShiftStart = '';
      if (half) {
        // Half-day leave: half the day is leave (paid or unpaid by type); the other half follows attendance as usual.
        const type = state.leaveTypes.find(t => t.id === leave.typeId), normal = scheduleOn(e, attendanceProfile, d, r).hoursPerDay;
        leaveDays += 0.5; presentOrLeave.add(d); leaveNotes.push(`${d}: ${type?.name || leave.typeId} (half day${leave.startTime ? ` ${leave.startTime}-${leave.endTime}` : ''})`);
        if (type?.affectsPayroll && !type.paid) add(deductions, 'absence', adjDaily / 2, `${round(adjDaily)} × 0.5 unpaid half-day leave`, leave, d);
        else if (type?.paid) { paidLeaveDays += 0.5; add(earnings, 'basic', -daily / 2, `${round(daily)} × 0.5 day moved to leave pay (already in the half-month)`, leave, d); add(earnings, 'leavePay', daily / 2, `Approved ${type.name} (half day): 0.5 day × ${round(daily)}`, leave, d); }
        else add(earnings, 'basic', 0, `Approved ${type?.name || leave.typeId} (half day); salary already included in cutoff basic`, leave, d);
        if (type?.paid && !type.includedIn13th) excludedLeave += daily / 2;
        leaveCoverMinutes = normal * 30;
        // Morning leave: lateness is measured from the end of the leave.
        if (leave.endTime && leave.startDate === d && (!leave.startTime || leave.startTime <= (record?.scheduledIn || '00:00'))) leaveShiftStart = leave.endTime;
        if (!record) { add(deductions, 'absence', adjDaily / 2, `${round(adjDaily)} × 0.5 day: no attendance for the other half of the day`, null, d); continue; }
      }
      if (leave && !rest && !half) {
        const type = state.leaveTypes.find(t => t.id === leave.typeId);
        leaveDays++; presentOrLeave.add(d); leaveNotes.push(`${d}: ${type?.name || leave.typeId}`);
        if (type?.affectsPayroll && !type.paid) add(deductions, 'absence', adjDaily, `${round(adjDaily)} × 1 unpaid leave day`, leave, d);
        // Paid leave is shown on its own line (Leave pay), taken out of basic pay; the total is unchanged.
        else if (type?.paid) { paidLeaveDays += 1; add(earnings, 'basic', -daily, `${round(daily)} × 1 day moved to leave pay (already in the half-month)`, leave, d); add(earnings, 'leavePay', daily, `Approved ${type.name}: 1 day × ${round(daily)}`, leave, d); }
        else add(earnings, 'basic', 0, `Approved ${type?.name || leave.typeId}; salary already included in cutoff basic`, leave, d);
        if (type?.paid && !type.includedIn13th) excludedLeave += daily;
        if (record?.status === 'present') { if (dayCase) noteDecided(); else review(d, 'conflict', 'Attendance recorded on a day of approved leave (the leave is used)'); }
        continue;
      }
      if (!record) {
        // Company policy (20 Nov 2026) applies before the DOLE floor: an unworked special non-working day with no
        // record stays paid and is not a review item. A regular or double holiday is priced by the preceding-workday
        // rule (100% / 200% when the employee qualifies, otherwise not paid) and does not wait on an eligibility record.
        if (dayCase?.treatment.mode === 'credit' && !rest && !notYet(d)) {
          noteDecided();
          daysPresent++; presentOrLeave.add(d); creditedMinutes += scheduleOn(e, attendanceProfile, d, r).hoursPerDay * 60;
          add(earnings, 'basic', 0, `No time-in / time-out on ${d}: ${treatmentNote}; salary already included in cutoff basic`, { id: dayCase.id, sourceKind: 'attendance-cases' }, d);
          continue;
        }
        const statutoryHoliday = ['regular', 'double'].includes(kind.replace('-rest', ''));
        if (dayCase) { noteDecided(); trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `No time-in / time-out on ${d}: ${treatmentNote}`, sourceKind: 'attendance-cases', sourceId: dayCase.id, date: d }); }
        // No time in and no time out on a scheduled ordinary workday that has passed is flagged absent (shown as not
        // credited); HR confirms the classification before payroll (Nov 24, 2026 workflow): the employee is held until
        // HR records a payroll decision (absent, credit, hold) or the attendance is corrected.
        if (!dayCase && !perDayWorked && !rest && kind === 'ordinary' && !notYet(d) && d !== state.asOf) review(d, 'missing-punch', 'No time in / time out: flagged absent, HR to confirm');
        if (!rest && kind === 'ordinary' && !notYet(d) && (dayCase || d !== state.asOf)) add(deductions, 'absence', adjDaily, `${round(adjDaily)} × 1 day ${dayCase ? `with no attendance record (not credited: ${treatmentNote})` : perDayWorked ? 'with no attendance record (not credited)' : `absent: no time in / time out on ${d}`}`, null, d);
        else if (!rest && (notYet(d) || (d === state.asOf && kind === 'ordinary'))) add(deductions, 'absence', adjDaily, `${round(adjDaily)} × 1 day not yet reached (credited once the day arrives and is recorded)`, null, d);
        else if (statutoryHoliday && !notYet(d)) priceUnworked(null, d, rest, kind, false);
        continue;
      }
      // Unapproved attendance is still counted (real time) but must be approved before the payroll is final.
      if (!String(record.id).startsWith('open-')) {
        const key = `${e.id}|${d}`;
        let issue = null, detail = '';
        if (pendingCorr.has(key)) { issue = 'pending-correction'; detail = 'A time correction request for this day is waiting for HR'; }
        else if (record.approved || corrValid.has(record.id)) validation.push({ date: d, status: 'hr-approved', source: approvedCorr[key] ? `time correction ${approvedCorr[key].reference} approved by ${approvedCorr[key].by}` : String(record.id).startsWith('wfh-') ? 'work-from-home schedule set by HR' : 'record approved by HR', recordId: record.id });
        else if (sysValid.has(record.id)) validation.push({ date: d, status: 'system-validated', source: 'original TimeHub time in and time out', recordId: record.id });
        else if (record.status === 'present' && (!record.timeIn || !record.timeOut)) { issue = 'missing-punch'; detail = record.timeIn ? `Time in ${record.timeIn} with no time out` : `Time out ${record.timeOut || '—'} with no time in`; }
        else if (String(record.id).startsWith('clock-')) { issue = 'conflict'; detail = punchIssues[record.id] || 'The record differs from the time in / out punches'; }
        else { issue = 'manual-entry'; detail = 'Entered or imported without HR approval'; }
        if (issue && !dayCase) review(d, issue, detail);
        else if (issue) {
          noteDecided();
          if (dayCase.treatment.mode === 'hold') {
            if (!rest) add(deductions, 'absence', adjDaily, `${round(adjDaily)} × 1 day not credited — ${ISSUE_LABELS[issue]} on ${d}: ${treatmentNote}`, record, d);
            else trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `${ISSUE_LABELS[issue]} on ${d} (rest day) not paid: ${treatmentNote}`, sourceKind: 'attendance', date: d });
            continue;
          }
          trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `${ISSUE_LABELS[issue]} on ${d}: ${treatmentNote}`, sourceKind: 'attendance', date: d });
        }
      }
      if (record.status !== 'present') {
        if (record.status === 'official-business') { add(earnings, 'basic', 0, 'Approved official business; salary already included in cutoff basic', record, d); continue; }
        if (record.status === 'rest-day-swap') { add(earnings, 'basic', 0, `Rest-day swap (${record.explanation}); salary already included in cutoff basic`, record, d); continue; }
        // Offset: the day is not worked because the hours were worked on another day; paid, not absent.
        if (record.status === 'offset') { daysPresent++; presentOrLeave.add(d); creditedMinutes += scheduleOn(e, attendanceProfile, d, r).hoursPerDay * 60; add(earnings, 'basic', 0, `Offset (${record.explanation}); salary already included in cutoff basic`, record, d); continue; }
        if (!priceUnworked(record, d, rest, kind, true) && !rest) add(deductions, 'absence', adjDaily, `${round(adjDaily)} × 1 absent day`, record, d);
        continue;
      }
      daysPresent++; presentOrLeave.add(d);
      if (perDayWorked && rest) add(earnings, 'basic', daily, `Rest day worked: 1 day × ${daily} (paid per day worked, no rest-day premium)`, record, d);
      const daySched = scheduleOn(e, attendanceProfile, d, r), normalHours = daySched.hoursPerDay, flexible = daySched.flexible;
      const startMinute = stamp(`${d}T${record.timeIn}`), scheduledMinute = flexible ? startMinute : stamp(`${d}T${leaveShiftStart || record.scheduledIn}`);
      // Company policy option: time before the scheduled start is not paid, so overtime only accrues after the scheduled end.
      const worked = attendanceMinutes(withScheduledLunch(record, daySched, attendanceProfile, rest));
      const minutes = attendanceProfile?.paidFrom === 'schedule' && !rest ? worked.filter(m => m >= scheduledMinute) : worked;
      const lateMinutes = rest ? 0 : Math.max(0, (startMinute - scheduledMinute) / 60000);
      // Lateness rules (November 2026): under the grace threshold (15 minutes) nothing is lost. From the threshold on,
      // the whole late time counts less the approved offset (the threshold applies to the original lateness: 30 min late
      // with a 20 min offset loses 10). Staying after the scheduled end is not an offset unless HR approves it.
      // HR may also waive late time for a whole cutoff (manual entry); the minutes stay on record.
      const withinGrace = lateMinutes > 0 && lateMinutes < graceMinutes;
      // A late of the threshold (15 min) or more is deducted in full even when an offset is approved (every date, HR
      // Dec 3, 2026); the offset neither cancels it nor moves the start of overtime. Approved exceptions and the cutoff's
      // waive-late switch work as before.
      const lateOffset = usableLateOffset(d, lateMinutes, graceMinutes, record.offsetMinutes);
      const workedAfter = Math.max(0, Math.min(lateMinutes, minutes.length + lateMinutes + leaveCoverMinutes - normalHours * 60));   // shown to HR only
      // Whole day after N hours worked (attendance profile fullDayHours, e.g. 8 for drivers; Dec 1, 2026, HR): no
      // undertime that day (late still counts; HR, Dec 1, 2026). Not on a half-day leave day or a rest day.
      const fullDayHours = Number(attendanceProfile?.fullDayHours) || 0, wholeDay = fullDayHours > 0 && !rest && !half && minutes.length >= fullDayHours * 60;
      if (wholeDay && minutes.length + lateMinutes < normalHours * 60) trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `${round(minutes.length / 60)} h worked on ${d} (at least ${fullDayHours} h): no undertime (late still counts)`, sourceKind: 'attendance', sourceId: record.id, date: d });
      const deductibleMinutes = record.exception || manual?.waiveLate || withinGrace ? 0 : Math.max(0, lateMinutes - lateOffset);
      // Unoffset late time is converted to a fraction of the scheduled day and taken off the days credited for pay.
      const dayMinutes = normalHours * 60, lostDay = r.deductLate ? deductibleMinutes / dayMinutes : 0, deduction = round(lostDay * adjDaily);
      late.push({ date: d, scheduledTime: record.scheduledIn, actualTime: record.timeIn, lateMinutes, approvedOffset: record.offsetMinutes, withinGrace, workedOffset: 0, workedAfter, validExplanation: record.exception, explanation: record.explanation, deductibleMinutes: r.deductLate ? deductibleMinutes : 0, dayFraction: Math.round(lostDay * 10000) / 10000, deduction, sourceId: record.id });
      if (deduction) {
        lateDaysLost += lostDay; lateReduction += deduction; lateMinutesUnoffset += deductibleMinutes;
        add(earnings, 'basic', -deduction, `Late ${deductibleMinutes} min not offset ÷ ${dayMinutes} min day = ${Math.round(lostDay * 10000) / 10000} day × ${round(adjDaily)} (days credited reduced)`, record, d);
      }
      // An approved offset covers late time first; what is left of it covers undertime (e.g. leaving at 5 PM on a 9-6 day).
      const offsetLeft = Math.max(0, (record.offsetMinutes || 0) - lateMinutes);
      const under = rest || wholeDay || record.exception ? 0 : Math.max(0, normalHours * 60 - minutes.length - lateMinutes - leaveCoverMinutes - offsetLeft);
      const underLost = r.deductUndertime && under && !manual?.waiveUndertime ? under : 0;
      // A weekday may price missing time with its own hours ("Hours used to price missing time", e.g. 4 on a Saturday
      // 4-hour day = 1/4 of the daily rate per hour); blank = the employee's base hours per day.
      const priceHours = attendanceProfile?.daySchedules?.find(s => s.day === weekday(d))?.priceHours, dayHourly = priceHours ? adjDaily / priceHours : adjHourly;
      if (underLost) { add(deductions, 'undertime', under / 60 * dayHourly, `Undertime ${under} min not covered ÷ 60 × ${round(dayHourly)}${priceHours ? ` (daily rate ÷ ${priceHours} h)` : ''}`, record, d); undertimeLost += under; undertimeLog.push({ date: d, minutes: under, amount: round(under / 60 * dayHourly) }); }
      creditedMinutes += Math.max(0, normalHours * 60 - (deduction ? deductibleMinutes : 0) - underLost);
      const groups = new Map();
      // Policy "separate" (the default): time after the schedule is overtime only up to the hours the employee filed
      // and HR approved; clocking out late without a filing is not paid. A pending filing blocks posting.
      const separateOT = (r.overtimeApproval || 'separate') === 'separate', filings = (state.overtimeRequests || []).filter(o => o.employeeId === e.id && o.date === d);
      const approvedFilings = filings.filter(o => o.status === 'approved'), gatedOT = separateOT && e.coveredOT;
      const approvedOTMinutes = approvedFilings.reduce((s, o) => s + Math.round(o.approvedHours * 60), 0);
      // Pending overtime does not hold the payroll (Nov 20, 2026): it is carried over and paid by the next payroll once approved.
      if (gatedOT && filings.some(o => o.status === 'pending')) trace.push({ component: 'regularOT', side: 'earnings', amount: 0, formula: `Overtime filed for ${d} is pending HR approval: not paid in this cutoff; carried over to the next payroll once approved`, sourceKind: 'overtime', sourceId: filings.find(o => o.status === 'pending').id, date: d });
      let unfiledMinutes = 0, belowBlock = 0, paidOT = 0, regularCounted = 0;
      // A minute after the schedule is approved overtime when it falls inside an approved filing's period (each filing
      // pays at most its approved hours, unpaid breaks already excluded); older filings without times use their hours
      // from the end of the schedule. Without the approval policy every minute after the schedule counts.
      const windows = approvedFilings.filter(o => o.startTime).map(o => ({ range: overtimeWindow(o), budget: Math.round(o.approvedHours * 60) }));
      let untimedBudget = approvedFilings.filter(o => !o.startTime).reduce((s, o) => s + Math.round(o.approvedHours * 60), 0);
      // Overtime is the time after the SCHEDULED time out (HR decision Nov 20, 2026: "from the scheduled Out to the actual
      // Out"), also after a late start; late time is handled by the lateness rules above. Minutes that make up late time
      // under an approved offset are not overtime. A rest day has no scheduled out: overtime there is the time worked
      // beyond the regular hours, as before.
      const hm = t => { const [hh, mm] = String(t || '').split(':').map(Number); return hh * 60 + (mm || 0); };
      const schedStart = hm(record.scheduledIn || daySched.start || '09:00');
      // Only a schedule with a time out on file has a scheduled out; otherwise overtime follows the hours worked, as before.
      let schedEnd = daySched.end ? hm(daySched.end) : null;
      if (schedEnd !== null && schedEnd <= schedStart) schedEnd += 1440;
      const otFrom = rest || flexible || record.regularHoursOnly || schedEnd === null ? null : stamp(`${d}T00:00`) + (schedEnd + Math.min(lateOffset, lateMinutes)) * 60000;
      const isOT = (m, index) => (!flexible || daySched.flexibleOT) && (otFrom === null ? index >= normalHours * 60 : m >= otFrom);
      const eligible = minutes.map((m, index) => {
        if (!isOT(m, index)) return false;
        if (!gatedOT) return true;
        const w = windows.find(x => x.budget > 0 && m >= x.range[0] && m < x.range[1]);
        if (w) { w.budget--; return true; }
        if (untimedBudget > 0) { untimedBudget--; return true; }
        return false;
      });
      const eligibleOT = eligible.filter(Boolean).length;
      // Approved overtime that attendance does not support is flagged for HR before posting.
      // HR may waive this check for the cutoff: only the overtime attendance supports is paid either way.
      if (gatedOT && approvedOTMinutes - eligibleOT >= OT_BLOCK && manual?.waiveOvertimeCheck) trace.push({ component: 'overtime', side: 'earnings', amount: 0, formula: `Waived by ${manual.updatedBy}: approved overtime on ${d} is ${round(approvedOTMinutes / 60)} h; only ${round(eligibleOT / 60)} h supported by attendance is paid`, sourceKind: 'payroll-inputs', sourceId: `${e.id}:${start}`, date: d });
      else if (gatedOT && approvedOTMinutes - eligibleOT >= OT_BLOCK) blockers.push(`${prefix}: approved overtime on ${d} is ${round(approvedOTMinutes / 60)} h but attendance shows ${round(eligibleOT / 60)} h worked within the approved period. Adjust the approved hours in Attendance → Overtime applications before posting.`);
      // Overtime counts in whole 30-minute blocks, rounded down (40 min = 30 min; 1 h 15 min = 1 h; under 30 min = none).
      const otPayable = Math.floor(eligibleOT / OT_BLOCK) * OT_BLOCK;
      minutes.forEach((m, index) => {
        const date = new Date(m).toISOString().slice(0, 10), c0 = classification(state, e, date), c = perDayWorked && c0 === 'rest' ? 'ordinary' : c0;
        const ot = isOT(m, index), h = new Date(m).getUTCHours(), night = h >= 22 || h < 6;
        // Time beyond the regular hours that is not overtime (arriving before the schedule) earns nothing extra.
        // (Only on days with a scheduled time out; flexible and rest days count every minute as before.)
        if (!ot && otFrom !== null && regularCounted >= normalHours * 60) return;
        if (!ot) regularCounted++;
        if (ot && !eligible[index]) { unfiledMinutes++; return; }
        if (ot && paidOT >= otPayable) { belowBlock++; return; }
        if (ot) paidOT++;
        const key = `${date}/${c}/${ot}/${night}`;
        const group = groups.get(key) || { date, c, ot, night, count: 0 }; group.count++; groups.set(key, group);
      });
      // Holiday worked with "whole day after N hours" (drivers; Dec 3, 2026, HR): at least N hours = the whole scheduled
      // day (e.g. 12 h) for the holiday pay and premium, as on an ordinary day (no undertime). Overtime is unchanged.
      const holidayTopUp = wholeDay && kind !== 'ordinary' ? Math.max(0, normalHours * 60 - regularCounted) : 0;
      if (holidayTopUp) {
        const key = `${d}/${kind}/false/false`, group = groups.get(key) || { date: d, c: kind, ot: false, night: false, count: 0 };
        groups.set(key, { ...group, count: group.count + holidayTopUp });
        trace.push({ component: 'basic', side: 'earnings', amount: 0, formula: `Holiday ${d}: ${round(minutes.length / 60)} h worked (at least ${fullDayHours} h) = whole ${normalHours} h day; holiday pay on ${normalHours} h`, sourceKind: 'attendance', sourceId: record.id, date: d });
      }
      if (belowBlock) trace.push({ component: 'regularOT', side: 'earnings', amount: 0, formula: `${belowBlock} min overtime not paid: overtime counts in whole 30-minute blocks`, sourceKind: 'attendance', sourceId: record.id, date: d });
      if (unfiledMinutes) trace.push({ component: 'regularOT', side: 'earnings', amount: 0, formula: `${round(unfiledMinutes / 60)} h after the schedule${approvedOTMinutes ? ` outside the approved overtime period or beyond the ${round(approvedOTMinutes / 60)} h approved` : ''} without approved overtime filing: not paid`, sourceKind: 'attendance', sourceId: record.id, date: d, quantity: round(unfiledMinutes / 60) });
      // Rest days (drivers included): every hour worked is paid at the rest-day rate (130%), beyond the regular hours at the
      // rest-day overtime rate (HR, Dec 3, 2026; replaces the Dec 1 "1 regular day, no premium" rule for drivers).
      for (const g of groups.values()) {
        const mult = dayRate(g.c, r), overtime = g.c === 'ordinary' ? r.ordinaryOT : r.premiumOT;
        const fullRate = mult * (g.ot ? overtime : 1), hours = g.count / 60;
        let component = g.c.startsWith('special') ? (g.ot ? 'specialOT' : 'specialHoliday') : g.c.startsWith('regular') || g.c.startsWith('double') ? (g.ot ? 'regularHolidayOT' : 'regularHoliday') : g.c.startsWith('other') ? (g.ot ? 'otherOT' : 'otherHoliday') : g.c === 'rest' ? (g.ot ? 'restOT' : 'restDay') : g.ot ? 'regularOT' : 'basic';
        const credit = !g.ot && (!rest || perDayWorked) ? 1 : 0;
        // Exempt employees require an explicit approved additional-pay entry for OT.
        if (g.ot && !e.coveredOT) continue;
        if (!g.ot && component !== 'basic' && !rest) holidayBase += g.c === 'rest' ? 0 : hours * hourly;
        const amount = hours * hourly * (fullRate - credit);
        workBreakdown.push({ date: g.date, classification: g.c, overtime: g.ot, night: g.night, hours: round(hours), dayMultiplier: mult, otMultiplier: g.ot ? overtime : 1, nightMultiplier: g.night && e.coveredNSD ? 1 + r.nsd : 1, combinedMultiplier: Math.round(fullRate * (g.night && e.coveredNSD ? 1 + r.nsd : 1) * 10000) / 10000, sourceId: record.id });
        if (amount) {
          add(earnings, component, amount, `${round(hours)} h × ${round(hourly)} × (${mult}${g.ot ? ` × ${overtime}` : ''} − ${credit} already in salary)`, record, g.date, round(hours), fullRate);
          if (component === 'basic') additionalBasic += amount;
        }
        else if (!g.ot) add(earnings, 'basic', 0, `${round(hours)} regular hours; salary already included in cutoff basic`, record, g.date, round(hours), 1);
        // Night differential stays a separate 10% of the rate for that hour (holiday and overtime included), added on top.
        if (g.night && e.coveredNSD) add(earnings, 'nsd', hours * hourly * fullRate * r.nsd, `${round(hours)} night h × ${round(hourly)} × ${mult}${g.ot ? ` × ${overtime}` : ''} × ${r.nsd} differential only`, record, g.date, round(hours), fullRate * (1 + r.nsd));
      }
    }
    // Approved overtime on a day with no worked attendance cannot be paid; HR records the attendance or rejects it.
    if (e.coveredOT && manual?.mode !== 'replace') for (const o of (state.overtimeRequests || []).filter(o => o.employeeId === e.id && o.status === 'approved' && o.date >= start && o.date <= end && employed.includes(o.date))) {
      const worked = state.attendance.some(a => a.employeeId === e.id && a.date === o.date && a.status === 'present') || (state.openClockIns || []).some(c => c.employeeId === e.id && c.workDate === o.date);
      if (!worked && ((ruleOn(state, o.date) || r).overtimeApproval || 'separate') === 'separate') blockers.push(`${prefix}: approved overtime on ${o.date} (${o.approvedHours} h) has no attendance record. Record the attendance or change the overtime decision in Attendance → Overtime applications.`);
    }
    if (manual) {
      const m = manual, src = { id: `manual-${e.id}-${start}`, sourceKind: 'payroll-inputs' }, tag = `Manual entry by ${m.updatedBy}${m.reason ? ` (${m.reason})` : ''}`;
      if (m.mode === 'replace') {
        if (dailyPaid) {
          const diff = round(daily * m.daysWorked - baseline);
          if (diff) add(earnings, 'basic', diff, `${tag}: ${m.daysWorked} days worked × ${daily} instead of ${scheduled.length} scheduled days`, src, end, m.daysWorked, 1);
          daysPresent = m.daysWorked;
        } else {
          if (m.absenceDays) add(deductions, 'absence', adjDaily * m.absenceDays, `${tag}: ${m.absenceDays} absent day(s) × ${round(adjDaily)}`, src, end, m.absenceDays, 1);
          daysPresent = Math.max(0, scheduled.length - m.absenceDays);
        }
        if (m.lateMinutes) {
          const amount = round(m.lateMinutes / 60 * adjHourly), dayMinutes = (r.normalHours || 8) * 60;
          lateDaysLost += m.lateMinutes / dayMinutes; lateReduction += amount; lateMinutesUnoffset += m.lateMinutes;
          add(earnings, 'basic', -amount, `${tag}: late ${m.lateMinutes} min ÷ 60 × ${hourly} (days credited reduced)`, src, end);
        }
        if (m.undertimeMinutes) { add(deductions, 'undertime', m.undertimeMinutes / 60 * adjHourly, `${tag}: undertime ${m.undertimeMinutes} min ÷ 60 × ${round(adjHourly)}`, src, end); undertimeLost += m.undertimeMinutes; undertimeLog.push({ date: end, minutes: m.undertimeMinutes, amount: round(m.undertimeMinutes / 60 * adjHourly), manual: true }); }
      }
      // Hours typed by HR, priced with the approved multipliers. Holiday hours are on a scheduled workday, so the
      // day itself is already in the salary and only the premium is added.
      // A manual "add" entry for a component that attendance already pays would count the same work twice: flag it.
      const fromAttendance = new Set(trace.filter(t => t.sourceKind === 'attendance' && t.side === 'earnings' && t.amount > 0).map(t => t.component));
      const H = (key, component, multiplier, label, c, ot, night = false) => {
        // Typed overtime hours follow the same 30-minute blocks (rounded down); night differential hours are as typed.
        const typed = m.hours?.[key] || 0, h = key === 'nightDiff' || !/OT$/.test(key) ? typed : Math.floor(typed * 60 / OT_BLOCK) * OT_BLOCK / 60; if (!h) return;
        if (m.mode === 'add' && fromAttendance.has(component)) blockers.push(`${prefix}: manual ${label} hours overlap ${label} already calculated from attendance. Review the manual entry (use "replace" or remove the overlap).`);
        add(earnings, component, h * hourly * multiplier, `${tag}: ${h} h × ${round(hourly)} × ${Math.round(multiplier * 10000) / 10000} ${label}`, src, end, h, multiplier);
        workBreakdown.push({ date: end, classification: c, overtime: ot, night, hours: h, dayMultiplier: multiplier, otMultiplier: 1, nightMultiplier: 1, combinedMultiplier: multiplier, sourceId: src.id });
      };
      H('regularOT', 'regularOT', r.ordinaryOT, 'overtime', 'ordinary', true);
      H('restDay', 'restDay', dayRate('rest', r), 'rest day', 'rest', false);
      H('restOT', 'restOT', dayRate('rest', r) * r.premiumOT, 'rest day overtime', 'rest', true);
      H('specialHoliday', 'specialHoliday', dayRate('special', r) - 1, 'special holiday premium', 'special', false);
      H('specialOT', 'specialOT', dayRate('special', r) * r.premiumOT, 'special holiday overtime', 'special', true);
      H('regularHoliday', 'regularHoliday', dayRate('regular', r) - 1, 'regular holiday premium', 'regular', false);
      H('regularHolidayOT', 'regularHolidayOT', dayRate('regular', r) * r.premiumOT, 'regular holiday overtime', 'regular', true);
      H('nightDiff', 'nsd', r.nsd, 'night differential', 'ordinary', false, true);
    }
    for (const a of state.adjustments.filter(a => a.employeeId === e.id && a.date >= start && a.date <= end)) {
      if (!a.approved) { blockers.push(`${prefix}: additional pay/deduction ${a.id} needs approval.`); continue; }
      const deduction = a.kind === 'otherDeduction';
      add(deduction ? deductions : earnings, deduction ? 'other' : a.kind, a.amount, a.reason, a, a.date);
      if (!deduction && a.includedIn13th) additionalBasic += a.amount;
    }
    // Company deductions: each appears on the payslip under its own name.
    for (const d of (state.deductions || []).filter(d => d.employeeId === e.id && d.active && deductionApplies(d, start, end))) {
      add(deductions, 'other', d.amount, d.name, { id: d.id, sourceKind: 'deductions' }, end);
    }
    // A loan with a balance keeps being deducted after its planned last date (e.g. after skipped cutoffs).
    for (const loan of state.loans.filter(l => l.employeeId === e.id && l.authorized && !l.awaitingRelease && round(l.balance + (l.interestBalance || 0)) > 0 && l.startDate <= end)) {
      // Loans deducted only in the 1st-15th cutoff (paid on the 22nd) or only in the 16th-end cutoff.
      if ((loan.deductOn === 'first' && !start.endsWith('-01')) || (loan.deductOn === 'second' && !start.endsWith('-16'))) {
        trace.push({ component: 'loans', side: 'deductions', amount: 0, formula: `${loan.type} ${loan.reference}: deducted only in the ${loan.deductOn === 'first' ? '1st-15th' : '16th-end'} cutoff`, sourceKind: 'loans', sourceId: loan.id, date: end });
        continue;
      }
      if ((loan.skipCutoffs || []).includes(start)) {
        trace.push({ component: 'loans', side: 'deductions', amount: 0, formula: `${loan.type} ${loan.reference}: not deducted this cutoff (skipped at the employee's request)`, sourceKind: 'loans', sourceId: loan.id, date: end });
        continue;
      }
      if (!loan.remainingTerms) { blockers.push(`${prefix}: loan ${loan.reference} has a balance but no remaining terms.`); continue; }
      const alreadyDeducted = state.runs.filter(run => run.status === 'posted' && run.start.slice(0, 7) === start.slice(0, 7)).flatMap(run => run.rows).flatMap(row => row.loanDeductions).filter(l => l.loanId === loan.id).reduce((sum, l) => sum + l.amount, 0);
      // Total due = principal + any interest; the final deduction never exceeds it. Interest is taken pro rata, so
      // only the principal portion reduces the principal balance.
      const interestDue = loan.interestBalance || 0, due = round(loan.balance + interestDue);
      const monthlyLeft = loan.monthlyAmortization > 0 ? Math.max(0, loan.monthlyAmortization - alreadyDeducted) : Infinity;
      const amount = round(Math.min(due, loan.perPayroll, monthlyLeft));
      if (!amount) continue;
      const interest = due ? round(amount * interestDue / due) : 0, principal = round(amount - interest);
      loanDeductions.push({ loanId: loan.id, type: loan.type, reference: loan.reference, amount, principal, interest, previousBalance: loan.balance, remainingBalance: round(loan.balance - principal), previousInterest: interestDue, remainingInterest: round(interestDue - interest), startDate: loan.startDate, endDate: loan.endDate, terms: loan.terms, previousTerms: loan.remainingTerms, remainingTerms: amount >= due ? 0 : loan.remainingTerms - 1 });
      deductions.loans = round(deductions.loans + amount);
      trace.push({ component: 'loans', side: 'deductions', amount, formula: `${loan.type} ${loan.reference}: min(${due} due, ${loan.perPayroll} per payroll${loan.monthlyAmortization > 0 ? `, ${round(loan.monthlyAmortization - alreadyDeducted)} monthly amount remaining` : ''})${interest ? ` = ${principal} principal + ${interest} interest` : ''}`, sourceKind: 'loans', sourceId: loan.id, date: end });
    }
    // Manual overrides replace a computed amount; the original stays in the trace and on the row for review.
    const overrides = [];
    const override = (side, bucket, keys) => {
      for (const o of (manual?.overrides || []).filter(x => keys.includes(x.component))) {
        const original = round(bucket[o.component] || 0), delta = round(o.amount - original);
        bucket[o.component] = round(o.amount);
        trace.push({ component: o.component, side, amount: delta, formula: `Manual override by ${manual.updatedBy}: ${original} calculated → ${o.amount}${o.reason ? ` (${o.reason})` : ''}`, sourceKind: 'payroll-overrides', sourceId: `${e.id}:${start}:${o.component}`, date: end });
        overrides.push({ component: o.component, side, original, revised: round(o.amount), delta, reason: o.reason, by: manual.updatedBy, at: manual.updatedAt });
      }
    };
    override('earnings', earnings, OVERRIDE_EARNINGS.filter(c => c !== 'basic'));
    // Carried-over overtime: approved after its own cutoff was posted, paid here at the rates of its original date.
    const carriedOvertime = [];
    if (!state.noCarry && e.coveredOT) for (const o of carryableFilings(state, e, start)) {
      const amounts = carriedAmounts(state, e, o, calculatePayroll), total = round(Object.values(amounts).reduce((sum, v) => sum + v, 0));
      for (const [component, amount] of Object.entries(amounts)) add(earnings, component, amount, `Carried-over overtime ${o.date}${o.startTime ? ` ${o.startTime}-${o.endTime}` : ''} (${o.approvedHours} h approved${o.decidedAt ? ` ${o.decidedAt.slice(0, 10)}` : ''}): ${o.reason || ''}`.slice(0, 300), { id: o.id, sourceKind: 'overtime' }, o.date);
      carriedOvertime.push({ id: o.id, date: o.date, hours: o.approvedHours, amount: total, components: amounts, reason: o.reason || '' });
    }
    // Attendance corrected after its payroll was paid: only the difference (underpayment paid, overpayment recovered if HR decided).
    const caseAdjustments = [];
    if (!state.noCaseAdjust) for (const c of (state.attendanceCases || []).filter(x => x.employeeId === e.id && x.date < start && ['pending', 'recover'].includes(x.adjustment?.status))) {
      const a = c.adjustment;
      if (a.status === 'pending') add(earnings, 'additional', a.amount, `Attendance correction ${c.date}: underpayment in the ${a.paidCutoff} payroll (corrected entitlement less the amount paid)`, { id: c.id, sourceKind: 'attendance-cases' }, c.date);
      else add(deductions, 'other', a.amount, `Attendance correction ${c.date}: overpayment in the ${a.paidCutoff} payroll recovered (HR: ${a.note || ''})`, { id: c.id, sourceKind: 'attendance-cases' }, c.date);
      caseAdjustments.push({ id: c.id, date: c.date, amount: a.amount, kind: a.kind });
    }
    override('deductions', deductions, ['absence', 'undertime', 'other', 'sssLoan', 'pagibigLoan', 'salaryDeduction']);
    // Hours behind each premium line, for the payslip: from the per-day breakdown, or worked back from the amount
    // (amount / hourly rate / multiplier) when the line was overridden or typed as an amount.
    const quantities = premiumHours(workBreakdown, earnings, overrides, hourly, { regularOT: r.ordinaryOT, restDay: dayRate('rest', r), restOT: dayRate('rest', r) * r.premiumOT, specialHoliday: dayRate('special', r) - 1, specialOT: dayRate('special', r) * r.premiumOT, regularHoliday: dayRate('regular', r) - 1, regularHolidayOT: dayRate('regular', r) * r.premiumOT, nsd: r.nsd });
    // Absences reduce the attendance credited and therefore basic pay; they are not shown as a deduction.
    const absenceAmount = round(deductions.absence || 0);
    if (absenceAmount) {
      earnings.basic = Math.max(0, round(earnings.basic - absenceAmount)); deductions.absence = 0;   // rounding never makes it negative
      if (!daysPresent && !leaveDays && earnings.basic < 1) earnings.basic = 0;   // no day credited: no centavo residue from rounding
      for (const t of trace) if (t.component === 'absence' && t.side === 'deductions') Object.assign(t, { component: 'basic', side: 'earnings', amount: -t.amount, formula: `Absence (days credited reduced): ${t.formula}` });
    }
    // Undertime not covered lowers the credited time and therefore basic pay, like lateness; it is not a deduction line.
    const undertimeAmount = round(deductions.undertime || 0);
    // Credited time follows what is actually charged: an undertime override (e.g. waived to 0) restores those minutes.
    if (creditedMinutes && hourly) creditedMinutes += undertimeLost - undertimeAmount / hourly * 60;
    if (undertimeAmount) {
      earnings.basic = Math.max(0, round(earnings.basic - undertimeAmount)); deductions.undertime = 0;
      for (const t of trace) if (t.component === 'undertime' && t.side === 'deductions') Object.assign(t, { component: 'basic', side: 'earnings', amount: -t.amount, formula: `${t.formula} (credited time reduced)` });
    }
    // A basic-pay override is the final basic pay (e.g. days present typed from the HR attendance sheet): it is applied
    // after absences, lateness and undertime, which it already accounts for. It also changes the basic salary earned.
    override('earnings', earnings, ['basic']);
    const basicOverride = overrides.filter(o => o.component === 'basic').reduce((s, o) => s + o.delta, 0), basicOverridden = overrides.some(o => o.component === 'basic');
    // Monthly-paid cutoff: basic = monthly ÷ the month's working days × days credited rounded to 2 decimals, so the days shown multiply out to
    // the basic pay exactly (the per-day amounts taken off above are each rounded; this removes the centavo differences).
    // Days credited are then shown with 2 decimals; when HR typed an amount, the days follow it (4 decimals) as before.
    const dayHours = attendanceProfile?.hoursPerDay || r.normalHours || 8, round4 = n => Math.round(n * 10000) / 10000;
    const monthlyCredit = !dailyPaid && !perDayWorked && factor === 0.5 && adjDaily;
    const monthlyDays = monthlyCredit ? Math.max(0, scheduled.length - paidLeaveDays - (baseline - earnings.basic - (earnings.leavePay || 0)) / adjDaily) : 0;
    let roundingAdjustment = 0;
    // An amount HR typed (basic, absence or undertime override) is kept as typed.
    const typedAmount = overrides.some(o => ['basic', 'absence', 'undertime'].includes(o.component));
    if (monthlyCredit && !typedAmount) {
      // Rules → rounding of days credited: 'days' (default) rounds the days to 2 decimals first; 'exact' keeps full precision
      // until the peso amount is rounded (12.9375 days × 1,000 = 12,937.50 instead of 12.94 × 1,000 = 12,940.00).
      const shownDays = r.creditRounding === 'exact' ? monthlyDays : round(monthlyDays), exact = round(shownDays * adjDaily);
      roundingAdjustment = round(exact - earnings.basic);
      if (roundingAdjustment) { earnings.basic = exact; trace.push({ side: 'earnings', component: 'basic', amount: roundingAdjustment, formula: `Basic = ${round(adjDaily)} × ${round4(shownDays)} days credited (monthly ÷ ${monthDays} working days in the month); rounding of the per-day amounts removed`, sourceId: r.id, sourceKind: 'rules', date: end, quantity: shownDays, multiplier: null }); }
    }
    // Daily-paid: the days credited are rounded to 2 decimals the same way (HR decision Nov 20, 2026), so the days shown ×
    // the daily rate equal the basic pay (₱755 × 10.87, not × 10.8729). Rules → rounding 'exact' keeps the minutes.
    const dailyRaw = dailyPaid && daily ? daysPresent - lateDaysLost - undertimeAmount / daily : null;
    const dailyRounded = dailyRaw !== null && !typedAmount && !basicOverridden && manual?.mode !== 'replace' && r.creditRounding !== 'exact';
    if (dailyRounded) {
      roundingAdjustment = round((round(dailyRaw) - dailyRaw) * daily);
      if (roundingAdjustment) { earnings.basic = round(earnings.basic + roundingAdjustment); trace.push({ side: 'earnings', component: 'basic', amount: roundingAdjustment, formula: `Days credited ${round4(dailyRaw)} rounded to ${round(dailyRaw)} (2 decimals) × ${round(daily)} daily rate`, sourceId: r.id, sourceKind: 'rules', date: end, quantity: round(dailyRaw), multiplier: null }); }
    }
    const applicableBasic = round(Math.max(0, baseline - absenceAmount - lateReduction - undertimeAmount - (r.includeHolidayBaseIn13th ? 0 : holidayBase) - excludedLeave + additionalBasic + basicOverride + roundingAdjustment));
    // Days credited (worked; paid leave days are counted separately). A typed basic: basic / daily rate. Monthly-paid: the
    // cutoff's scheduled working days (12 or 13; no fixed 13), less paid leave days, less the unpaid basic taken off (absences,
    // lateness, undertime) at the adjustment rate. Others: days present less the late / undertime fraction.
    // A manual "replace" entry with typed days worked and a typed basic: the days credited are the days HR typed.
    const creditedDays = basicOverridden && manual?.mode === 'replace' && manual.daysWorked ? round4(manual.daysWorked)
      : basicOverridden && daily ? round4(earnings.basic / daily)
      : monthlyCredit ? (typedAmount || r.creditRounding === 'exact' ? round4(monthlyDays) : round(monthlyDays))
      : dailyRounded ? round(dailyRaw)
      : round4(daysPresent - lateDaysLost - (daily ? undertimeAmount / daily : 0));
    // Hours credited stay exact (e.g. 30 minutes late = 7.5 hours), also when the days are shown rounded to 2 decimals.
    const creditedHours = monthlyCredit ? round4(monthlyDays * dayHours) : basicOverridden ? round4(creditedDays * dayHours) : round4((creditedMinutes || Math.max(0, creditedDays) * dayHours * 60) / 60);
    const annualRows = state.runs.filter(run => run.status === 'posted' && run.start.slice(0, 4) === start.slice(0, 4)).flatMap(run => run.rows.filter(row => row.employeeId === e.id));
    const prior = priorBasicFor(state, e.id, start.slice(0, 4));
    const annualBasic = round(annualRows.reduce((s, row) => s + row.applicableBasic, 0) + prior.basic + applicableBasic);
    // The same yearly figures as the 13th Month page: HR-edited totals win, approved adjustments are added, and amounts
    // already paid on a finalized 13th month payslip count as paid (never paid twice).
    const year13 = start.slice(0, 4), edited13 = (state.thirteenthOverrides || []).find(o => o.employeeId === e.id && o.year === year13) || {};
    const adjustments13 = round((state.thirteenthAdjustments || []).filter(a => a.employeeId === e.id && a.year === year13).reduce((s, a) => s + a.amount, 0));
    const slipPaid13 = round((state.thirteenthPayslips || []).filter(p => p.employeeId === e.id && p.year === year13).reduce((s, p) => s + p.amountPaid, 0));
    const thirteenthAccrued = round((edited13.thirteenth ?? (e.covered13th ? round((edited13.totalBasic ?? annualBasic) / 12) : 0)) + adjustments13);
    const thirteenthPaid = round(annualRows.reduce((s, row) => s + row.earnings.thirteenth, 0) + prior.thirteenthPaid + slipPaid13);
    const thirteenthBalance = Math.max(0, round(thirteenthAccrued - thirteenthPaid));
    if (pay13th) add(earnings, 'thirteenth', thirteenthBalance, `${annualBasic} applicable annual basic${prior.basic ? ` (incl. ${prior.basic} encoded for ${prior.months.length} month${prior.months.length === 1 ? '' : 's'} before the system)` : ''} ÷ 12 − ${thirteenthPaid} already paid`, null, end);
    // Semi-monthly payroll takes half each cutoff by default, or the full monthly amount on one chosen cutoff.
    const contributionFactor = r.cutoff === 'monthly' ? 1 : r.contributionTiming === 'second' ? (start.endsWith('-16') ? 1 : 0) : r.contributionTiming === 'first' ? (start.endsWith('-01') ? 1 : 0) : factor;
    // Employee shares are deducted; employer shares (and SSS EC) are recorded separately and never reduce pay.
    // An approved contribution setting may change the basis per agency (never the salary) or fix a share.
    const employer = { SSS: 0, 'SSS EC': 0, PhilHealth: 0, 'Pag-IBIG': 0 }, setting = activeContributionSetting(state.contributionChanges, e.id, start), contributionBasis = {};
    for (const name of ['SSS', 'PhilHealth', 'Pag-IBIG']) {
      const adjusted = setting?.agencies?.[name] || {}, [eeKey, erKey, ecKey] = SETTING_SHARE_KEYS[name];
      const override = setting ? { [eeKey]: adjusted.employee, [erKey]: adjusted.employer, ...(ecKey ? { [ecKey]: adjusted.ec } : {}) } : contributionOverride || {};
      const basisAmount = adjusted.basis ?? e.monthlySalary;
      contributionBasis[name] = basisAmount;
      const s = contributionShares(name, r.contributions[name], basisAmount, `${prefix} ${name}`, blockers, override);
      const basisText = adjusted.basis !== null && adjusted.basis !== undefined ? `${name} contribution basis ${basisAmount} (salary ${e.monthlySalary}; approved change ${setting.id.slice(0, 8)}, ${setting.effectiveDate})` : `Monthly salary ${e.monthlySalary}`;
      const basis = s.overridden ? `${basisText}; ${setting ? `share set by approved change (${setting.reason})` : `employee override (${override.reason || 'HR'})`}` : `${basisText} -> approved ${name} monthly bracket`;
      add(deductions, name, s.employee * contributionFactor, `${basis} x ${contributionFactor}${contributionFactor === 1 ? ' (full monthly amount this cutoff)' : contributionFactor === 0 ? ' (deducted on the other cutoff)' : ''}`, null, end);
      employer[name] = round(s.employer * contributionFactor);
      trace.push({ component: name, side: 'employer', amount: employer[name], formula: `${basis}: employer share ${s.employer} x ${contributionFactor}`, sourceKind: 'rules', sourceId: r.id, date: end });
      if (name === 'SSS') {
        employer['SSS EC'] = round(s.ec * contributionFactor);
        trace.push({ component: 'SSS EC', side: 'employer', amount: employer['SSS EC'], formula: `${basis}: Employees' Compensation ${s.ec} x ${contributionFactor}`, sourceKind: 'rules', sourceId: r.id, date: end });
      }
    }
    // Employee contribution shares typed for this cutoff (the employee's contribution basis is unchanged).
    override('deductions', deductions, ['SSS', 'PhilHealth', 'Pag-IBIG']);
    const employerTotal = round(Object.values(employer).reduce((s, n) => s + n, 0));
    const gross = round(Object.values(earnings).reduce((s, n) => s + n, 0));
    const contributionTotal = deductions.SSS + deductions.PhilHealth + deductions['Pag-IBIG'];
    // Tax brackets use this cutoff's taxable earnings. Configure the table for the selected cutoff.
    const taxableThirteenth = Math.max(0, thirteenthPaid + earnings.thirteenth - r.thirteenthTaxExemption) - Math.max(0, thirteenthPaid - r.thirteenthTaxExemption);
    const taxBasis = Math.max(0, gross - earnings.thirteenth + taxableThirteenth - deductions.absence - deductions.undertime - contributionTotal);
    // Employees marked exempt in their payroll profile have no withholding tax (a manual override can still set one).
    if (payrollProfile?.withholdingTax === 'exempt') trace.push({ component: 'tax', side: 'deductions', amount: 0, formula: `Exempt from withholding tax (payroll setting); taxable cutoff earnings ${round(taxBasis)}`, sourceKind: 'employees', sourceId: e.id, date: end });
    else add(deductions, 'tax', bracketAmount(r.taxBrackets, taxBasis, `${prefix} withholding tax`, blockers), `Taxable cutoff earnings ${round(taxBasis)} → approved ${r.cutoff} bracket; includes ${round(taxableThirteenth)} taxable 13th-month excess over configured annual exemption ${r.thirteenthTaxExemption}`, null, end);
    override('deductions', deductions, ['tax']);
    const totalDeductions = round(Object.values(deductions).reduce((s, n) => s + n, 0)), net = round(gross - totalDeductions);
    const loanBalance = round(state.loans.filter(l => l.employeeId === e.id).reduce((sum, l) => sum + l.balance, 0) - deductions.loans);
    if (net < 0) blockers.push(`${prefix}: net salary is negative. Review authorized deductions.`);
    // Holidays (from the holiday calendar) on this employee's scheduled workdays in the cutoff: a holiday on a rest day is
    // not counted, and a Sunday holiday moves only when a substitute date is in the calendar. Each one credited is one
    // day's pay inside basic (daily rate, or monthly ÷ 26 for monthly-paid), adjusted by any "unworked policy" line on
    // that date (no attendance, or recorded absent = the Rules & rates share; a regular holiday also needs the
    // preceding-workday condition); a holiday worked also earns its holiday-work premium in the holiday earnings
    // lines. Leave days and HR-typed days or basic (manual replace / basic override) are not split out.
    const typedDays = manual?.mode === 'replace' || basicOverridden, rateForDay = dailyPaid || perDayWorked ? daily : adjDaily;
    const holidays = scheduled.map(d => ({ d, h: state.holidays.find(x => x.date === d && x.kind !== 'ordinary') })).filter(x => x.h)
      .map(({ d, h }) => {
        const worked = state.attendance.some(a => a.employeeId === e.id && a.date === d && a.status === 'present' && a.timeIn);
        const policy = trace.filter(t => t.date === d && t.component === 'basic' && /unworked policy/.test(t.formula || '')).reduce((sum, t) => sum + t.amount, 0);
        const onLeave = presentOrLeave.has(d) && !worked;
        const pay = typedDays || onLeave || (notYet(d) && !worked) ? 0 : round(Math.max(0, rateForDay + policy));
        return { date: d, name: h.name || '', kind: h.kind, worked, pay };
      });
    const holidayPay = round(Math.min(Math.max(0, earnings.basic), holidays.reduce((sum, h) => sum + h.pay, 0)));
    const holidayDays = holidayPay ? holidays.filter(h => h.pay > 0).length : 0;
    // Days present = actual attendance on regular (non-holiday) scheduled workdays, less the late / undertime fraction.
    // Work on a rest day is paid in its own column (rest-day pay), so it is not a day present for basic pay (Nov 20,
    // 2026): monthly ÷ the month's working days × days present = Basic pay on every row. Per-day-worked staff are paid a
    // plain day for rest-day work, so for them it stays in.
    const workedHolidays = holidays.filter(h => h.worked && h.pay > 0).length;
    const restWorked = perDayWorked ? 0 : state.attendance.filter(a => a.employeeId === e.id && a.status === 'present' && a.date >= start && a.date <= end && employed.includes(a.date) && isRest(e, a.date) && !holidays.some(h => h.date === a.date)).length;
    const regularDays = typedDays ? creditedDays : Math.round(Math.max(0, daysPresent - workedHolidays - restWorked - lateDaysLost - (rateForDay ? undertimeAmount / rateForDay : 0)) * 100) / 100;
    return { reviewItems, attendanceValidation: validation, held: reviewItems.length > 0, carriedOvertime, caseAdjustments, employeeId: e.id, employeeName: e.name, monthWorkingDays: monthWorkdays(e, start.slice(0, 7)), holidays, holidayPay, holidayDays, regularDays, monthlySalary: e.monthlySalary, manualEntry: manual, overrides, absenceAmount, payBasis: payrollProfile?.basis || 'monthly', contributionBasis, contributionChangeId: setting?.id || null, workingDays: scheduled.length, daysPresent, creditedDays, creditedHours, hoursPerDay: scheduledHours, quantities, adjustmentDivisor, adjustmentRate: round(adjDaily), undertimeMinutes: undertimeLost, undertimeAmount, undertime: undertimeLog, daysPresentWithLeave: manual?.mode === 'replace' ? daysPresent : presentOrLeave.size, absentDates: [...new Set([...state.attendance.filter(a => a.employeeId === e.id && a.status === 'absent' && a.date >= start && a.date <= end).map(a => a.date), ...trace.filter(t => t.date && t.date >= start && t.date <= end && (t.component === 'absence' || t.component === 'basic') && t.amount < 0 && /absent/i.test(t.formula) && !/not yet reached/.test(t.formula)).map(t => t.date)])].filter(d => !state.attendance.some(a => a.employeeId === e.id && a.date === d && a.status === 'off')).sort(), offDates: state.attendance.filter(a => a.employeeId === e.id && a.status === 'off' && a.date >= start && a.date <= end).map(a => a.date).sort(), lateDaysLost: Math.round(lateDaysLost * 10000) / 10000, lateMinutesUnoffset, lateReduction: round(lateReduction), leaveDays, paidLeaveDays, leaveNotes, hourlyRate: round(hourly), dailyRate: round(daily), earnings, deductions, gross, totalDeductions, net, applicableBasic, annualBasic, thirteenthAccrued, thirteenthPaid, thirteenthBalance, loanDeductions, loanBalance, late, trace, workBreakdown, employer, employerTotal, contributionFactor };
  });
  if (!rows.length) blockers.push('No employees are eligible for this cutoff.');
  const result = { start, end, pay13th, ...(chosen ? { employeeIds: [...chosen] } : {}), ruleId: r.id, rows, reviewItems: rows.flatMap(row => row.reviewItems), held: rows.filter(row => row.held).map(row => row.employeeId), blockers: [...new Set(blockers)], totals: { gross: round(rows.reduce((s, row) => s + row.gross, 0)), deductions: round(rows.reduce((s, row) => s + row.totalDeductions, 0)), net: round(rows.reduce((s, row) => s + row.net, 0)), employer: round(rows.reduce((s, row) => s + row.employerTotal, 0)) } };
  return { ...result, fingerprint: createHash('sha256').update(JSON.stringify({ state, result })).digest('hex') };
}
