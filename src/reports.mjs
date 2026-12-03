// Downloadable reports (Excel and PDF) for every HR dataset.
// Each report declares who may download it; the rules mirror what each role can already see on screen.
import { AppError } from './service.mjs';
import { REPORTS_201, brandingLine } from './reports201.mjs';
import { leaveBalance, priorBasicFor } from './engine.mjs';
import { holidaySplit } from './holiday-pay.mjs';
import { canReadSection, localToday, visibleAudit, auditChanges } from './profiles.mjs';
import { tablePdf, workbook, tableSheet, colName } from './export.mjs';
import { monthlyContributions, contributionRows, CONTRIBUTION_HEADERS, MONTH_NAME } from './contribution-report.mjs';
import { readSettings } from './hr201.mjs';
import { REPORTS_EXTRA } from './reports-extra.mjs';

const STAFF = ['admin', 'hr', 'payroll', 'viewer'];
const money = n => (n === null || n === undefined || n === '' ? '' : Math.round(Number(n) * 100) / 100);
const yesNo = v => (v ? 'Yes' : 'No');

function profile(store, id, section) {
  return JSON.parse(store.db.prepare('SELECT data FROM employee_profiles WHERE employee_id=? AND section=?').get(id, section)?.data ?? '{}');
}
const people = state => state.employees;
const nameOf = state => id => state.employees.find(e => e.id === id)?.name || id;
const typeName = state => id => state.leaveTypes.find(t => t.id === id)?.name || id;

export const REPORTS = {
  employees: {
    title: 'Employee directory', roles: STAFF,
    headers: ['Employee ID', 'Name', 'Position', 'Department', 'Monthly salary', 'Pay basis', 'Daily rate', 'Joined', 'End date', 'Status', 'Draft'],
    rows: (state, store) => state.employees.map(e => {
      const job = profile(store, e.id, 'employment'), pay = profile(store, e.id, 'payroll');
      return [e.id, e.name, job.position || '', e.department, money(e.monthlySalary), pay.basis === 'daily' ? 'Daily' : 'Monthly', money(pay.dailyRate), e.startDate, e.endDate, job.employeeStatus || (e.active ? 'Active' : 'Inactive'), yesNo(e.draft)];
    }),
  },
  'employee-details': {
    title: 'Employee personal details', roles: ['admin', 'hr'], section: 'personal',
    headers: ['Employee ID', 'Name', 'Sex', 'Birth date', 'Mobile', 'Personal email', 'Address', 'Emergency contact', 'Relationship', 'Emergency number'],
    rows: (state, store) => state.employees.map(e => {
      const p = profile(store, e.id, 'personal'), em = profile(store, e.id, 'emergency');
      return [e.id, e.name, p.sex || '', p.birthDate || '', p.mobile || '', p.personalEmail || '', p.address || '', em.name || '', em.relationship || '', [em.contact, em.alternateContact].filter(Boolean).join(' / ')];
    }),
  },
  'government-ids': {
    title: 'Government ID numbers', roles: ['admin', 'hr', 'payroll'], section: 'government',
    headers: ['Employee ID', 'Name', 'SSS', 'PhilHealth', 'Pag-IBIG', 'TIN'],
    rows: (state, store) => state.employees.map(e => { const g = profile(store, e.id, 'government'); return [e.id, e.name, g.sss || '', g.philHealth || '', g.pagIbig || '', g.tin || '']; }),
  },
  // Attendance → Daily records, for one date (as shown on screen), ready to print.
  'daily-attendance': {
    title: 'Daily attendance record', roles: ['admin', 'hr', 'hr_staff', 'maker', 'payroll', 'viewer'], filters: ['date'],
    headers: ['Employee', 'Employee ID', 'Scheduled in', 'Time in', 'Time out', 'Late (min)', 'Status', 'Remarks'],
    subtitle: () => 'Times in Asia/Manila',
    rows: (state, store, actor, chosen) => {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(chosen.date || '') ? chosen.date : localToday(), weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
      const minutes = hm => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
      return state.employees.filter(e => !e.draft && !e.archived && e.startDate && e.startDate <= day && (!e.endDate || e.endDate >= day))
        .sort((a, b) => a.name.localeCompare(b.name)).map(e => {
          const a = state.attendance.find(x => x.employeeId === e.id && x.date === day);
          if (a) {
            const late = a.status === 'present' && minutes(a.timeIn) !== null && minutes(a.scheduledIn) !== null ? Math.max(0, minutes(a.timeIn) - minutes(a.scheduledIn)) : 0;
            return [e.name, e.id, a.scheduledIn || '', a.timeIn || '', a.timeOut ? `${a.timeOut}${a.endNextDay ? ' (+1 day)' : ''}` : '', late || '', a.status === 'present' ? (late >= Math.max(1, state.rules.filter(r => r.approvedBy).sort((x, y) => y.effectiveDate.localeCompare(x.effectiveDate))[0]?.graceMinutes ?? 0) ? 'Late' : 'Present') : a.status, [a.offsetMinutes ? `Offset ${a.offsetMinutes} min` : '', a.explanation || ''].filter(Boolean).join(' · ')];
          }
          const open = (state.openClockIns || []).find(c => c.employeeId === e.id && c.workDate === day);
          const leave = state.leaves.find(l => l.employeeId === e.id && l.status === 'approved' && (l.countedDates || []).includes(day));
          const late = open && minutes(open.time) !== null && minutes(e.scheduleStart) !== null ? Math.max(0, minutes(open.time) - minutes(e.scheduleStart)) : 0;
          const status = open ? 'No time out' : leave ? 'On leave' : (e.restDays || []).includes(weekday) ? 'Rest day' : day > localToday() ? '' : 'No time in';
          return [e.name, e.id, e.scheduleStart || '', open ? open.time : '', '', late || '', status, leave ? (state.leaveTypes.find(t => t.id === leave.typeId)?.name || 'Approved leave') : ''];
        });
    },
  },
  attendance: {
    title: 'Attendance records', roles: STAFF,
    headers: ['Date', 'Employee ID', 'Name', 'Status', 'Scheduled in', 'Time in', 'Time out', 'Next day', 'Unpaid breaks', 'Approved', 'Exception', 'Offset (min)', 'Explanation'],
    rows: state => { const name = nameOf(state); return state.attendance.slice().sort((a, b) => b.date.localeCompare(a.date) || a.employeeId.localeCompare(b.employeeId)).map(a => [a.date, a.employeeId, name(a.employeeId), a.status, a.scheduledIn, a.timeIn, a.timeOut, yesNo(a.endNextDay), a.breaks.length, yesNo(a.approved), yesNo(a.exception), a.offsetMinutes, a.explanation]); },
  },
  leaves: {
    title: 'Leave requests', roles: STAFF,
    headers: ['Employee ID', 'Name', 'Leave type', 'Start', 'End', 'Days', 'Status', 'Reason', 'Proof', 'Proof reviewed by'],
    rows: state => { const name = nameOf(state), type = typeName(state); return state.leaves.slice().sort((a, b) => b.startDate.localeCompare(a.startDate)).map(l => [l.employeeId, name(l.employeeId), type(l.typeId), l.startDate, l.endDate, l.days, l.status, l.reason, l.proofStatus || '', l.proofReviewedBy || '']); },
  },
  'leave-balances': {
    title: 'Leave balances', roles: STAFF,
    headers: ['Employee ID', 'Name', 'Leave type', 'Entitled', 'Carry-over', 'Used / reserved', 'Available', 'Utilization'],
    formulas: { Utilization: (n, c) => `IF(${c('Entitled')}${n}+${c('Carry-over')}${n}=0,0,ROUND(${c('Used / reserved')}${n}/(${c('Entitled')}${n}+${c('Carry-over')}${n}),4))` },
    rows: state => { const today = localToday(); return people(state).flatMap(e => state.leaveTypes.filter(t => e.leaveEligibility.includes(t.id)).map(t => { const b = leaveBalance(state, e, t, today); return [e.id, e.name, t.name, b.entitled, b.carry, b.used, b.available, b.entitled + b.carry ? Math.round((b.used / (b.entitled + b.carry)) * 10000) / 10000 : 0]; })); },
  },
  loans: {
    title: 'Employee loans', roles: STAFF,
    headers: ['Employee ID', 'Name', 'Type', 'Reference', 'Loan date', 'Original', 'Balance', 'Per payroll', 'Start', 'End', 'Terms left', 'Authorized'], totals: ['Original', 'Balance', 'Per payroll'],
    rows: state => { const name = nameOf(state); return state.loans.map(l => [l.employeeId, name(l.employeeId), l.type, l.reference, l.loanDate || '', money(l.original), money(l.balance), money(l.perPayroll), l.startDate, l.endDate, `${l.remainingTerms} / ${l.terms}`, yesNo(l.authorized)]); },
  },
  adjustments: {
    title: 'Additional earnings and deductions', roles: STAFF,
    headers: ['Date', 'Employee ID', 'Name', 'Kind', 'Amount', 'Reason', 'Approved'], totals: ['Amount'],
    rows: state => { const name = nameOf(state); return state.adjustments.map(a => [a.date, a.employeeId, name(a.employeeId), a.kind, money(a.amount), a.reason, yesNo(a.approved)]); },
  },
  'payroll-runs': {
    title: 'Posted payroll summary', roles: STAFF,
    headers: ['Cutoff start', 'Cutoff end', 'Employees', 'Gross', 'Deductions', 'Net', 'Posted by', 'Posted at'], totals: ['Gross', 'Deductions', 'Net'],
    rows: state => state.runs.filter(r => r.status === 'posted').sort((a, b) => b.start.localeCompare(a.start)).map(r => [r.start, r.end, r.rows.length, money(r.totals.gross), money(r.totals.deductions), money(r.totals.net), r.postedBy || '', r.postedAt || '']),
  },
  'gov-contributions': {
    title: 'Government contributions (monthly)', roles: ['admin', 'hr', 'payroll'], filters: ['month'],
    // Custom layout: company header with employer numbers, one line per employee, totals and remittance summary.
    custom: (store, actor, chosen, format) => {
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(chosen.month || '') ? chosen.month : localToday().slice(0, 7);
      const c = readSettings(store).company, report = monthlyContributions(store, month), rows = contributionRows(report, c.egovFee ?? 15);
      const ids = `SSS ID NO. ${c.sssEmployerNo || '—'} | PHIC ID NO. ${c.philhealthEmployerNo || '—'} | HDMF ID NO. ${c.pagibigEmployerNo || '—'}`;
      const next = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1)).toISOString().slice(0, 7);
      const status = `Payroll period ${MONTH_NAME(month)} · processed ${MONTH_NAME(next)} · ${report.recorded ? 'Recorded remittance' : report.draft ? 'Includes unposted (draft) payroll' : 'From posted payroll'}`;
      store.log(actor, 'export', 'report', 'gov-contributions', null, { format, month, rows: report.people.length });
      const filename = `gds-hr-government-contributions-${month}.${format}`;
      return format === 'xlsx'
        ? { filename, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: workbook({ [`Contributions ${month}`]: [[c.name], [MONTH_NAME(month)], [`SSS ID NO. ${c.sssEmployerNo || ''}`], [`PHIC ID NO. ${c.philhealthEmployerNo || ''}`], [`HDMF ID NO. ${c.pagibigEmployerNo || ''}`], [status], [], CONTRIBUTION_HEADERS, ...rows] }) }
        : { filename, type: 'application/pdf', body: tablePdf({ title: `${c.name} · ${MONTH_NAME(month)} · Government contributions`, subtitle: `${ids} | ${status} | Generated ${localToday()}`, ...contributionPdfTable(rows) }) };
    },
  },
  thirteenth: {
    title: '13th month ledger', roles: STAFF, subtitle: () => `Calendar year ${localToday().slice(0, 4)}`,
    headers: ['Employee ID', 'Name', 'Covered', 'Applicable basic (posted)', 'Encoded before the system', 'Total basic', 'Accrued (÷12)', 'Paid', 'Balance'], totals: ['Applicable basic (posted)', 'Encoded before the system', 'Total basic', 'Accrued (÷12)', 'Paid', 'Balance'],
    rows: state => {
      const year = localToday().slice(0, 4), rows = state.runs.filter(r => r.status === 'posted' && r.start.startsWith(year)).flatMap(r => r.rows);
      return people(state).map(e => {
        const own = rows.filter(r => r.employeeId === e.id), prior = priorBasicFor(state, e.id, year), posted = own.reduce((s, r) => s + r.applicableBasic, 0), basic = posted + prior.basic, paid = own.reduce((s, r) => s + r.earnings.thirteenth, 0) + prior.thirteenthPaid;
        const accrued = e.covered13th ? basic / 12 : 0;
        return [e.id, e.name, yesNo(e.covered13th), money(posted), money(prior.basic), money(basic), money(accrued), money(paid), money(Math.max(0, accrued - paid))];
      });
    },
  },
  deductions: {
    title: 'Company deductions', roles: STAFF,
    headers: ['Employee ID', 'Name', 'Deduction', 'Amount', 'When', 'Start', 'Until', 'Status', 'Notes'], money: ['Amount'],
    rows: state => { const name = nameOf(state), when = { 'every-cutoff': 'Every cutoff', 'second-cutoff': 'Monthly, 2nd cutoff', 'first-cutoff': 'Monthly, 1st cutoff', once: 'One time' }; return (state.deductions || []).map(d => [d.employeeId, name(d.employeeId), d.name, money(d.amount), when[d.schedule], d.startDate, d.endDate, d.active ? 'Active' : 'Paused', d.notes]); },
  },
  contributions: {
    title: 'Government contributions remittance', roles: ['admin', 'hr', 'payroll'], subtitle: () => 'Posted payroll - employee shares deducted, employer shares paid by the company',
    headers: ['Cutoff', 'Employee ID', 'Name', 'Monthly salary', 'SSS basis', 'PhilHealth basis', 'Pag-IBIG basis', 'SSS EE', 'SSS ER', 'SSS EC', 'PhilHealth EE', 'PhilHealth ER', 'Pag-IBIG EE', 'Pag-IBIG ER', 'Total EE', 'Total ER', 'Total remittance'], totals: ['SSS EE', 'SSS ER', 'SSS EC', 'PhilHealth EE', 'PhilHealth ER', 'Pag-IBIG EE', 'Pag-IBIG ER', 'Total EE', 'Total ER', 'Total remittance'],
    rows: state => state.runs.filter(r => r.status === 'posted').sort((a, b) => b.start.localeCompare(a.start)).flatMap(run => run.rows.map(r => {
      const er = r.employer || {}, ee = r.deductions, totalEE = ee.SSS + ee.PhilHealth + ee['Pag-IBIG'], totalER = r.employerTotal || 0;
      const basis = name => money(r.contributionBasis?.[name] ?? r.monthlySalary ?? 0);
      return [`${run.start} to ${run.end}`, r.employeeId, r.employeeName, money(r.monthlySalary ?? 0), basis('SSS'), basis('PhilHealth'), basis('Pag-IBIG'), money(ee.SSS), money(er.SSS || 0), money(er['SSS EC'] || 0), money(ee.PhilHealth), money(er.PhilHealth || 0), money(ee['Pag-IBIG']), money(er['Pag-IBIG'] || 0), money(totalEE), money(totalER), money(totalEE + totalER)];
    })),
  },
  holidays: {
    title: 'Holiday calendar', roles: STAFF,
    headers: ['Date', 'Holiday', 'Classification', 'Basis'],
    rows: state => state.holidays.slice().sort((a, b) => a.date.localeCompare(b.date)).map(h => [h.date, h.name, h.kind, h.basis]),
  },
  audit: {
    title: 'Audit trail', roles: ['admin', 'hr', 'payroll', 'viewer', 'maker'], subtitle: () => 'Latest 1,000 events visible to your role',
    headers: ['Time', 'User', 'Action', 'Record type', 'Affected record', 'Changes (previous → updated)'],
    rows: (state, store, actor) => visibleAudit(store, actor).map(a => [new Date(a.at).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }), a.actor, a.action, a.kind, a.recordId, auditChanges(a).map(c => `${c.field}: ${c.before} → ${c.after}`).join('; ')]),
  },
  // Employee self-service: only the signed-in employee's own records.
  'my-attendance': {
    title: 'My attendance records', roles: ['employee'], own: true,
    headers: ['Date', 'Status', 'Scheduled in', 'Time in', 'Time out', 'Approved', 'Explanation'],
    rows: (state, store, actor) => state.attendance.filter(a => a.employeeId === actor.employeeId).sort((a, b) => b.date.localeCompare(a.date)).map(a => [a.date, a.status, a.scheduledIn, a.timeIn, a.timeOut, a.approved ? 'Approved' : 'Pending HR review', a.explanation]),
  },
  'my-leaves': {
    title: 'My leave applications', roles: ['employee'], own: true,
    headers: ['Leave type', 'Start', 'End', 'Days', 'Status', 'Reason', 'Proof'],
    rows: (state, store, actor) => { const type = typeName(state); return state.leaves.filter(l => l.employeeId === actor.employeeId).sort((a, b) => b.startDate.localeCompare(a.startDate)).map(l => [type(l.typeId), l.startDate, l.endDate, l.days, l.status, l.reason, l.proofStatus || '']); },
  },
};

Object.assign(REPORTS, REPORTS_201, REPORTS_EXTRA);
export function availableReports(actor) {
  return Object.entries(REPORTS).filter(([, r]) => r.roles.includes(actor.role) && (!r.section || canReadSection(actor, r.section))).map(([key, r]) => ({ key, title: r.title, filters: r.filters || [], hr201: key in REPORTS_201, template: !!r.template, category: r.category || '' }));
}

// Report columns by heading: totals (SUM row), money (peso format) and formulas ({ heading: (row, col) => formula }).
function columnsOf(report) {
  if (report.columns) return report.columns(report.headers);
  const at = h => report.headers.indexOf(h), totals = (report.totals || []).map(at).filter(i => i >= 0);
  const money = [...new Set([...totals, ...(report.money || []).map(at).filter(i => i >= 0)])];
  const formulas = Object.fromEntries(Object.entries(report.formulas || {}).map(([h, f]) => [at(h), n => f(n, h2 => colName(at(h2)))]).filter(([i]) => i >= 0));
  return { totals, money, formulas };
}
const withTotals = (report, rows) => { const { totals } = columnsOf(report); return totals.length && rows.length ? [...rows, report.headers.map((_, j) => (j === 0 ? 'TOTAL' : totals.includes(j) ? money(rows.reduce((s, r) => s + (Number(r[j]) || 0), 0)) : ''))] : rows; };
const FILTER_LABELS = { caseStatus: 'Case status', department: 'Department', status: 'Status', from: 'From', to: 'To', month: 'Month', date: 'Date' };
export function buildReport(store, actor, key, format, filters = {}) {
  const report = REPORTS[key];
  if (!report || !['xlsx', 'pdf'].includes(format)) throw new AppError('Report not found.', 404);
  if (!report.roles.includes(actor.role) || (report.section && !canReadSection(actor, report.section))) throw new AppError('You cannot download this report.', 403);
  const chosen = Object.fromEntries(Object.entries(filters).filter(([k, v]) => (report.filters || []).includes(k) && typeof v === 'string' && v.length <= 120 && v));
  if (report.custom) return report.custom(store, actor, chosen, format);
  const state = store.read(), rows = report.rows(state, store, actor, chosen);
  const subtitle = report.own ? `${state.employees.find(e => e.id === actor.employeeId)?.name || actor.employeeId}` : report.subtitle?.() || `${rows.length} record${rows.length === 1 ? '' : 's'}`;
  const described = [subtitle, ...Object.entries(chosen).map(([k, v]) => `${FILTER_LABELS[k]}: ${v}`), `Generated ${localToday()}`, brandingLine(store)].join(' | ');
  store.log(actor, 'export', 'report', key, null, { format, rows: rows.length, filters: chosen });
  const filename = `gds-hr-${key}-${localToday()}.${format}`;
  return format === 'xlsx'
    ? { filename, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', body: workbook(report.workbook ? report.workbook(state, store, actor, chosen, { rows, described }) : { [report.title]: tableSheet({ title: report.title, description: described, headers: report.headers, rows, ...columnsOf(report) }) }) }
    : { filename, type: 'application/pdf', body: tablePdf({ title: report.title, subtitle: described, headers: report.headers, rows: withTotals(report, rows) }) };
}

// One posted payroll run as a PDF register (the Excel version already exists).
// PDF layout of the contributions report: same rows as the Excel template, figures as 1,000.00, summary labels
// (remittance and employer share) moved under Name so they read in full.
const CONTRIBUTION_PDF_HEADERS = ['#', 'Name', 'Monthly\ncompensation', 'SSS\nER', 'SSS\nEE', 'SSS\nTotal', 'PhilHealth\nbasic', 'PHIC\nER', 'PHIC\nEE', 'PHIC\nTotal', 'HDMF\nER', 'HDMF\nEE', 'HDMF\nTotal', 'SSS\nloan', 'HDMF\nloan', 'Cash\nloan', 'Adjust-\nment', 'Deductions'];
function contributionPdfTable(rows) {
  const peso = v => (typeof v === 'number' ? v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v);
  const body = rows.map(r => (r.length ? r.map((v, i) => (i === 0 ? v : peso(v))) : Array(CONTRIBUTION_PDF_HEADERS.length).fill('')));
  return { headers: CONTRIBUTION_PDF_HEADERS, rows: body, widths: [18, 124, 56, 46, 44, 48, 52, 44, 44, 48, 40, 40, 44, 38, 38, 38, 38, 54],
    rightAlign: CONTRIBUTION_PDF_HEADERS.map((_, i) => i !== 1), groups: [{ label: 'SSS', from: 3, to: 5 }, { label: 'PhilHealth', from: 6, to: 9 }, { label: 'Pag-IBIG (HDMF)', from: 10, to: 12 }, { label: 'Loans', from: 13, to: 15 }] };
}
export function payrollRunPdf(run) {
  // Figures as 1,000.00, right-aligned; two-line headings so every column stays readable.
  const peso = n => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Days present (regular workdays) and holiday days apart; Basic = regular days (+ leave pay); Holiday pay = holidays
  // credited + holiday-work premium; Overtime = overtime, rest day and night differential (src/holiday-pay.mjs).
  const headers = ['Employee\nID', 'Name', 'Days\npresent', 'Holiday\ndays', 'Basic', 'Overtime', 'Holiday\npay', 'Gross', 'SSS', 'PhilHealth', 'Pag-IBIG', 'Tax', 'Undertime', 'Loans', 'Other', 'Total\ndeductions', 'Net\nsalary'];
  const loans = d => (d.loans || 0) + (d.sssLoan || 0) + (d.pagibigLoan || 0) + (d.salaryDeduction || 0), other = d => (d.other || 0) + (d.absence || 0);
  const values = r => { const h = holidaySplit(r); return [h.regularBasic + (r.earnings.leavePay || 0), h.overtime, h.holidayPay, r.gross, r.deductions.SSS, r.deductions.PhilHealth, r.deductions['Pag-IBIG'], r.deductions.tax, r.deductions.undertime, loans(r.deductions), other(r.deductions), r.totalDeductions, r.net]; };
  const sorted = run.rows.slice().sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en', { sensitivity: 'base' }));
  const rows = sorted.map(r => { const h = holidaySplit(r); return [r.employeeId, r.employeeName, Number(h.regularDays).toLocaleString('en-US', { maximumFractionDigits: 2 }), String(h.holidayDays), ...values(r).map(peso)]; });
  const sums = sorted.reduce((tot, r) => values(r).map((v, i) => tot[i] + (v || 0)), Array(13).fill(0));
  rows.push(['', 'TOTAL', '', '', ...sums.map(peso)]);
  const day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const php = n => `PHP ${peso(n)}`;
  return tablePdf({ title: 'Payroll Register', subtitle: `Payroll register for the period ${run.start} to ${run.end} - ${run.status === 'posted' ? `Posted by ${run.postedBy || ''}` : 'Preview'}`, headers, rows, totalRows: 1,
    widths: [44, 112, 36, 34, 52, 48, 46, 56, 44, 48, 44, 32, 44, 40, 44, 62, 66], groups: [{ label: 'Deductions', from: 8, to: 14 }], emphasis: [16],
    theme: 'navy', details: 'Payroll Details', band: [{ label: 'Payroll Period', value: `${day(run.start)} - ${day(run.end)}` }, { label: 'Total Employees', value: String(run.rows.length) }],
    summary: [{ label: 'Total Gross', value: php(sums[3]) }, { label: 'Total Deductions', value: php(sums[11]) }, { label: 'Net Salary', value: php(sums[12]) }, { label: 'Total Employees', value: String(run.rows.length) }] });
}
