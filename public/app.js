const brandLogo = '/gds-logo.png'; // 菲龍集團 GDS Capital logo (white background)
import { createProfileView } from './profiles.js';
import { setStaffNames, who, passkeyGet, passkeySupported, screenLockHere, mountFeishuLink } from './hr-common.js';
let screenLockAsked = false;   // the sign-in page asks for the phone's screen lock once per app opening
import { initMessages, messagesButton, messagesChanged, messagesSignedIn, messagesSignedOut } from './messages.js';
import { createPortal } from './portal.js';
import { contributionsSection, renderCalculation } from './contributions.js';
import { setupInstall, offerInstall } from './install.js';
import { welcomeScene, welcomeCulture } from './welcome.js';
import { createTimecard } from './timecard.js';
import { createAttendanceImport } from './attendance-import.js';
import { createContributionEditor } from './contribution-basis.js';
import { createFiles } from './hr-files.js';
import { createDashboard } from './hr-dashboard.js';
import { createMemos } from './hr-memos.js';
import { createTrainings } from './hr-trainings.js';
import { createAdmin } from './hr-admin.js';
import { createPortalHr } from './portal-hr.js';
import { createBreakdown } from './payroll-breakdown.js';
import { createLoansPage } from './loans-ui.js';
import { createThirteenthPage } from './thirteenth-ui.js';
import { monthSheet } from './attendance-month.js';
import { createContributionsPage } from './contributions-ui.js';
import { createOvertimeUi } from './overtime-ui.js';
const app = document.querySelector('#app'), dialog = document.querySelector('#dialog');
// Salary day of a cutoff: 1st-15th → the 22nd; 16th-end → the 8th of the next month (same rule as src/paydays.mjs).
const payDateFor = (start, end) => { const y = Number(start.slice(0, 4)), m = Number(start.slice(5, 7)); if (start.slice(8, 10) === '01' && Number(end.slice(8, 10)) <= 15) return `${start.slice(0, 7)}-22`; return `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-08`; };
// Names are capitalized word by word as soon as a name box is left (the server applies the same rule on save).
const NAME_INPUT = /^(personal\.(firstName|middleName|lastName|suffix|preferredName)|emergency\.name|spouseName|fatherName|motherName|childName.*)$/;
const titleCase = value => value.trim().split(/\s+/).filter(Boolean).map(w => (/^(i{1,3}|iv|v|vi{0,3}|ix|x)\.?$/i.test(w) ? w.toUpperCase() : w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (_, s, c) => s + c.toUpperCase()))).join(' ');
document.addEventListener('focusout', event => {
  const input = event.target;
  if (input instanceof HTMLInputElement && NAME_INPUT.test(input.name) && input.value.trim()) { const v = titleCase(input.value); if (v !== input.value) { input.value = v; input.dispatchEvent(new Event('input', { bubbles: true })); } }
});
const money = n => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2 }).format(n || 0);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
// The last account signed in on this device (username only); see quickSignIn().
const lastUser = { get: () => { try { return localStorage.getItem('hr-last-user') || ''; } catch { return ''; } }, set: v => { try { if (v) localStorage.setItem('hr-last-user', v); else localStorage.removeItem('hr-last-user'); } catch { /* storage unavailable: full form */ } } };
const label = key => key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
const uid = () => crypto.randomUUID();
let auth, state, balances = [], page = 'dashboard', hrContext = null, currentRun = null, filter = '', subtab = 'requests';
let employeeStatusFilter = 'All Employees';
let requestToOpen = '';   // AR reference to open when Attendance → Requests is reached from the bell
let attendanceView = 'month'; // 'month' (monthly sheet), 'records' (one day, all employees) or 'timecard' (one employee beside pay)
let attendanceMonth = '';      // Attendance → Monthly: YYYY-MM shown (blank = this month)
let balCompany = '', balStatus = 'active';   // Leave → Balances filters: subsidiary ('' = all) and active / inactive / ''
let payrollEmployee = '', attCompany = '';   // attCompany: subsidiary filter on the attendance pages   // '' = all, an employee ID, or 'company:<subsidiary>'
// Subsidiaries with employees on payroll; a company payroll is generated, totalled and finalized on its own.
const companies = () => [...new Set([...(hrContext?.departments || []), ...state.employees.filter(e => !e.archived && e.department).map(e => e.department)])].sort();
const scopeIds = scope => (!scope ? null : scope.startsWith('company:') ? state.employees.filter(e => !e.draft && !e.archived && e.department === scope.slice(8)).map(e => e.id) : [scope]);
let computationContext = null; // the payroll computation being reviewed, reopened after an adjustment is saved // '' = all employees; otherwise the one Employee ID being calculated
let holidayYear = '';   // Holiday calendar: year shown (blank = this year)
let annualYear = null;   // the year to open on the 13th Month Pay details page
let recordsDate = '';   // Attendance → Daily records: the date shown (blank = today)
let employeeData = null, liveData = null, eventStream = null, liveTimer = null, liveUser = null, refreshTimer = null;
initMessages({ api, esc, toast });
const portal = createPortal({ api, esc, money, table, toast, openDialog, dialog, refresh, render, app, today, brandLogo, portalHr: createPortalHr({ api, esc, openDialog, dialog, table: (h, r, empty = 'Nothing to show yet.') => table(h, r, empty), toast, confirm: (title, message) => openDialog(title, `<div class="dialog-body confirm-box"><p class="confirm-icon" aria-hidden="true">✅</p><p>${message}</p></div>`, '<div class="dialog-foot"><button class="primary" data-close>OK</button></div>') }), onSecurityReset: () => { auth = { user: null }; dialog.close(); renderLogin(); }, reloadAccount: account });
const contributionEditor = createContributionEditor({ api, esc, money, table, badge, toast, openDialog, dialog });
const attendanceImport = createAttendanceImport({ api, esc, table, badge, toast, openDialog, dialog, refresh, render: () => render(), getState: () => state });
const timecard = createTimecard({ api, esc, money, badge, table, getState: () => state, canEdit: kind => canEdit(kind), editButton, cutoffDefaults }); // canEdit is defined below; look it up when used
const profiles = createProfileView({ api, esc, money, table, shell, heading, toast, refresh, today, openContributions: id => contributionEditor.open(id), isActive: () => page === 'profile', canEditMaster: () => canEdit('employees'), editMaster: id => edit('employees', id), openTimecard: id => { timecard.setEmployee(id); attendanceView = 'timecard'; page = 'attendance'; render(); }, openPayroll: async id => { payrollEmployee = id; const p = cutoffDefaults(); currentRun = await api('/payroll/preview', { start: p.start, end: p.end, pay13th: false, employeeIds: [id] }); page = 'payroll'; render(); }, openDirectory: () => { page = 'employees'; render(); }, openRun: async id => { currentRun = await api(`/runs/${id}`); page = 'payroll'; render(); } });
const names = { basic: 'Basic salary', leavePay: 'Leave pay', regularOT: 'Regular OT', restDay: 'Rest day pay', restOT: 'Rest day OT', nsd: 'Night shift differential', specialHoliday: 'Special holiday pay', specialOT: 'Special holiday OT', regularHoliday: 'Regular / double holiday pay', regularHolidayOT: 'Regular / double holiday OT', otherHoliday: 'Other holiday pay', otherOT: 'Other holiday OT', thirteenth: '13th month paid', absence: 'Unpaid leave / absence', loans: 'Loan deductions', sssLoan: 'SSS loan', pagibigLoan: 'Pag-IBIG loan', salaryDeduction: 'Salary loan', tax: 'Withholding tax', other: 'Other authorized deductions' };
Object.assign(names, { SSS: 'SSS', PhilHealth: 'PhilHealth', 'Pag-IBIG': 'Pag-IBIG' });
const canEdit = kind => ({ employees: ['admin', 'hr'], attendance: ['admin', 'hr'], leaves: ['admin', 'hr'], holidays: ['admin', 'hr'], leaveTypes: ['admin'], rules: ['admin', 'hr'], loans: ['admin', 'payroll'], adjustments: ['admin', 'payroll', 'hr'], deductions: ['admin', 'hr'] })[kind]?.includes(auth.user.role);
async function api(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`/api${path}`, { method, credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': auth?.csrf || '' }, body: body ? JSON.stringify(body) : undefined });
  // A reply that is not JSON (connection cut, tunnel or proxy error page) gets a readable message instead of a parse error.
  const data = await res.json().catch(() => null);
  if (!data) throw new Error(res.ok ? 'The server sent an unreadable reply. Refresh the page and check whether it was saved.' : `The server did not complete the request (error ${res.status}). Check your connection and try again; for uploads, use a PDF, JPG or PNG up to 5 MB.`);
  if (!res.ok) {
    if (res.status === 401 && path !== '/login') { auth = { user: null }; renderLogin(); }
    throw new Error(data.error || 'Request failed.');
  }
  return data;
}
let toastTimer;
// Messages show above an open window: the message box moves into the open dialog (dialogs sit above the page), and back after.
// A window that redraws its contents takes the box with it, so it is recreated when missing.
// "Last, First Middle" -> "First Middle Last".
const fullName = name => { const [last, first] = String(name || '').split(',').map(x => x.trim()); return first ? `${first} ${last}` : String(name || ''); };
// Messages always show on top, even over an open window: the message box is a popover, which the browser keeps
// above dialogs. It stays in the page body, so a window redrawing its contents cannot remove it.
function toast(text) {
  let node = document.querySelector('#toast');
  if (!node) { node = document.createElement('div'); node.id = 'toast'; node.setAttribute('role', 'status'); node.setAttribute('aria-live', 'polite'); document.body.append(node); }
  if (node.parentElement !== document.body) document.body.append(node);
  node.textContent = text; node.classList.add('visible');
  if (node.showPopover) { node.setAttribute('popover', 'manual'); try { node.hidePopover(); } catch { /* not shown yet */ } node.showPopover(); }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { node.classList.remove('visible'); try { node.hidePopover?.(); } catch { /* already hidden */ } }, 6000);
}
async function refresh() {
  messagesSignedIn();
  try { setStaffNames(await api('/staff-names')); } catch { /* names are a convenience; usernames still show */ }
  const user = auth?.user; if (!user || user.mustChangePassword || user.mfaRequired) return;   // nothing loads until a default password is replaced
  if (user.role === 'employee') { api('/branding').then(b => applyTheme(b.theme)).catch(() => {}); const data = await api('/me/dashboard'); if (auth?.user?.id === user.id) employeeData = data; return; }
  hrContext = await api('/hr/context'); applyTheme(hrContext.company.theme);
  if (!LEGACY.includes(user.role)) { state = { employees: [], runs: [], leaves: [], loans: [], attendance: [], rules: [], leaveTypes: [], holidays: [], adjustments: [], deductions: [] }; return; }
  const data = await api('/state'); if (auth?.user?.id !== user.id) return; state = data.state; balances = data.balances;
  if (['admin', 'hr'].includes(user.role)) liveData = await api('/live');
}
function stopLive() { eventStream?.close(); eventStream = null; clearInterval(liveTimer); clearTimeout(refreshTimer); liveUser = null; }
function startLive() {
  if (!auth?.user || liveUser === auth.user.id) return;
  stopLive(); liveUser = auth.user.id;
  const update = async () => {
    try {
      await refresh();
      const editing = dialog.open || portal.isEditing() || document.activeElement?.matches('input,select,textarea');
      if (!editing && page === 'dashboard' && liveData && document.querySelector('#dash-live')) document.querySelector('#dash-live').innerHTML = portal.live(liveData, { countsOnly: true });   // live attendance in place
      else if (!editing && (auth?.user?.role === 'employee' || ['overview', 'live', 'attendance', 'leave', 'employees'].includes(page))) render();
      else { const indicator = document.querySelector('#portal-sync'); if (indicator) indicator.textContent = '● Updates received · your form is preserved'; }
    } catch { const indicator = document.querySelector('#portal-sync'); if (indicator) indicator.textContent = 'Connection interrupted · reconnecting'; }
  };
  eventStream = new EventSource('/api/events');
  eventStream.addEventListener('change', () => { clearTimeout(refreshTimer); refreshTimer = setTimeout(update, 120); });
  eventStream.addEventListener('chat', () => messagesChanged());
  eventStream.addEventListener('ready', () => { document.querySelectorAll('.sync-label').forEach(indicator => { indicator.textContent = '● Connected to live updates'; }); });
  eventStream.addEventListener('error', () => { document.querySelectorAll('.sync-label').forEach(indicator => { indicator.textContent = 'Connection interrupted · reconnecting…'; }); });
  liveTimer = setInterval(update, 20000);
}
function badge(text, kind = '') { return `<span class="badge ${kind}">${esc(text)}</span>`; }
function employee(id) { const e = state.employees.find(e => e.id === id); return `<span class="name">${esc(e?.name || id)}</span><small>${esc(id)}</small>`; }
function table(headers, rows, empty = 'No records yet. Add your first record to get started.') {
  return `<div class="scroll-table"><table><thead><tr>${headers.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.length ? rows.map(r => `<tr>${r.map(c => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${headers.length}" class="empty"><strong>Nothing here yet</strong>${esc(empty)}</td></tr>`}</tbody></table></div>`;
}
function card(title, value, foot, featured = false) { return `<div class="card ${featured ? 'featured' : ''}"><div class="card-label">${title}<span class="tiny-icon">↗</span></div><div class="card-value number">${value}</div><div class="card-foot">${foot}</div></div>`; }
function heading(title, subtitle, actions = '') { const parent = auth?.user && groupOf(page); return `<div class="page-heading"><div><div class="eyebrow">${parent ? `<nav aria-label="Breadcrumb" class="breadcrumb">${esc(parent.label)} › <span aria-current="page">${esc(navGroups().flatMap(g => g[1]).find(n => n[0] === page)?.[1] || '')}</span></nav>` : 'People operations'}</div><h1>${title}</h1>${subtitle ? `<p class="sub">${subtitle}</p>` : ''}</div><div class="actions">${actions}</div></div>`; }
function editButton(kind, id) { return canEdit(kind) ? `<button class="small" data-edit="${kind}" data-id="${esc(id)}">Review / edit</button>` : ''; }
function addButton(kind, text = 'Add record') { return canEdit(kind) ? `<button class="primary" data-add="${kind}">＋ ${text}</button>` : ''; }
function searchToolbar(extra = '') { return `<div class="toolbar">${extra}<label class="search">Search records<input type="search" id="search" value="${esc(filter)}" placeholder="Employee name, ID, or keyword…"></label></div>`; }
function filtered(list) { return list.filter(x => JSON.stringify({ ...x, employeeName: state.employees.find(e => e.id === x.employeeId)?.name }).toLowerCase().includes(filter.toLowerCase())); }
const navigationIcons = {"overview":"<rect x=\"3\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"3\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"3\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/><rect x=\"14\" y=\"14\" width=\"7\" height=\"7\" rx=\"1\"/>","employees":"<circle cx=\"9\" cy=\"8\" r=\"3\"/><path d=\"M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M18 15a5 5 0 0 1 3 5\"/>","live":"<path d=\"M2 12h4l3-8 6 16 3-8h4\"/>","attendance":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 6v6l4 2\"/>","leave":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M8 3v4M16 3v4M3 11h18m-13 5 3 3 5-5\"/>","payroll":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M7 15h4M7 18h7\"/>","loans":"<path d=\"M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4\"/>","annual":"<path d=\"M12 3 3 8l9 5 9-5-9-5ZM3 12l9 5 9-5M3 16l9 5 9-5\"/>","holidays":"<rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M8 3v4M16 3v4M3 11h18M8 15h2M14 15h2M8 18h2\"/>","rules":"<path d=\"M4 6h16M4 12h16M4 18h16\"/><circle cx=\"8\" cy=\"6\" r=\"2\"/><circle cx=\"16\" cy=\"12\" r=\"2\"/><circle cx=\"10\" cy=\"18\" r=\"2\"/>","audit":"<path d=\"M3 11a9 9 0 1 1 2.6 7M3 4v7h7M12 7v5l3 2\"/>"};
navigationIcons.contributions = '<path d="M3 21h18"/><path d="M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6"/>';
navigationIcons.bir1601c = '<path d="M6 3h9l3 3v15H6z"/><path d="M9 9h6M9 13h6M9 17h3"/>';
navigationIcons.discipline = '<path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0zM8 21h8"/>';
navigationIcons.deductions = '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 12h8"/>';
navigationIcons.reports = '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M4 17v3h16v-3"/>';
const LEGACY = ['admin', 'hr', 'payroll', 'viewer'], HR_TEAM = ['admin', 'hr', 'hr_staff', 'maker'];
Object.assign(navigationIcons, {
  dashboard: navigationIcons.overview,
  files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  benefits: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  datasheets: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  memos: '<path d="M4 5h16v11H8l-4 4z"/><path d="M8 9h8M8 12h5"/>',
  trainings: '<path d="m2 9 10-5 10 5-10 5z"/><path d="M6 11v5c3 2 9 2 12 0v-5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>',
});
// Sidebar sections. A section with `group` is one expandable parent menu; its pages keep their own screens and routes.
const PAY_GROUP = { id: 'payroll-attendance', label: 'Payroll & Attendance', icon: 'payroll' };
function navGroups() {
  const role = auth.user.role, legacy = LEGACY.includes(role);
  const payItems = legacy ? [['attendance', 'Attendance'], ['leave', 'Leave Management'], ['payroll', 'Payroll & 13th Month'], ['loans', 'Employee Loans'], ...(['admin', 'hr', 'payroll'].includes(role) ? [['contributions', 'Government Contributions']] : []), ['benefits', 'Benefits'], ['bir1601c', 'BIR 1601-C'], ['holidays', 'Holiday Calendar'], ['rules', 'Rules & Rates']] : [];
  return [
    ['', [['dashboard', 'Dashboard'], ...(['admin', 'hr', 'hr_staff', 'maker', 'dept_manager'].includes(role) ? [['myapprovals', 'My approvals']] : [])]],
    ['Employee Hub', [['files', 'Employee 201 Files'], ...(HR_TEAM.includes(role) ? [['datasheets', 'Data Sheet Submissions']] : []), ['memos', 'Memos'], ...(['admin', 'hr', 'viewer'].includes(role) ? [['discipline', 'Due Process & Discipline']] : []), ...(['admin', 'hr', 'hr_staff', 'payroll', 'viewer'].includes(role) ? [['movements', 'Movements & clearance']] : []), ['trainings', 'Trainings']]],
    ...(payItems.length ? [['', payItems, PAY_GROUP]] : []),   // hidden entirely when the role may open none of them
    ['Account & System', [['reports', 'Reports'], ...(legacy || role === 'maker' ? [['audit', 'Audit trail']] : []), ...(['admin', 'hr', 'viewer', 'payroll'].includes(role) ? [['approvals', 'Approval matrix']] : []), ...(role === 'admin' ? [['users', 'Users & roles'], ['settings', 'Settings']] : [])]],
  ];
}
const groupOf = id => navGroups().find(g => g[2] && g[1].some(([key]) => key === ({ deductions: 'loans', annual: 'payroll' }[id] || id)))?.[2] || null;
let payGroupOpen = (() => { try { return localStorage.getItem('hr-nav-pay') === 'open'; } catch { return false; } })();
let mobileDrawer = false;
let sidebarCollapsed = (() => { try { return localStorage.getItem('hr-sidebar') === 'collapsed'; } catch { return false; } })();
function applyTheme(theme) { document.documentElement.dataset.theme = theme === 'forest' ? 'forest' : 'gds'; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'forest' ? '#0f3a26' : '#161616'); }
// Top bar (Nov 25, 2026 design): icons, live Philippine date / time, global search (Ctrl + K).
const tbSvg = d => `<svg class="tb-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TB = {
  menu: tbSvg('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>'),
  search: tbSvg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  cal: tbSvg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01M16 17h.01"/>'),
  pin: tbSvg('<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11Z"/><circle cx="12" cy="10" r="2.4"/>'),
  chev: '<svg class="tb2-chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m7 10 5 5 5-5"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg>',
};
const tbFmt = opts => new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila', ...opts });
const tbDate = () => tbFmt({ month: 'short', day: 'numeric', year: 'numeric' });
const tbTime = () => `${tbFmt({ weekday: 'short' })}, ${tbFmt({ hour: 'numeric', minute: '2-digit' })}`;
const tbLong = () => tbFmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
let tbClock = null, tbPeople = null;
function tbTick() {
  const set = (sel, text) => document.querySelectorAll(sel).forEach(el => { if (el.textContent !== text) el.textContent = text; });
  set('[data-tb-date]', tbDate()); set('[data-tb-time]', tbTime()); set('[data-tb-long]', tbLong());
}
function searchItems(q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hit = text => words.every(w => text.toLowerCase().includes(w));
  const modules = navGroups().flatMap(([label, items, group]) => items.map(([id, name]) => ({ kind: 'Module', id, name, sub: group?.label || label || 'Menu' })))
    .filter(m => hit(`${m.name} ${m.sub}`));
  const people = (tbPeople || []).filter(p => !p.archived && hit(`${p.name} ${p.number || ''} ${p.id} ${p.position || ''} ${p.department || ''}`))
    .slice(0, 6).map(p => ({ kind: 'Employee', id: p.id, name: p.name, sub: [p.number || p.id, p.position, p.department].filter(Boolean).join(' · ') }));
  const reports = modules.filter(m => /report|contribution|1601|13th|payslip|payroll/i.test(m.name)).map(m => ({ ...m, kind: 'Report' }));
  return [...people, ...modules.filter(m => !reports.some(r => r.id === m.id)).slice(0, 6), ...reports.slice(0, 4)];
}
function mountTopbar() {
  if (!tbClock) tbClock = setInterval(tbTick, 15000);
  const box = document.querySelector('[data-global-search]'), list = document.querySelector('[data-search-results]');
  if (!box || !list) return;
  let items = [], active = 0;
  const close = () => { list.classList.add('hidden'); box.setAttribute('aria-expanded', 'false'); };
  const draw = () => {
    const q = box.value.trim();
    if (!q) { close(); return; }
    items = searchItems(q); active = 0;
    list.innerHTML = items.length ? items.map((it, i) => `<button type="button" role="option" class="tb2-hit${i === active ? ' active' : ''}" data-hit="${i}"><em>${esc(it.kind)}</em><span><strong>${esc(it.name)}</strong><small>${esc(it.sub)}</small></span></button>`).join('') : '<p class="tb2-none">No match. Try a name, Employee ID or a module such as Leave or Payroll.</p>';
    list.classList.remove('hidden'); box.setAttribute('aria-expanded', 'true');
  };
  const pick = i => { const it = items[i]; if (!it) return; box.value = ''; close(); mobileDrawer = false; goTo(it.kind === 'Employee' ? { page: 'employee201', id: it.id } : { page: it.id }); };
  box.addEventListener('focus', () => { if (tbPeople === null) { tbPeople = []; api('/hr/employees').then(p => { tbPeople = Array.isArray(p) ? p : []; if (box.value.trim()) draw(); }).catch(() => { tbPeople = []; }); } });
  box.addEventListener('input', draw);
  box.addEventListener('keydown', e => {
    if (e.key === 'Escape') { box.value = ''; close(); box.blur(); return; }
    if (!items.length || list.classList.contains('hidden')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length; list.querySelectorAll('.tb2-hit').forEach((el, i) => el.classList.toggle('active', i === active)); }
    if (e.key === 'Enter') { e.preventDefault(); pick(active); }
  });
  list.addEventListener('mousedown', e => { const h = e.target.closest('[data-hit]'); if (h) { e.preventDefault(); pick(Number(h.dataset.hit)); } });
  box.addEventListener('blur', () => setTimeout(close, 120));
}
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { const box = document.querySelector('[data-global-search]'); if (box) { e.preventDefault(); box.focus(); box.select(); } }
});
document.addEventListener('click', e => {
  if (e.target.closest('[data-go-back]')) { history.length > 1 ? history.back() : goTo({ page: 'dashboard' }); return; }
  document.querySelectorAll('.tb2-pill[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.tb2-pop [data-nav]')) d.open = false; });
});
function shell(content) {
  if (auth.demo) content = '<div class="notice">Preview workspace · Payroll settings and figures are sample data. Changes here do not update the live HR database.</div>' + content;
  const groups = navGroups(), parent = groupOf(page);
  if (parent) payGroupOpen = true;   // a module opened by link, refresh or back/forward shows its menu
  const company = hrContext?.company || { name: 'GDS CAPITAL INC.', systemTitle: 'HR 201 File & Employee Management System' };
  const icon = id => `<span class="symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">${navigationIcons[id] || ''}</svg></span>`;
  app.innerHTML = `<div class="shell ${sidebarCollapsed ? 'collapsed' : ''} ${mobileDrawer ? 'drawer-open' : ''}"><div class="drawer-backdrop" data-close-drawer aria-hidden="true"></div><aside class="sidebar" id="main-menu" aria-label="Main menu"><div class="brand sb-brand"><span class="sb-logo"><img class="brand-logo" src="${brandLogo}" alt="${esc(company.name)} logo" width="661" height="245"></span><span class="sb-name"><small>HR &amp; Payroll</small></span></div>
    <nav class="nav" aria-label="HR navigation">${groups.map(([label, all, group]) => { const items = all;
      const item = ([id, name], sub = false) => `<button data-nav="${id}" class="${sub ? 'nav-child ' : ''}${page === id || (id === 'files' && page === 'employee201') || (id === 'loans' && page === 'deductions') || (id === 'payroll' && page === 'annual') ? 'active' : ''}" ${page === id ? 'aria-current="page"' : ''} title="${esc(name)}">${icon(id)}<span class="nav-text">${esc(name)}</span></button>`;
      if (!group) return `${label ? `<div class="nav-label">${esc(label)}</div>` : ''}${items.map(i => item(i)).join('')}`;
      const childActive = items.some(([id]) => id === page);
      return `<div class="nav-group ${payGroupOpen ? 'open' : ''}"><button class="nav-parent ${childActive ? 'has-active' : ''}" data-nav-group="${group.id}" aria-expanded="${payGroupOpen}" aria-controls="nav-${group.id}" title="${esc(group.label)}">${icon(group.icon)}<span class="nav-text">${esc(group.label)}</span><span class="nav-chevron" aria-hidden="true"></span></button><div class="nav-sub" id="nav-${group.id}" role="group" aria-label="${esc(group.label)}"><div class="nav-sub-inner">${items.map(i => item(i, true)).join('')}</div></div></div>`;
    }).join('')}<button class="nav-signout" data-signout title="Sign out"><span class="symbol" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M15 16l4-4-4-4M19 12H9"/></svg></span><span class="nav-text">Sign Out</span></button></nav>
    <div class="sidebar-bottom sb-foot"><button class="sb-icon" data-toggle-sidebar title="Collapse menu" aria-label="Collapse menu"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m11 17-5-5 5-5M18 17l-5-5 5-5"/></svg></button></div></aside>
    <main class="main"><header class="topbar tb2"><span class="tb2-menu"><button class="icon-button" data-toggle-sidebar aria-controls="main-menu" aria-label="${sidebarCollapsed ? 'Expand' : 'Collapse'} menu" aria-expanded="${!sidebarCollapsed}">${TB.menu}</button><button class="icon-button drawer-toggle" data-open-drawer aria-controls="main-menu" aria-label="Open menu" aria-expanded="${mobileDrawer}">${TB.menu}</button></span>
      <span class="topbar-user"><details class="tb2-pill optional"><summary aria-label="Date and time">${TB.cal}<span class="tb2-two"><strong data-tb-date>${esc(tbDate())}</strong><small data-tb-time>${esc(tbTime())}</small></span>${TB.chev}</summary><div class="tb2-pop"><strong data-tb-long>${esc(tbLong())}</strong><p>Philippine Time. Attendance is timed by the server.</p>${navGroups().some(g => g[1].some(([k]) => k === 'holidays')) ? '<button class="small" data-nav="holidays">Open holiday calendar</button>' : ''}</div></details><details class="tb2-pill optional"><summary aria-label="Time zone">${TB.pin}<span class="tb2-two"><strong>Asia/Manila</strong><small>GMT +8</small></span>${TB.chev}</summary><div class="tb2-pop"><strong>Asia/Manila (GMT +8)</strong><p>Every date and time in TimeHub uses Philippine Time, whatever the time zone of this device.</p></div></details><span class="tb2-sep" aria-hidden="true"></span>${messagesButton()}<span class="bell-wrap"><button class="small icon-button tb-btn tb-bell" data-bell aria-label="Notifications" aria-haspopup="true"><svg class="tb-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20a2 2 0 0 0 4 0"/><path d="M12 3v2"/></svg><span class="bell-count hidden" data-bell-count></span></button><div class="bell-menu hidden" data-bell-menu role="menu"></div></span>
      <span class="tb2-sep" aria-hidden="true"></span><details class="tb-account"><summary title="Account" aria-label="Account menu"><span class="tb-avatar">${esc((who(auth.user.username).match(/\b\w/g) || ['?']).slice(0, 2).join('').toUpperCase())}</span><span class="user-meta"><strong>${esc(who(auth.user.username))}</strong><small>${esc(hrContext?.roleLabel || auth.user.role)}</small></span>${TB.chev}</summary><div class="tb-menu" role="menu"><button role="menuitem" data-my-account>My account</button>${auth.user.role === 'admin' ? '<button role="menuitem" data-account>Account &amp; access</button>' : ''}<button role="menuitem" data-signout>Sign out</button></div></details></span>
      <button class="tb2-swoosh" data-go-back aria-label="Go back" title="Go back">${TB.back}</button></header>
    <div class="content">${content}</div></main></div>`;
  loadBell();
  mountTopbar();
  syncRoute();
}
let bellItems = [];
// Bell → documents to review: bring the employee's Review buttons into view and mark them.
// Bell → Attendance → Explanations: scroll to the section the item is about and outline its rows (late arrivals still
// waiting for the employee's explanation, or explanations to review).
let explanationFocus = null;
function showExplanationFocus(box) {
  const focus = explanationFocus; explanationFocus = null;
  if (!focus) return;
  const section = box.querySelector(focus.focus === 'review' ? '[data-expl-review]' : '[data-expl-waiting]');
  if (!section) return;
  const rows = focus.focus === 'waiting' ? [...section.querySelectorAll('[data-expl-date]')].filter(s => !focus.dates?.length || focus.dates.includes(s.dataset.explDate)).map(s => s.closest('tr')).filter(Boolean) : [];
  if (focus.focus === 'waiting' && !rows.length) toast('These late arrivals have been explained since.');
  if (rows.some(r => r.hidden)) section.querySelectorAll('[data-wfe-row]').forEach(r => { r.hidden = false; });   // paged list: show every row
  rows.forEach(r => r.classList.add('bell-target'));
  (rows[0] || section).scrollIntoView({ block: 'center' });
}
function showReviewButtons() {
  const buttons = [...document.querySelectorAll('[data-review]')];
  if (!buttons.length) { window.scrollTo({ top: 0 }); toast('Nothing is waiting for review in this 201 file any more.'); return; }
  buttons.forEach(b => b.classList.add('bell-target'));
  buttons[0].scrollIntoView({ block: 'center' }); buttons[0].focus({ preventScroll: true });
}
const bellKey = () => `gds-hr-bell-seen:${auth?.user?.id || ''}`;
function bellSeen() { try { return JSON.parse(localStorage.getItem(bellKey()) || '[]'); } catch { return []; } }
function markBellSeen() { try { localStorage.setItem(bellKey(), JSON.stringify(bellItems.map(item => item.text))); } catch { /* storage unavailable: the number stays */ } document.querySelector('[data-bell-count]')?.classList.add('hidden'); }
// The bell list is counted live on the server; it is refreshed on every page draw, on opening and every minute.
setInterval(() => { if (document.visibilityState === 'visible') loadBell(); }, 60000);
async function loadBell() {
  if (!hrContext) return;
  try {
    const n = await api('/hr/notifications'); bellItems = n.items;
    const badgeNode = document.querySelector('[data-bell-count]'); if (!badgeNode) return;
    // The number counts items not yet seen: opening the bell clears it until something new arrives.
    const seen = bellSeen(), unread = bellItems.filter(item => !seen.includes(item.text)).length;
    badgeNode.textContent = unread; badgeNode.classList.toggle('hidden', !unread);
  } catch { /* the bell is optional; pages still work */ }
}
const hrCtx = {
  api, esc, money, table, badge, toast, openDialog, dialog, heading, today,
  shell: html => shell(html),
  context: () => hrContext, legacy: () => LEGACY.includes(auth.user.role),
  livePanel: () => (liveData ? portal.live(liveData, { countsOnly: true }) : ''),   // Live attendance on the dashboard (HR and Admin)
  legacyGlance: () => ({ leave: state.leaves.filter(l => l.status === 'pending').length, net: state.runs.at(-1)?.totals?.net || 0, loans: state.loans.reduce((s, l) => s + l.balance, 0) }),
  setPage: p => { page = p; }, refresh: () => refresh(), daysAgo: n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10),
  go: nav => goTo(nav), quick: kind => (kind === 'employee' ? files.addEmployee() : kind === 'memo' ? memos.create() : trainings.create()),
  openLegacyProfile: async id => { page = 'profile'; await profiles.open(id, 'personal'); },
  editPay: id => edit('employees', id),
  reloadContext: async () => { hrContext = await api('/hr/context'); applyTheme(hrContext.company.theme); },
  openAccounts: () => account(),
  getState: () => state,   // attendance records for the dashboard analytics (HR workspace roles)
};
// New interface versions reach every account: the tab notices, then refreshes at the next safe moment
// (page change) or when the user chooses, never while a dialog or unsaved form is open.
let loadedVersion = null, updateReady = false;
async function checkVersion() {
  try {
    const { version } = await fetch('/api/version', { cache: 'no-store' }).then(r => r.json());
    if (!loadedVersion) { loadedVersion = version; return; }
    // On the sign-in screen nothing can be lost: load the new version at once (unless someone is typing there).
    if (version !== loadedVersion && !auth?.user && !document.activeElement?.matches('input,textarea') && !document.querySelector('#login-form [name=password]')?.value) { location.reload(); return; }
    if (version !== loadedVersion && !updateReady) {
      updateReady = true;
      const bar = document.createElement('div'); bar.className = 'update-bar'; bar.setAttribute('role', 'status');
      bar.innerHTML = '<span>A new version of the HR system is ready. It loads when you change page.</span><button class="small primary" data-update-now>Update now</button>';
      document.body.append(bar);
    }
  } catch { /* offline: try again later */ }
}
function safeToReload() { return !dialog.open && !portal.isEditing() && !document.activeElement?.matches('input,textarea,select'); }
checkVersion(); setInterval(checkVersion, 60000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) checkVersion(); });
let routing = false;
function routeFor() { return page === 'employee201' && files.currentId() ? `#/employee201/${encodeURIComponent(files.currentId())}` : `#/${page}`; }
function syncRoute() {
  if (routing || !auth?.user || auth.user.role === 'employee') return;
  const target = routeFor();
  if (location.hash !== target) history[location.hash.startsWith('#/') ? 'pushState' : 'replaceState'](null, '', target);
}
function readRoute() {
  const m = /^#\/([a-z0-9-]+)(?:\/(.+))?$/.exec(location.hash);
  return m ? { page: m[1], id: m[2] ? decodeURIComponent(m[2]) : null } : null;
}
async function applyRoute() {
  const route = readRoute(); if (!route || !auth?.user || auth.user.role === 'employee') return;
  routing = true;
  try {
    dialog.open && dialog.close(); mobileDrawer = false;
    if (route.page === 'employee201' && route.id) await files.openProfile(route.id);
    else { page = route.page === 'profile' ? 'files' : route.page; render(); }
  } finally { routing = false; }
}
document.addEventListener('keydown', event => { if (event.key === 'Escape' && document.querySelector('.shell.drawer-open')) { mobileDrawer = false; document.querySelector('.shell').classList.remove('drawer-open'); document.querySelector('[data-open-drawer]')?.focus(); } });
document.addEventListener('click', event => { if (event.target.closest('[data-close-drawer]')) { mobileDrawer = false; document.querySelector('.shell')?.classList.remove('drawer-open'); } });
window.addEventListener('popstate', () => { applyRoute().catch(e => toast(e.message)); });
// Focused amount breakdowns in the payroll table. Edits are offered only on draft payroll and only for roles
// that may already make that change; posted payroll stays read-only.
const breakdown = createBreakdown({ esc, money, table, openDialog, dialog, actions: {
  can: key => !currentRun?.id && ({ manual: canEdit('adjustments'), adjustment: canEdit('adjustments'), deductions: canEdit('deductions'), contribution: ['admin', 'hr'].includes(auth.user.role), loans: canEdit('loans'), tax: canEdit('adjustments') })[key],
  edit: (key, row) => {
    if (key === 'manual') { computationContext = { employeeId: row.employeeId, start: currentRun.start, end: currentRun.end, pay13th: currentRun.pay13th, employeeIds: currentRun.employeeIds }; manualEntryDialog(row.employeeId); }
    if (key === 'adjustment') { computationContext = { employeeId: row.employeeId, start: currentRun.start, end: currentRun.end, pay13th: currentRun.pay13th, employeeIds: currentRun.employeeIds }; edit('adjustments', null, { employeeId: row.employeeId, date: currentRun.end, approved: true }); }
    if (key === 'contribution') contributionEditor.open(row.employeeId);
    if (key === 'tax') { computationContext = { employeeId: row.employeeId, start: currentRun.start, end: currentRun.end, pay13th: currentRun.pay13th, employeeIds: currentRun.employeeIds }; taxDialog(row); }
    if (key === 'deductions') { dialog.close(); goTo({ page: 'deductions' }); }
    if (key === 'loans') { dialog.close(); goTo({ page: 'loans' }); }
  },
} });
const loansUi = createLoansPage({ ...hrCtx, canEdit: kind => canEdit(kind), editButton: (k, id) => editButton(k, id), addButton: (k, label) => addButton(k, label), downloads: k => downloads(k) });
const thirteenthUi = createThirteenthPage({ ...hrCtx, downloads: k => downloads(k) });
// Loaded on first use, so the rest of the app never depends on this file being served.
let clockRecordsUi = null;
const loadClockRecords = async () => clockRecordsUi || (clockRecordsUi = (await import('./clock-records-ui.js')).createClockRecordsUi({ api, esc, badge, openDialog, employees: () => state.employees, today }));
const overtimeUi = createOvertimeUi({ api, esc, toast, openDialog, dialog, badge, canDecide: () => ['admin', 'hr'].includes(auth.user.role), employees: () => state.employees, onChanged: () => refresh() });
const contributionsUi = createContributionsPage({ ...hrCtx, ratesPanel: () => (latestRules() ? contributionsSection(latestRules(), { esc, table, badge }) : ''), editContribution: (id, onSaved) => contributionEditor.open(id, { onSaved }), employees: () => state.employees, canAdd: () => ['admin', 'hr'].includes(auth.user.role) });
// Loaded on first use, so the rest of the app never depends on these files being served (e.g. before a restart).
let birUi = null, disciplineUi = null, reportLibrary = null, benefitsUi = null;
const loadBenefits = async () => benefitsUi || (benefitsUi = (await import('./benefits-ui.js')).createBenefitsPage({ ...hrCtx }));
const loadBir = async () => birUi || (birUi = (await import('./bir-ui.js')).createBirPage({ ...hrCtx, employees: () => state.employees }));
const loadDiscipline = async () => disciplineUi || (disciplineUi = (await import('./discipline-ui.js')).createDisciplinePage({ ...hrCtx, employees: () => state.employees }));
const loadReportLibrary = async () => reportLibrary || (reportLibrary = (await import('./report-library-ui.js')).createReportLibrary(hrCtx));
let renderOptions = {};   // one-time options for the next render (e.g. the case to open from the bell)
const files = createFiles(hrCtx), hrDashboard = createDashboard(hrCtx), memos = createMemos(hrCtx), trainings = createTrainings(hrCtx), hrAdmin = createAdmin(hrCtx);
async function goTo(nav) {
  if (nav.page === 'explanations') { attendanceView = 'explanations'; nav = { ...nav, page: 'attendance' }; }
  if (nav.page === 'requests') { attendanceView = 'requests'; nav = { ...nav, page: 'attendance' }; }
  page = nav.page;
  if (page === 'files') return files.directory({ status: nav.status || '', docs: nav.docs || '' });
  if (page === 'employee201') return files.openProfile(nav.id, nav.tab || 'overview');
  if (page === 'memos') return memos.render(nav.id);
  if (page === 'discipline') { renderOptions = { caseId: nav.id || null, employeeId: nav.employeeId }; return render(); }
  if (page === 'trainings') return trainings.render(nav.id);
  render();
}
function overview() {
  const runs = state.runs.filter(r => r.status === 'posted'), last = runs.at(-1), pending = state.leaves.filter(l => l.status === 'pending').length;
  return heading('A clear view of your people.', 'Your leave, attendance, and payroll workspace—all in one place.', '<button class="primary" data-nav="payroll">Open payroll →</button>') +
    `<div class="cards">${card('Employees', state.employees.filter(e => e.active).length, 'Active employee profiles')}${card('Leave requests', pending, 'Awaiting HR review')}${card('Latest net payroll', money(last?.totals.net), last ? `${last.start} — ${last.end}` : 'No payroll posted', true)}${card('Outstanding loans', money(state.loans.reduce((s, l) => s + l.balance, 0)), 'Balances update when payroll posts')}</div>` +
    `<div class="panel"><div class="flow"><span>Employee profile</span><i>→</i><span>Attendance</span><i>→</i><span>Leave & holidays</span><i>→</i><span>Payroll</span><i>→</i><span>13th month ledger</span></div></div><div class="grid2"><section class="panel"><div class="panel-head"><div><h2>Make your first payroll a smooth one</h2><p>A few essentials before you calculate.</p></div>${badge('Getting started', 'neutral')}</div><div class="panel-body"><ol class="steps"><li><div><strong>Add your employees</strong><span>Set salaries, schedules, rest days, and individual benefit coverage.</span></div></li><li><div><strong>Approve your company rules</strong><span>Review rates, contribution brackets, tax tables, and cutoff dates.</span></div></li><li><div><strong>Complete the attendance record</strong><span>Record work, approved leave, holidays, absences, and exceptions.</span></div></li><li><div><strong>Review, then post</strong><span>Inspect every calculation. Posting locks the record and updates loans.</span></div></li></ol></div></section><section class="panel"><div class="panel-head"><h2>Recent payrolls</h2><button class="small" data-nav="payroll">View all</button></div>${table(['Cutoff', 'Net pay', ''], runs.slice(-5).reverse().map(r => [`${esc(r.start)}<br><small>to ${esc(r.end)}</small>`, money(r.totals.net), `<button class="small" data-run="${r.id}">View</button>`]), 'Posted payrolls will appear here.')}<div class="panel-foot">Approved records preserve the rates and sources used.</div></section></div>`;
}
function employeesPage() {
  const people = state.employees.map(e => ({ ...e, profile: state.employeeProfiles?.find(p => p.employeeId === e.id && p.section === 'employment') || {}, pay: state.employeeProfiles?.find(p => p.employeeId === e.id && p.section === 'payroll') || {}, attendanceStatus: state.attendance.filter(a => a.employeeId === e.id).map(a => a.status), leaveStatus: state.leaves.filter(l => l.employeeId === e.id).map(l => l.status) }));
  const statuses = ['All Employees', 'Active', 'Probationary', 'Regular', 'On Leave', 'Inactive', 'Resigned'];
  const list = filtered(people).filter(e => employeeStatusFilter === 'All Employees' || [e.profile.employmentStatus, e.profile.employeeStatus || (e.active ? 'Active' : 'Inactive')].includes(employeeStatusFilter));
  return heading('Your people', 'Open an employee to view their complete, connected profile.', addButton('employees', 'Add employee')) + `${state.employees.some(e => e.draft) ? '<div class="notice">Draft profiles are excluded from payroll until salary, joining date, department, schedule, and benefit coverage are completed.</div>' : ''}<section class="panel"><div class="panel-head"><h2>Employee directory</h2>${downloads('employees')}${badge(`${list.length} employees`, 'neutral')}</div>${searchToolbar(`<label class="field">Employee filter<select id="employee-status-filter">${statuses.map(s => `<option ${s === employeeStatusFilter ? 'selected' : ''}>${s}</option>`).join('')}</select></label>`)}${table(['Employee', 'Position', 'Salary', 'Joined', 'Status', ''], list.map(e => [`<button class="employee-link" data-profile="${esc(e.id)}">${employee(e.id)}</button>`, esc(e.profile.position || 'Position required'), e.pay.basis === 'daily' && e.pay.dailyRate ? `${money(e.pay.dailyRate)} / day` : e.monthlySalary === null ? 'Not set' : money(e.monthlySalary), e.startDate || 'Not set', badge(e.draft ? 'Draft · needs details' : e.profile.employeeStatus || (e.active ? 'Active' : 'Inactive'), e.draft ? 'pending' : '') + `<small>${esc(e.profile.employmentStatus || '')}</small>`, `<button class="small" data-profile="${esc(e.id)}">Open profile</button>`]))}</section>`;
}
function attendancePage() {
  const views = `<div class="tabs at-tabs"><button data-attendance-view="month" class="${attendanceView === 'month' ? 'active' : ''}">Monthly</button><button data-attendance-view="records" class="${attendanceView === 'records' ? 'active' : ''}">Daily</button><button data-attendance-view="timecard" class="${attendanceView === 'timecard' ? 'active' : ''}">Timecard · against pay</button>${['admin', 'hr'].includes(auth.user.role) ? `<button data-attendance-view="explanations" class="${attendanceView === 'explanations' ? 'active' : ''}">Explanations</button><button data-attendance-view="requests" class="${attendanceView === 'requests' ? 'active' : ''}">Requests</button><button data-attendance-view="clock" class="${attendanceView === 'clock' ? 'active' : ''}">Time in / out records</button>` : ''}${['admin', 'hr', 'payroll'].includes(auth.user.role) ? `<button data-attendance-view="overtime" class="${attendanceView === 'overtime' ? 'active' : ''}">Overtime applications</button>` : ''}${['admin', 'hr'].includes(auth.user.role) ? `<button data-attendance-view="reviewed" class="${attendanceView === 'reviewed' ? 'active' : ''}">Reviewed</button>` : ''}</div>`;
  // Subsidiary filter (All / each company) for the monthly sheet and the daily records.
  const companyPick = `<label class="att-company">Subsidiary <select data-att-company><option value="">All subsidiaries</option>${companies().map(c => `<option ${c === attCompany ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
  const top = `<section class="dp-hero at-hero"><span class="at-hero-art" aria-hidden="true"><svg viewBox="0 0 100 100"><rect x="10" y="16" width="72" height="70" rx="12" fill="#1f4fc8"/><rect x="10" y="16" width="72" height="20" rx="12" fill="#14306e"/><rect x="24" y="8" width="8" height="18" rx="4" fill="#14306e"/><rect x="60" y="8" width="8" height="18" rx="4" fill="#14306e"/><g fill="#fff"><rect x="20" y="44" width="12" height="10" rx="2"/><rect x="40" y="44" width="12" height="10" rx="2"/><rect x="60" y="44" width="12" height="10" rx="2"/><rect x="20" y="62" width="12" height="10" rx="2"/><rect x="40" y="62" width="12" height="10" rx="2"/></g><circle cx="76" cy="76" r="18" fill="#d7141a" stroke="#fff" stroke-width="4"/><path d="m68 76 6 6 11-12" stroke="#fff" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Attendance</h1><p>Track and manage employee time in, time out, and daily attendance.</p></div></section>` + attendanceReports(views) + (['month', 'records'].includes(attendanceView) ? companyPick : '');
  if (attendanceView === 'timecard') return top + timecard.panel(state);
  if (['explanations', 'reviewed'].includes(attendanceView)) return top + '<div data-explanations><div class="loading">Loading explanations…</div></div>';
  if (attendanceView === 'overtime') return top + overtimeUi.panel();
  if (attendanceView === 'requests' && ['admin', 'hr'].includes(auth.user.role)) return top + '<div data-hr-requests><div class="loading">Loading requests…</div></div>';
  if (attendanceView === 'clock' && ['admin', 'hr'].includes(auth.user.role)) return top + '<div data-clock-records><div class="loading">Loading time in / out records…</div></div>';
  if (attendanceView === 'month') return top + monthSheet({ state, esc, today: today(), month: attendanceMonth || today().slice(0, 7), search: filter, company: attCompany });
  // Daily attendance records: one date, every employee (with day / today navigation, search, status and record tabs).
  const day = recordsDate || today(), weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  const people = state.employees.filter(e => !e.draft && !e.archived && e.active !== false && e.startDate && e.startDate <= day && (!e.endDate || e.endDate >= day) && (!attCompany || e.department === attCompany)).sort((a, b) => a.name.localeCompare(b.name));
  const mins = hm => { const [h, m] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (m || 0) : null; };
  const ICONS = { ok: '<path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm-1.4 14.6-4.2-4.2 1.4-1.4 2.8 2.8 5.8-5.8 1.4 1.4Z"/>', clock: '<path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Zm0 16.2A7.2 7.2 0 1 1 19.2 12 7.2 7.2 0 0 1 12 19.2Zm.9-11.7h-1.8v5.1l4.4 2.6.9-1.5-3.5-2.1Z"/>', doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 2.4L17.6 8H14ZM8 12h8v1.6H8Zm0 3.4h8V17H8Z"/>', sheet: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 2.4L17.6 8H14ZM7 11h10v8H7Zm1.5 1.5v2h3v-2Zm4.5 0v2h3v-2Zm-4.5 3.5v2h3v-2Zm4.5 0v2h3v-2Z"/>', cal: '<path d="M7 2h2v2h6V2h2v2h3a1 1 0 0 1 1 1v15a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3Zm12 8H5v9h14ZM5 8h14V6H5Z"/>', search: '<path d="M10 3a7 7 0 1 0 4.2 12.6l5.1 5.1 1.4-1.4-5.1-5.1A7 7 0 0 0 10 3Zm0 2a5 5 0 1 1-5 5 5 5 0 0 1 5-5Z"/>', left: '<path d="m15 6-6 6 6 6 1.4-1.4L11.8 12l4.6-4.6Z"/>', right: '<path d="m9 6 6 6-6 6-1.4-1.4L12.2 12 7.6 7.4Z"/>' };
  const ic = name => `<svg class="dr-ico" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${ICONS[name]}</svg>`;
  const ini = name => { const [last, first] = String(name).split(',').map(x => x.trim()); return `${(first || '').charAt(0)}${(last || '').charAt(0)}`.toUpperCase(); };
  const list = people.map(e => {
    const a = state.attendance.find(x => x.employeeId === e.id && x.date === day);
    const open = (state.openClockIns || []).find(c => c.employeeId === e.id && c.workDate === day);
    const leave = state.leaves.find(l => l.employeeId === e.id && l.status === 'approved' && (l.countedDates || []).includes(day));
    let look = 'idle', label = 'No time in', sub = '', icon = 'clock', clockIn = '—', clockOut = '—', sched = e.scheduleStart || '—', offset = '—', approval = '—', view = `data-profile="${esc(e.id)}"`, recorded = false;
    if (a) {
      recorded = true; sched = a.scheduledIn || sched; view = `data-edit="attendance" data-id="${esc(a.id)}"`;
      if (a.status === 'present') {
        clockIn = a.timeIn || '—'; clockOut = a.timeOut ? `${a.timeOut}${a.endNextDay ? ' (+1)' : ''}` : '—';
        const raw = mins(a.timeIn) !== null && mins(a.scheduledIn) !== null ? mins(a.timeIn) - mins(a.scheduledIn) : 0, late = raw - (a.offsetMinutes || 0);
        // Late within the grace period is not tagged late (it is offset at the end of the day).
        if (late > 0 && raw >= Math.max(1, graceMinutes())) { look = 'late'; label = 'Late'; sub = `${late} min late`; } else { look = 'ok'; label = 'Present'; icon = 'ok'; if (raw > 0) sub = `${raw} min · grace period`; }
      } else { look = 'leave'; label = a.status.replace(/-/g, ' ').replace(/^./, c => c.toUpperCase()); icon = 'cal'; }
      offset = a.offsetMinutes ? `${a.offsetMinutes} min` : '—';
      approval = `<span class="dr-tag ${a.approved ? 'ok' : 'wait'}">${a.approved ? 'Approved' : 'Pending'}</span>`;
    } else if (open) {
      recorded = true; clockIn = open.time;
      const raw = mins(open.time) !== null && mins(e.scheduleStart) !== null ? mins(open.time) - mins(e.scheduleStart) : 0;
      if (raw > 0 && raw >= Math.max(1, graceMinutes())) { look = 'late'; label = 'Late'; sub = `${raw} min late · time out pending`; icon = 'clock'; } else { look = 'ok'; label = 'Present'; sub = 'Time out pending'; icon = 'ok'; }
    }
    else if (leave) { look = 'leave'; label = 'On leave'; icon = 'cal'; }
    else if ((e.restDays || []).includes(weekday)) { look = 'rest'; label = 'Rest day'; icon = 'cal'; }
    else if (day <= today() && (state.employeeProfiles || []).find(p => p.employeeId === e.id && p.section === 'attendance')?.daySchedules?.some(s => s.day === weekday && s.autoPresent)) { recorded = true; look = 'ok'; label = 'Present'; sub = 'Work from home · no time in needed'; icon = 'ok'; clockIn = 'WFH'; }
    else if (day > today()) { look = 'rest'; label = 'Upcoming'; icon = 'cal'; }
    const avatar = look === 'ok' ? 'ok' : look === 'late' ? 'late' : 'idle';
    return { e, recorded, label, html: `<tr data-dr-row data-dr-name="${esc(`${e.name} ${e.id}`.toLowerCase())}" data-dr-status="${esc(label)}" data-dr-recorded="${recorded ? 'yes' : 'no'}">
      <td><button class="dr-emp" ${view} title="Open this record"><span class="dr-avatar dr-${avatar}">${esc(ini(e.name))}</span><span><strong>${esc(e.name)}</strong><small>${esc(e.id)}</small></span></button></td>
      <td>${esc(sched)}</td><td>${esc(clockIn)}${a?.location ? `<small class="dr-sub">${esc(a.location)}</small>` : ''}</td><td>${esc(clockOut)}</td>
      <td><span class="dr-pill dr-${look}">${ic(icon)}${esc(label)}</span>${sub ? `<small class="dr-sub">${esc(sub)}</small>` : ''}</td>
      <td>${esc(offset)}</td><td>${approval}</td></tr>` };
  });
  const shift = n => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const long = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const short = new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const tabs = [['all', 'All records'], ['yes', 'Time in recorded'], ['no', 'No time in']];
  const DR_TH = { person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', in: '<path d="M10 17l5-5-5-5M15 12H3M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>', out: '<path d="M14 17l-5-5 5-5M9 12h12M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/>', bars: '<path d="M5 20v-6M10 20V9M15 20v-8M20 20V5"/>', hour: '<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/>', shield: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/>' };
  return top + `<section class="panel dr">
    <div class="dr-head"><div class="dr-title"><span class="dr-title-ico"><svg viewBox="0 0 48 48" aria-hidden="true"><rect x="4" y="8" width="36" height="34" rx="6" fill="none" stroke="currentColor" stroke-width="4"/><path d="M4 18h36M14 4v8M30 4v8" stroke="currentColor" stroke-width="4" stroke-linecap="round"/><g fill="currentColor"><rect x="11" y="24" width="5" height="5" rx="1"/><rect x="20" y="24" width="5" height="5" rx="1"/><rect x="11" y="32" width="5" height="5" rx="1"/></g><circle cx="36" cy="36" r="10" fill="currentColor" stroke="#fff" stroke-width="3"/><path d="m31.5 36 3 3 6-6" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg></span><div><h2>Daily Attendance Records</h2><p>${esc(long)}</p></div></div><div class="dr-head-tools"><a class="dr-btn" href="/api/reports/daily-attendance.pdf?date=${esc(day)}&view=1" target="_blank" rel="noopener">${ic('doc')}Export PDF</a><a class="dr-btn" href="/api/reports/daily-attendance.xlsx?date=${esc(day)}" download>${ic('sheet')}Export Excel</a></div></div>
    <div class="dr-tools"><div class="dr-nav"><button class="dr-sq" data-records-day="${shift(-1)}" aria-label="Previous day">${ic('left')}</button><label class="dr-date">${ic('cal')}<input type="date" id="records-date" value="${day}" aria-label="Date"></label><button class="dr-sq" data-records-day="${shift(1)}" aria-label="Next day">${ic('right')}</button><button class="dr-today" data-records-day="${today()}">Today</button></div>
      <div class="dr-filters"><label class="dr-search">${ic('search')}<input type="search" data-dr-search placeholder="Search name or employee ID" aria-label="Search name or employee ID"></label><select data-dr-status aria-label="Status"><option value="">Status</option>${[...new Set(list.map(r => r.label))].sort().map(s => `<option>${esc(s)}</option>`).join('')}</select></div></div>
    <nav class="dr-tabs">${tabs.map(([id, label]) => `<button data-dr-tab="${id}" class="${id === 'all' ? 'active' : ''}">${label}</button>`).join('')}</nav>
    <div class="dr-table-wrap"><table class="dr-table"><thead><tr>${[['person', 'Employee'], ['clock', 'Scheduled start'], ['in', 'Clock in'], ['out', 'Clock out'], ['bars', 'Status'], ['hour', 'Offset'], ['shield', 'Approval']].map(([k, t]) => `<th><span class="th-i"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${DR_TH[k]}</svg>${t}</span></th>`).join('')}</tr></thead><tbody>${list.map(r => r.html).join('') || '<tr><td colspan="7" class="empty">No employees for this date.</td></tr>'}</tbody></table></div>
    <p class="dr-foot">Daily records for ${esc(short)}</p></section>`;
}

// Proof (e.g. a medical certificate) uploaded by the employee: HR opens it, then confirms or asks for a new one.
const proofBadges = { required: ['Asked · waiting for employee', 'pending'], submitted: ['Ready to review', 'pending'], verified: ['Confirmed', ''], rejected: ['New proof requested', 'rejected'] };
// A supporting document is optional; HR may ask for one on a specific request (Ask for proof).
function proofReviewCell(l) {
  const open = !['cancelled', 'rejected'].includes(l.status);
  const ask = open && canEdit('leaves') ? `<button class="small" data-proof-request="${esc(l.id)}">Ask for proof</button>` : '';
  if (!l.proofStatus) return `${l.documentReference ? esc(l.documentReference) : ''} ${ask}`.trim();
  const [label, tone] = proofBadges[l.proofStatus] || [l.proofStatus, 'neutral'];
  const uploaded = /^[0-9a-f-]{36}$/.test(l.documentReference || '');
  const view = uploaded && l.proofStatus !== 'required' ? `<a class="small" href="/api/documents/${esc(l.documentReference)}/content" target="_blank" rel="noopener">View proof</a>` : '';
  const review = l.proofStatus === 'submitted' && canEdit('leaves') ? `<span class="proof-actions"><button class="small primary" data-proof-review="${esc(l.id)}" data-decision="verified">Confirm</button><button class="small danger" data-proof-review="${esc(l.id)}" data-decision="rejected">Reject</button></span>` : '';
  const by = ['required', 'rejected'].includes(l.proofStatus) && l.proofNote ? `<small>${esc(l.proofNote)}</small>` : '';
  return `${badge(label, tone)} ${view}${by}${review}`;
}
// Leave requests list: a short note under the reason only when the proof needs attention (details open on click).
function proofHint(l) {
  if (['cancelled', 'rejected'].includes(l.status)) return '';
  if (l.proofStatus === 'submitted') return '<small class="lm-proof-hint review">📎 Proof to review</small>';
  if (['required', 'rejected'].includes(l.proofStatus)) return '<small class="lm-proof-hint wait">Proof needed</small>';
  return '';
}
// One leave request in full: type, dates, days, reason and explanation, credits, decision, and the proof with its
// actions (view, confirm / reject, ask for proof).
function leaveDetailDialog(id) {
  const l = state.leaves.find(x => x.id === id); if (!l) return;
  const person = state.employees.find(e => e.id === l.employeeId), type = state.leaveTypes.find(t => t.id === l.typeId)?.name || l.typeId;
  const bal = balances.find(b => b.employeeId === l.employeeId && b.typeId === l.typeId);
  const [reason, ...rest] = String(l.reason || '').split(' — '), explanation = rest.join(' — ');
  const dates = `${l.startDate}${l.endDate !== l.startDate ? ` to ${l.endDate}` : ''}${l.startTime || l.endTime ? ` · ${l.startTime || 'Start'} – ${l.endTime || 'End'}` : ''}`;
  const facts = [...(l.reference ? [['Reference', l.reference]] : []), ['Leave type', type], ['Dates', dates], ['Days', `${l.days}${(l.partialDates || []).length ? ' (half day)' : ''}`], ['Available credits', bal ? (bal.perOccasion ? 'Per occasion' : `${bal.available} days`) : '—'], ['Status', l.status.charAt(0).toUpperCase() + l.status.slice(1)], ...(l.hrRemarks ? [['HR remarks', l.hrRemarks]] : [])];
  openDialog(`Leave · ${person?.name || l.employeeId}`, `<div class="dialog-body leave-detail"><p class="sub">${esc(l.employeeId)} · <a href="/api/leaves/${esc(l.id)}.pdf" target="_blank" rel="noopener">Leave application PDF</a></p>
    <div class="notice-rows">${facts.map(([k, v]) => `<div class="notice-row"><span>${k}</span><strong>${esc(String(v))}</strong></div>`).join('')}</div>
    <section class="ld-block"><h3>Reason</h3><p class="ld-reason">${esc(reason || '—')}</p>${explanation ? `<p class="ld-text">${esc(explanation)}</p>` : ''}</section>
    <section class="ld-block"><h3>Proof</h3>${proofReviewCell(l) || '<span class="legend">None</span>'}${!l.proofStatus && !l.documentReference && l.days >= 2 ? '<p class="legend">Leave of 2 days or more needs proof before it can be approved.</p>' : ''}</section>
    ${l.status === 'pending' && canEdit('leaves') ? '<p class="legend">Wrong dates or times (for example a half day filed as a whole day)? Correct them before deciding; the days are recounted from the times.</p>' : ''}</div>`,
    `<div class="dialog-foot">${l.status === 'pending' && canEdit('leaves') ? `<button type="button" data-edit="leaves" data-id="${esc(l.id)}">Edit dates / times</button>` : ''}<button class="primary" data-close>Close</button></div>`);
}
// HR asks the employee for a supporting document on one leave request; approval waits until it is confirmed.
function askForLeaveProof(id) {
  const l = state.leaves.find(x => x.id === id); if (!l) return;
  const who = state.employees.find(e => e.id === l.employeeId)?.name || l.employeeId, type = state.leaveTypes.find(t => t.id === l.typeId)?.name || l.typeId;
  openDialog('Ask for a supporting document', `<form id="proof-request" class="dialog-body"><p><strong>${esc(who)}</strong> · ${esc(type)} · ${esc(l.startDate)}${l.endDate !== l.startDate ? ` → ${esc(l.endDate)}` : ''}</p>
    <p class="legend">Attachments are optional unless you ask. The employee is notified and sees what to upload; the leave can be approved once you confirm the document.</p>
    <label class="field">Document needed<textarea name="note" rows="3" required minlength="3" maxlength="2000" placeholder="e.g. Medical certificate for the 2 days of sick leave"></textarea></label></form>`,
    '<div class="dialog-foot"><button type="button" data-close>Cancel</button><button class="primary" form="proof-request">Send request</button></div>');
  dialog.querySelector('#proof-request').onsubmit = async event => {
    event.preventDefault();
    try { await api(`/leaves/${id}/request-proof`, { note: event.target.elements.note.value.trim() }); dialog.close(); await refresh(); render(); toast('The employee was asked for a supporting document.'); } catch (error) { toast(error.message); }
  };
}
// One employee's leave balances: every leave type they are eligible for, how each balance is made up, and this
// year's requests per type.
// Annual balances: one row per employee, one column per leave group. Each cell is days entitled (incl. carry-over) / days
// used; Unpaid leave / absent shows the days taken. Clicking a cell opens that leave's details for the employee.
const BALANCE_COLUMNS = [['Service incentive leave', ['sil']], ['Vacation leave', ['vacation']], ['Unpaid leave / absent', ['unpaid']], ['Bereavement leave', ['bereavement']], ['Maternity / Paternity leave', ['maternity', 'paternity']], ['Solo parent leave', ['solo-parent']], ['Special leave for women (RA 9710)', ['special-women']]];
function balanceMatrix() {
  const q = filter.trim().toLowerCase();
  const isActive = e => !e.archived && e.active !== false;
  const people = state.employees.filter(e => !e.draft && e.leaveEligibility.length && (!balCompany || e.department === balCompany) && (!balStatus || (balStatus === 'active') === isActive(e)) && (!q || `${e.name} ${e.id} ${e.employeeNumber || ''}`.toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name));
  const filters = `<div class="bal-filters"><label class="field">Company<select data-bal-company><option value="">All companies</option>${companies().map(c => `<option ${c === balCompany ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label><label class="field">Status<select data-bal-status>${[['active', 'Active'], ['inactive', 'Not active'], ['', 'All']].map(([v, l]) => `<option value="${v}" ${v === balStatus ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
  const cell = (e, ids) => {
    const own = balances.filter(b => b.employeeId === e.id && ids.includes(b.typeId) && e.leaveEligibility.includes(b.typeId));
    if (!own.length) return '<span class="muted">—</span>';
    const sum = k => own.reduce((s, b) => s + (Number(b[k]) || 0), 0), used = sum('used');   // already includes days used before the system
    const text = ids.includes('unpaid') ? `${used}` : `${sum('entitled') + sum('carry')}/${used}`;
    return `<button class="link-cell bal-cell" data-leave-balance="${esc(e.id)}" data-leave-types="${esc(ids.join(','))}" title="Entitled / used · click for details">${text}</button>`;
  };
  return `<section class="panel nv-panel nv-i-cal"><div class="panel-head"><h2>Annual balances</h2>${downloads('leave-balances')}</div>${searchToolbar(filters)}${table(['Employee', ...BALANCE_COLUMNS.map(([label]) => label)], people.map(e => [`<button class="link-cell" data-leave-balance="${esc(e.id)}" title="All leave balances">${esc(e.name)}</button>`, ...BALANCE_COLUMNS.map(([, ids]) => cell(e, ids))]), 'No employees match.')}</section>`;
}
function leaveBalanceDialog(employeeId, typeIds = null) {
  const person = state.employees.find(e => e.id === employeeId), year = today().slice(0, 4);
  const own = balances.filter(b => b.employeeId === employeeId && person?.leaveEligibility.includes(b.typeId) && (!typeIds || typeIds.includes(b.typeId)));
  const STATUS = { approved: ['Approved', ''], pending: ['Pending', 'pending'], rejected: ['Rejected', 'rejected'], cancelled: ['Cancelled', 'neutral'] };
  const sections = own.map(b => {
    const type = state.leaveTypes.find(t => t.id === b.typeId);
    const requests = state.leaves.filter(l => l.employeeId === employeeId && l.typeId === b.typeId && (l.startDate.startsWith(year) || l.endDate.startsWith(year))).sort((x, y) => y.startDate.localeCompare(x.startDate));
    const pendingDays = requests.filter(l => l.status === 'pending').reduce((s, l) => s + (Number(l.days) || 0), 0);
    const facts = [['Entitled this year', b.entitled], ['Carry-over', `${b.carry}${b.expired ? ` (${b.expired} expired)` : ''}`], ['Used before the system', b.usedBefore || 0], ['Used / reserved', b.used], ['Pending requests', pendingDays]];
    // Each leave: dates (and hours for part days), days, status, reference, the employee's reason and HR's remarks.
    const when = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const list = requests.length ? `<ul class="lb-requests">${requests.map(l => { const [label, tone] = STATUS[l.status] || [l.status, 'neutral']; const remarks = /^Recorded by HR/i.test(l.hrRemarks || l.remarks || '') ? '' : l.hrRemarks || l.remarks || ''; return `<li><div class="lb-req-main"><span class="lb-req-dates">${esc(when(l.startDate))}${l.endDate !== l.startDate ? ` – ${esc(when(l.endDate))}` : ''}${l.startTime && l.endTime ? ` <small>${esc(l.startTime)}–${esc(l.endTime)}</small>` : ''}</span><span>${esc(String(l.days ?? ''))} day${Number(l.days) === 1 ? '' : 's'}</span>${badge(label, tone)}</div><p class="lb-req-reason"><strong>Reason:</strong> ${esc(l.reason || '—')}</p>${remarks ? `<p class="lb-req-reason"><strong>HR remarks:</strong> ${esc(remarks)}</p>` : ''}${l.reference ? `<small class="lb-req-ref">${esc(l.reference)}</small>` : ''}</li>`; }).join('')}</ul>` : `<p class="legend">${b.usedBefore ? `${b.usedBefore} day${b.usedBefore === 1 ? '' : 's'} used before the system (no request on record).` : 'No requests this year.'}</p>`;
    return `<section class="lb-type"><div class="lb-type-head"><h3>${esc(type?.name || b.typeId)}</h3>${badge(`${b.available} days available`)}</div>
      <div class="lb-facts">${facts.map(([k, v]) => `<div><span>${k}</span><strong>${esc(String(v))}</strong></div>`).join('')}</div>${list}</section>`;
  }).join('');
  const total = own.reduce((s, b) => s + (Number(b.available) || 0), 0);
  openDialog(`Leave balances · ${person?.name || employeeId}`, `<div class="dialog-body"><p class="sub">${esc(employeeId)} · As of ${today()} · ${total} day${total === 1 ? '' : 's'} available in total</p>${sections || '<p class="legend">This employee is not eligible for any leave type.</p>'}</div>`, '<div class="dialog-foot"><button class="primary" data-close>Close</button></div>');
}
function leavePage() {
  const pending = state.leaves.filter(l => l.status === 'pending').length;
  const LM = { clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>', check: '<path d="m5 12.5 4.2 4.2L19 7"/>', doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>', people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', x: '<path d="M7 7l10 10M17 7 7 17"/>', inbox: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M9 14l2 2 4-4"/>', ok: '<circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.8L16.5 9.4"/>', left: '<path d="m15 6-6 6 6 6"/>', right: '<path d="m9 6 6 6-6 6"/>' };
  const lmIcon = (k, cls = '') => `<svg class="lm-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${LM[k]}</svg>`;
  const lmCard = (k, title, value, foot) => `<div class="lm-card"><span class="lm-card-ico">${lmIcon(k)}</span><div><span>${title}</span><strong>${value}</strong><small>${foot}</small></div></div>`;
  // Leave applications are kept in folders by status: Pending on top (the working list), then Approved, Rejected and
  // Cancelled with search and filters. A decision moves the application to its folder at once.
  const LEAVE_FOLDERS = [['requests', 'pending', 'Pending'], ['approved', 'approved', 'Approved'], ['rejected', 'rejected', 'Rejected'], ['cancelled', 'cancelled', 'Cancelled']];
  const inFolder = s => state.leaves.filter(l => l.status === s).length;
  const leaveUsers = state.employees.filter(e => !e.archived && e.active !== false && (e.leaveEligibility || []).length).length;
  let content = `<section class="dp-hero lm-hero"><span class="lm-hero-art" aria-hidden="true"><svg viewBox="0 0 100 100"><rect x="8" y="16" width="74" height="70" rx="12" fill="#1f4fc8"/><rect x="8" y="16" width="74" height="20" rx="12" fill="#14306e"/><rect x="22" y="8" width="8" height="18" rx="4" fill="#14306e"/><rect x="58" y="8" width="8" height="18" rx="4" fill="#14306e"/><g fill="#fff"><rect x="18" y="44" width="12" height="10" rx="2"/><rect x="38" y="44" width="12" height="10" rx="2"/><rect x="58" y="44" width="12" height="10" rx="2"/><rect x="18" y="62" width="12" height="10" rx="2"/><rect x="38" y="62" width="12" height="10" rx="2"/></g><circle cx="76" cy="76" r="19" fill="#f47b20" stroke="#fff" stroke-width="4"/><circle cx="76" cy="71" r="6" fill="#fff"/><path d="M65 87c1-7 5-10 11-10s10 3 11 10" fill="#fff"/></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Leave Management</h1><p>Manage employee leave requests, approvals, and leave balances.</p></div></section>` + `<div class="lm-cards">${lmCard('doc', 'Pending Requests', pending, 'Waiting for approval')}${lmCard('check', 'Approved Requests', inFolder('approved'), 'Completed &amp; recorded')}${lmCard('x', 'Rejected Requests', inFolder('rejected'), 'Not approved')}${lmCard('people', 'Leave Users', leaveUsers, 'Employees with leave benefits')}</div>
    <div class="lm-tabs">${LEAVE_FOLDERS.map(([tab, s, label]) => `<button data-tab="${tab}" class="${subtab === tab ? 'active' : ''}">${label}${s === 'pending' ? ` <span class="lm-count">${pending}</span>` : ''}</button>`).join('')}<button data-tab="balances" class="${subtab === 'balances' ? 'active' : ''}">Balances</button><button data-tab="types" class="${subtab === 'types' ? 'active' : ''}">Leave policies</button></div>`;
  if (subtab === 'balances') content += balanceMatrix();
  else if (subtab === 'types') content += `<section class="panel nv-panel nv-i-gear"><div class="panel-head"><div><h2>Leave type configuration</h2><p>Statutory classification alone does not establish an employee’s entitlement.</p></div>${addButton('leaveTypes', 'Add leave type')}</div>${table(['Leave type', 'Category', 'Pay', 'Entitlement', 'Accrual', ''], state.leaveTypes.map(t => [esc(t.name), badge(t.category, 'neutral'), t.paid ? 'Paid' : 'Unpaid', `${t.entitledDays} days`, esc(t.accrual), editButton('leaveTypes', t.id)]))}</section>`;
  else {
    const [, status, folderLabel] = LEAVE_FOLDERS.find(([tab]) => tab === subtab) || LEAVE_FOLDERS[0], decided = status !== 'pending';
    const canDecide = ['admin', 'hr'].includes(auth.user.role);
    const nice = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const when = iso => (iso ? new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
    const ini = name => { const [last, first] = String(name).split(',').map(x => x.trim()); return `${(first || '').charAt(0)}${(last || '').charAt(0)}`.toUpperCase(); };
    const list = state.leaves.filter(l => l.status === status).sort((a, b) => (decided ? String(b.decidedAt || b.startDate).localeCompare(String(a.decidedAt || a.startDate)) : a.startDate.localeCompare(b.startDate)));
    const rows = list.map(l => {
      const person = state.employees.find(e => e.id === l.employeeId), bal = balances.find(b => b.employeeId === l.employeeId && b.typeId === l.typeId), type = state.leaveTypes.find(t => t.id === l.typeId)?.name || l.typeId;
      const dates = (l.startDate === l.endDate ? nice(l.startDate) : `${nice(l.startDate)} – ${nice(l.endDate)}`) + (l.startTime || l.endTime ? `<small class="lm-time">${esc(l.startTime || 'Start')} – ${esc(l.endTime || 'End')}${(l.partialDates || []).length ? ' · half day' : ''}</small>` : '');
      const actions = canDecide && status === 'pending' ? `<span class="row-actions"><button class="lm-btn primary" data-leave-decision="approve" data-id="${esc(l.id)}">Approve</button><button class="lm-btn" data-leave-decision="reject" data-id="${esc(l.id)}">Reject</button></span>` : '';
      const decisionInfo = decided ? `<td class="lm-decided">${l.decidedAt ? `<strong>${esc(when(l.decidedAt))}</strong>` : '<strong>—</strong>'}${l.decidedBy ? `<small>by ${esc(who(l.decidedBy))}</small>` : ''}${l.hrRemarks ? `<small class="wrap">“${esc(l.hrRemarks)}”</small>` : ''}</td>` : `<td>${bal ? (bal.perOccasion ? 'Per occasion' : `${bal.available} day${bal.available === 1 ? '' : 's'}`) : '—'}</td>`;
      return `<tr data-lm-row data-lm-name="${esc(`${person?.name || ''} ${l.employeeId} ${type} ${l.reason || ''} ${l.hrRemarks || ''}`.toLowerCase())}" data-lm-emp="${esc(l.employeeId)}" data-lm-type="${esc(l.typeId)}" data-lm-start="${esc(l.startDate)}" data-lm-end="${esc(l.endDate)}">
        <td><a class="lm-emp" href="/api/leaves/${esc(l.id)}.pdf" target="_blank" rel="noopener" title="Open the leave application PDF"><span class="lm-avatar">${esc(ini(person?.name || l.employeeId))}</span><span><strong>${esc(person?.name || l.employeeId)}</strong><small>${esc(l.employeeId)}</small></span></a></td>
        <td>${esc(type)}</td><td class="lm-dates">${dates}</td><td>${l.days}</td><td class="lm-reason"><button class="lm-reason-btn" data-leave-detail="${esc(l.id)}" title="View leave details and proof">${esc(l.reason || 'View details')}</button>${status === 'pending' ? proofHint(l) : ''}</td>
        ${decisionInfo}${!decided ? `<td>${actions || '—'}</td>` : ''}</tr>`;
    }).join('');
    const people = [...new Map(list.map(l => [l.employeeId, state.employees.find(e => e.id === l.employeeId)?.name || l.employeeId])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    const types = [...new Set(list.map(l => l.typeId))].map(id => [id, state.leaveTypes.find(t => t.id === id)?.name || id]);
    const filters = decided ? `<select data-lm-emp aria-label="Employee"><option value="">All employees</option>${people.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select><select data-lm-type aria-label="Leave type"><option value="">All leave types</option>${types.map(([id, name]) => `<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select><label class="lm-date">From<input type="date" data-lm-from></label><label class="lm-date">To<input type="date" data-lm-to></label>` : '';
    const heads = ['Employee', 'Leave type', 'Dates', 'Days', 'Reason', ...(decided ? [status === 'cancelled' ? 'Cancelled' : 'Decision'] : ['Available credits']), ...(!decided ? ['Action'] : [])];
    const intro = { pending: 'Applications waiting for approval. A decision moves them to Approved or Rejected.', approved: 'Approved leave, reflected in credits and payroll. Approval is final.', rejected: 'Rejected applications with HR remarks.', cancelled: 'Applications cancelled by the employee or HR.' }[status];
    content += `<section class="lm-panel"><div class="lm-panel-head"><div class="lm-panel-title"><span class="lm-panel-ico">${lmIcon('inbox')}</span><div><h2>${folderLabel} Applications</h2><p>${intro}</p></div></div><div class="lm-filters"><label class="lm-search">${lmIcon('search')}<input type="search" data-lm-search placeholder="Search employees or keywords" aria-label="Search employees or keywords"></label>${filters}</div></div>
      <div class="lm-table-wrap"><table class="lm-table"><thead><tr>${heads.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>${rows ? '' : `<div class="dp-empty lm-empty"><svg viewBox="0 0 120 100" aria-hidden="true"><rect x="22" y="14" width="58" height="74" rx="8" fill="#dbe6fd" stroke="#4f78c9" stroke-width="4"/><rect x="38" y="8" width="26" height="12" rx="4" fill="#4f78c9"/><path d="m32 38 4 4 7-8M32 56l4 4 7-8M50 39h20M50 57h16" stroke="#2659e6" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/><circle cx="82" cy="72" r="18" fill="#fff" stroke="#2659e6" stroke-width="5"/><path d="M82 62v11l7 4" stroke="#2659e6" stroke-width="5" fill="none" stroke-linecap="round"/></svg><strong>${status === 'pending' ? 'No pending applications' : 'Nothing to show yet'}</strong><span>${status === 'pending' ? 'No applications waiting for approval.' : `No ${folderLabel.toLowerCase()} applications.`}</span></div>`}</div>
      <div class="lm-foot"><span data-lm-count>${list.length} application${list.length === 1 ? '' : 's'}</span></div>
      <div class="lm-note">${lmIcon('ok')}Approved leave is automatically reflected in credits and payroll. Every decision is kept in the audit history.</div></section>`;
  }
  return content;
}
// "Sep 16, 2026 – Sep 30, 2026"
function fmtCutoff(start, end) { const f = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }); return `${f(start)} – ${f(end)}`; }
function cutoffDefaults() {
  const d = today(), r = state.rules.filter(r => r.approvedBy && r.effectiveDate <= d).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
  const monthEnd = new Date(Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return { start: `${d.slice(0, 7)}-01`, end: r?.cutoff === 'monthly' ? monthEnd : `${d.slice(0, 7)}-15` };
}
// Payroll page icons (outline style).
const PR_ICON = {
  cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  minus: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12h8"/>',
  flag: '<path d="M6 21V4h11l-2 4 2 4H6"/>',
  send: '<path d="M21 3 3 10.5l7 2.5 2.5 7L21 3Z"/><path d="m10 13 4.5-4.5"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 10v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4M5 14v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4"/>',
  doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h6M9 9h2"/>',
  bars: '<path d="M5 20V12M10 20V7M15 20v-9M20 20V4"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>',
  bank: '<path d="M3 9.5 12 4l9 5.5M4.5 10v8M9.5 10v8M14.5 10v8M19.5 10v8M3 20h18"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11h0M8 15h2M12 15h2M8 18h2M12 18h2M16 15v3"/>',
  history: '<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3 4v4h4M12 8v4.5l3 2"/>',
  gift: '<rect x="3.5" y="9" width="17" height="11.5" rx="1.5"/><path d="M3 9h18M12 9v11.5M12 9c-1.5-3.5-6-4.5-6-1.5 0 1.5 3 1.5 6 1.5Zm0 0c1.5-3.5 6-4.5 6-1.5 0 1.5-3 1.5-6 1.5Z"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/>',
  check: '<path d="m5 12.5 4.2 4.2L19 7"/>',
};
const prIcon = (name, cls = '') => `<svg class="pr-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${PR_ICON[name]}</svg>`;
let showAllRuns = false;
let runsCompany = '';   // Payroll history: '' = all companies, else one company (employee department)
// A run seen for one company: only that company's employees, totals recomputed from their rows.
function runForCompany(run, company) {
  const companyOf = id => state.employees.find(e => e.id === id)?.department || '';
  const rows = company ? run.rows.filter(row => companyOf(row.employeeId) === company) : run.rows;
  const sum = key => Math.round(rows.reduce((s, row) => s + (Number(row[key]) || 0), 0) * 100) / 100;
  const totals = company ? { gross: sum('gross'), deductions: sum('totalDeductions'), net: sum('net') } : run.totals;
  return { ...run, rows, totals, companies: [...new Set(rows.map(row => companyOf(row.employeeId)).filter(Boolean))].sort() };
}
// Payroll cutoffs to pick from (1st-15th and 16th-end), from three months back to next month, with their salary day and
// whether they are already finalized (Included) or paid; picking one fills the start and end dates.
function cutoffOptions(period) {
  const now = new Date(Date.now() + 8 * 3600000), out = [];
  for (let k = -3; k <= 1; k++) {
    const y = now.getUTCFullYear() + Math.floor((now.getUTCMonth() + k) / 12), m = ((now.getUTCMonth() + k) % 12 + 12) % 12 + 1, last = new Date(Date.UTC(y, m, 0)).getUTCDate(), mm = String(m).padStart(2, '0');
    for (const [a, b] of [['01', '15'], ['16', String(last)]]) {
      const start = `${y}-${mm}-${a}`, end = `${y}-${mm}-${b}`, pay = payDateFor(start, end), posted = (state.runs || []).some(r => r.status === 'posted' && r.start === start && r.end === end);
      const label = `${new Date(`${start}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}–${Number(b)}, ${y} · salary day ${pay}${posted ? (pay <= today() ? ' · Paid' : ' · Included (finalized)') : ''}`;
      out.push(`<option value="${start}|${end}" ${period.start === start && period.end === end ? 'selected' : ''}>${esc(label)}</option>`);
    }
  }
  return out.reverse().join('');
}
function payrollPage() {
  const run = currentRun, period = run || cutoffDefaults();
  let html = `<section class="dp-hero pr-hero"><span class="pr-hero-art" aria-hidden="true"><svg viewBox="0 0 110 100"><rect x="8" y="6" width="62" height="80" rx="12" fill="#1f4fc8" transform="rotate(-10 39 46)"/><rect x="18" y="14" width="42" height="16" rx="4" fill="#cfe0fb" transform="rotate(-10 39 46)"/><g fill="#fff" transform="rotate(-10 39 46)"><rect x="18" y="38" width="10" height="9" rx="2"/><rect x="34" y="38" width="10" height="9" rx="2"/><rect x="50" y="38" width="10" height="9" rx="2"/><rect x="18" y="53" width="10" height="9" rx="2"/><rect x="34" y="53" width="10" height="9" rx="2"/><rect x="50" y="53" width="10" height="9" rx="2"/><rect x="18" y="68" width="10" height="9" rx="2"/><rect x="34" y="68" width="10" height="9" rx="2"/></g><g fill="#f2b33d" stroke="#c98a12" stroke-width="2"><ellipse cx="82" cy="88" rx="20" ry="7"/><ellipse cx="82" cy="80" rx="20" ry="7"/><ellipse cx="82" cy="72" rx="20" ry="7"/><ellipse cx="86" cy="60" rx="16" ry="6"/></g><text x="82" y="76" text-anchor="middle" font-size="10" font-weight="800" fill="#a26a08">₱</text></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Payroll &amp; 13th Month</h1><p>Manage payroll, deductions, and 13th month pay efficiently.</p></div><a class="pr-hero-export" href="${run?.id ? `/api/runs/${run.id}.xlsx` : '/api/reports/payroll-runs.xlsx'}" download>${prIcon('download')}Export Report</a></section>`;
  const prCard = (ic, label, value, foot, featured = false) => `<div class="pr-card${featured ? ' featured' : ''}">${prIcon(ic, 'pr-card-ico')}<div><span>${label}</span><strong>${value}</strong><small>${foot}</small></div></div>`;
  html += `<div class="pr-cards">${prCard('coins', 'Gross earnings', money(run?.totals.gross), 'Basic salary + approved earnings')}${prCard('doc', 'Total deductions', money(run?.totals.deductions), 'Attendance, contributions & loans')}${prCard('bars', 'Net payroll', money(run?.totals.net), run?.status === 'posted' ? 'Approved and posted' : 'Preview before posting', true)}${prCard('people', 'Employees', run?.rows.length || 0, 'In this payroll cutoff')}${prCard('bank', 'Employer contributions', money(run?.totals.employer), 'SSS, EC, PhilHealth, Pag-IBIG · paid by GDS, not deducted')}</div><section class="panel payroll-computation"><div class="pr-panel-head">${prIcon('calc', 'pr-head-ico')}<div><h2>Payroll computation</h2><p>Choose a cutoff to calculate employee pay.</p></div></div><form class="toolbar" id="cutoff-form"><label>Cutoff<select name="cutoffPick" aria-label="Choose a payroll cutoff">${cutoffOptions(period)}</select></label><label>Cutoff start<input type="date" name="start" value="${period.start}" required></label><label>Cutoff end<input type="date" name="end" value="${period.end}" required></label><label>Employees<select name="employee" data-searchable data-search-group="Employee"><option value="">All employees</option><optgroup label="Company">${companies().map(c => `<option value="company:${esc(c)}" ${payrollEmployee === `company:${c}` ? 'selected' : ''}>${esc(c)}</option>`).join('')}</optgroup><optgroup label="Employee">${state.employees.filter(e => !e.draft).map(e => `<option value="${esc(e.id)}" ${e.id === (run?.employeeIds?.length === 1 ? run.employeeIds[0] : payrollEmployee) ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</optgroup></select></label><label>Account Entry<select name="pay13th" aria-label="13th month payout" title="13th month payout"><option value="false">Accrue only</option><option value="true" ${run?.pay13th ? 'selected' : ''}>Pay accrued balance</option></select></label><button class="primary pr-generate" type="submit">${prIcon('calc')}Generate Payroll</button></form>`;
  const company = payrollEmployee.startsWith('company:') && run?.employeeIds?.length > 0 ? payrollEmployee.slice(8) : '';
  if (company) html += `<div class="notice" role="status">Payroll for <strong>${esc(company)}</strong> only (${run.employeeIds.length} employee${run.employeeIds.length === 1 ? '' : 's'}). ${run.id ? 'This posting covers only this company.' : 'Finalizing covers only this company; the other company is generated and finalized separately for the same cutoff.'} Choose <em>All employees</em> to see everyone.</div>`;
  else if (run?.employeeIds?.length) html += `<div class="notice" role="status">Showing payroll for <strong>${run.employeeIds.map(id => esc(state.employees.find(e => e.id === id)?.name || id)).join(', ')}</strong> only. ${run.id ? 'This posting covers only this employee.' : 'Posting will cover only this employee; others can be posted separately for the same cutoff.'} Choose <em>All employees</em> to see everyone.</div>`;
  if (run && !run.id && run.reviewItems?.length) html += '<div data-payroll-review></div>';
  if (run?.id && run.heldEmployees?.length) html += `<div class="notice" role="status">Held for HR review and not in this posting: ${run.heldEmployees.map(h => `<strong>${esc(h.employeeName)}</strong> (${h.items.length})`).join(', ')}. Record their payroll decisions, then generate and finalize them for the same cutoff.</div>`;
  // Simple view: what was earned, what was deducted, what is paid. Click any amount for the full computation.
  // Working days per month: fixed by the payroll rules (26 for every month), the same divisor used for the daily rate.
  // Daily-paid staff: the scheduled days of the cutoff (13), as on the HR attendance summary.
  // Days present = days credited (after lateness, undertime and any override such as the HR attendance sheet) plus paid
  // leave days (leave pay / daily rate); older rows without credited days fall back to the attendance count.
  const paidDays = r => (r.creditedDays === undefined ? (r.daysPresentWithLeave ?? r.daysPresent) : r.creditedDays + (r.paidLeaveDays ?? ((r.adjustmentRate || r.dailyRate) ? (r.earnings.leavePay || 0) / (r.adjustmentRate || r.dailyRate) : 0)));
  // Working days = the whole month's scheduled working days (calendar days less the employee's rest days, holidays
  // included: Nov 2026 = 25 with Sunday rest, 26 with Saturday rest; HR decision Nov 20, 2026). The payroll period's
  // count (start to end date included: Nov 1-15 = 12 / 13) is in the hover title. Days present are counted separately
  // from attendance. Rows without the server's counts are counted here the same way.
  const restOf = r => state.employees.find(e => e.id === r.employeeId)?.restDays;
  const countDays = (rest, from, to) => { let n = 0; for (let t = Date.parse(`${from}T00:00:00Z`), end = Date.parse(`${to}T00:00:00Z`); t <= end; t += 86400000) if (!rest.includes(new Date(t).getUTCDay())) n++; return n; };
  const calendarMonthDays = r => { const rest = restOf(r); if (!rest || !run?.start) return null; const [y, m] = run.start.slice(0, 7).split('-').map(Number); return countDays(rest, `${run.start.slice(0, 7)}-01`, new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10)); };
  const periodDays = r => r.workingDays ?? (restOf(r) && run?.start ? countDays(restOf(r), run.start, run.end) : null);
  const monthWorkDays = r => { const month = r.monthWorkingDays ?? calendarMonthDays(r), days = periodDays(r); return month ? `<span title="${esc(`${days} in this payroll period`)}">${month}</span>` : days ?? ''; };
  const fixed2 = n => Number(n || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  // Leave days / notes as HR writes them: "SIL - 10/13/26", "Absent 10/2, 10/8".
  const md = (d, year = false) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}${year ? `/${d.slice(2, 4)}` : ''}`;
  const leaveCode = name => (/\(([^)]+)\)/.exec(name)?.[1] || name.split(/\s+/).filter(w => /^[A-Z]/.test(w)).map(w => w[0]).join(''));
  const notes = r => [...(r.leaveNotes || []).map(n => { const [d, ...rest] = n.split(': '), label = rest.join(': '), half = /half day/.test(label); return `${esc(leaveCode(label.replace(/\s*\(half day.*\)$/, '')))} - ${md(d, true)}${half ? ' (½)' : ''}`; }), ...((r.absentDates || []).length ? [`Absent ${r.absentDates.map(d => md(d)).join(',')}`] : []), ...((r.offDates || []).length ? [`Not paid ${r.offDates.map(d => md(d)).join(',')}`] : [])].map(s => `<span class="pr-note">${s}</span>`).join('') || '';
  const headers = ['Employee', 'Salary', 'Working days', 'Days present', 'Holiday days', 'Leave days / notes', 'Basic pay', 'Holiday pay', 'Leave pay', 'Overtime, rest day & night differential', 'Other additions', 'Gross pay', 'Deductions', 'Net pay'];
  const sum = (r, keys) => keys.reduce((s, k) => s + (r.earnings[k] || 0), 0);
  // Holiday breakdown (same as src/holiday-pay.mjs, used by the payslip and exports): each holiday credited on a scheduled
  // workday is one day's pay taken out of Basic pay and shown under Holiday pay with any holiday-work premium, so it is
  // paid once. Days present = regular workdays attended. Rows posted before this have no holiday fields.
  const HOLIDAY_KEYS = ['specialHoliday', 'regularHoliday', 'otherHoliday'], OT_KEYS = ['regularOT', 'restOT', 'specialOT', 'regularHolidayOT', 'otherOT', 'nsd', 'restDay'];
  const holidayDayPay = r => Math.max(0, Math.min(r.holidayPay || 0, r.earnings.basic || 0));
  const holidayPay = r => holidayDayPay(r) + sum(r, HOLIDAY_KEYS);
  const regularBasic = r => Math.round((r.earnings.basic - holidayDayPay(r)) * 100) / 100;
  const daysPresentOf = r => (r.regularDays ?? paidDays(r));
  const holidayList = r => (r.holidays || []).map(x => `${md(x.date)} ${x.name || ''} (${x.kind}${x.worked ? ', worked' : ''}${x.pay ? `: ${fixed2(x.pay)}` : ''})`).join(' · ');
  const holidayDaysCell = r => (r.holidays ? `<span class="pr-holidays" title="${esc(holidayList(r))}">${holidayDayPay(r) ? r.holidayDays ?? 0 : 0}</span>` : '—');
  const holidayCell = r => { const premium = sum(r, HOLIDAY_KEYS); const tip = [holidayList(r), premium ? `Holiday-work premium: ${fixed2(premium)}` : ''].filter(Boolean).join(' · '); return holidayPay(r) ? `<span class="pr-holidays" title="${esc(tip)}">${money(holidayPay(r))}</span>` : '—'; };
  const cell = (row, amount, component = '', title = 'Show how this amount was calculated') => `<button class="money-link" data-salary="${esc(row.employeeId)}" data-component="${esc(component)}" title="${esc(title)}">${money(amount)}</button>`;
  // Monthly-paid (Nov 20, 2026): the cutoff's scheduled working days (12 or 13) at monthly ÷ the month's working days
  // (25 / 26 in Nov 2026), less what is not credited. Days credited include the holidays (shown in Holiday pay).
  const monthlyRow = r => r.payBasis !== 'daily' && r.creditedDays !== undefined && r.adjustmentDivisor;
  const cutoffDays = r => r.workingDays ?? r.adjustmentDivisor / 2;
  const basicBreakdown = r => {
    if (!monthlyRow(r)) return 'Show how this amount was calculated';
    const rate = r.adjustmentRate || r.monthlySalary / r.adjustmentDivisor, half = (r.trace || []).find(t => t.component === 'basic' && /days employed/.test(t.formula || ''))?.amount ?? r.monthlySalary / 2;
    const sumOf = test => Math.round((r.trace || []).filter(t => t.component === 'basic' && test(t.formula || '')).reduce((s, t) => s + t.amount, 0) * 100) / 100;
    const notYet = sumOf(f => /not yet reached/.test(f)), absent = sumOf(f => /^Absence/.test(f) && !/not yet reached/.test(f)), late = -(r.lateReduction || 0), under = -(r.undertimeAmount || 0), leave = -(r.earnings.leavePay || 0);
    const total = r.earnings.basic, other = Math.round((total - half - notYet - absent - late - under - leave) * 100) / 100, line = (label, v) => (v ? `
${label}: ${v < 0 ? '−' : ''}${money(Math.abs(v))}` : '');
    return `This cutoff: ${money(half)} (${cutoffDays(r)} working days × ${money(rate)}, monthly ÷ ${r.adjustmentDivisor})${line('Less days not yet reached', notYet)}${line('Less absences', absent)}${line('Less late', late)}${line('Less undertime', under)}${line('Paid leave (in Leave pay)', leave)}${line('Rounding / other', other)}
= Basic + holiday pay: ${money(total)} (${fixed2(r.creditedDays)} days credited)
Basic pay column = this less Holiday pay ${money(holidayDayPay(r))}`;
  };
  const prEmpty = `<div class="dp-empty pr-empty"><svg viewBox="0 0 120 100" aria-hidden="true"><rect x="18" y="8" width="62" height="78" rx="10" fill="#4f78c9"/><rect x="26" y="16" width="46" height="16" rx="4" fill="#dbe6fd"/><g fill="#fff"><rect x="26" y="40" width="10" height="9" rx="2"/><rect x="44" y="40" width="10" height="9" rx="2"/><rect x="62" y="40" width="10" height="9" rx="2"/><rect x="26" y="56" width="10" height="9" rx="2"/><rect x="44" y="56" width="10" height="9" rx="2"/><rect x="26" y="72" width="10" height="9" rx="2"/></g><g fill="#f2b33d" stroke="#c98a12" stroke-width="2"><ellipse cx="88" cy="88" rx="18" ry="6"/><ellipse cx="88" cy="80" rx="18" ry="6"/><ellipse cx="88" cy="72" rx="18" ry="6"/></g></svg><strong>Nothing here yet</strong><span>Choose a cutoff and generate payroll to see the computation.</span></div>`;
  html += !run ? prEmpty : table(headers, (run?.rows || []).slice().sort((a, b) => a.employeeName.localeCompare(b.employeeName, 'en', { sensitivity: 'base' })).map(r => [`<button class="employee-link" data-payroll-employee="${esc(r.employeeId)}" title="Open payroll computation">${employee(r.employeeId)}</button>${r.held ? `<br><small class="pr-held">Held · ${r.reviewItems.length} for HR review</small>` : ''}`, r.payBasis === 'daily' ? `${fixed2(r.dailyRate)} / day` : fixed2(r.monthlySalary), monthWorkDays(r), fixed2(daysPresentOf(r)), holidayDaysCell(r), notes(r), cell(r, regularBasic(r), 'basic', basicBreakdown(r)), holidayCell(r), r.earnings.leavePay ? money(r.earnings.leavePay) : '—', money(sum(r, OT_KEYS)), money(sum(r, ['additional', 'allowance', 'thirteenth'])), cell(r, r.gross, 'gross'), money(r.totalDeductions), `<strong>${cell(r, r.net, 'net')}</strong>`]), 'Choose a cutoff and generate payroll to see the computation.').replace(/<tr><td colspan="9" class="empty">[\s\S]*?<\/td><\/tr>/, `<tr><td colspan="9" class="pr-empty"><span class="pr-empty-ico">${prIcon('doc')}</span><strong>Ready for your next payroll</strong><small>Select a cutoff and generate payroll to see the computation.</small></td></tr>`) + `<div class="panel-foot"><span><strong>PHP</strong> · Applicable Statutory / Company Payroll Rate</span><span class="payroll-total">${run?.rows.length || 0} employees · Total gross ${money(run?.totals.gross)} · Total deductions ${money(run?.totals.deductions)} · <strong>Total net pay ${money(run?.totals.net)}</strong>${run ? ` · <button class="employer-share-link" data-contrib-month="${run.start.slice(0, 7)}" title="Employee and employer SSS, PhilHealth and Pag-IBIG for ${run.start.slice(0, 7)}">Employer share ${money(run.totals.employer)} · Government contributions →</button>` : ''}</span></div></section>`;
  html += `<div class="pr-summary"><span>${prIcon('info')}<strong>PHP</strong> - Philippine Peso (₱) · Company Payroll Module</span><span>${run?.rows.length || 0} Employee${run?.rows.length === 1 ? '' : 's'} · Total Gross: <strong>${money(run?.totals.gross)}</strong> · Total Deductions: <strong>${money(run?.totals.deductions)}</strong> · <b>Total Net Pay: ${money(run?.totals.net)}</b></span></div>`;
  if (run?.id && run.status === 'posted') html += `<div class="final-banner"><strong>FINAL</strong><span>Finalized on ${esc(new Date(run.postedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }))} by ${esc(who(run.postedBy) || '—')} · This payroll can no longer be edited · Payslips appear in employee accounts on salary day, ${esc(payDateFor(run.start, run.end))}.</span></div>`;
  if (run?.id && run.status === 'posted' && auth.user.role === 'admin') html += `<div class="actions"><button data-reverse-run="${esc(run.id)}">Reverse this posting</button><span class="legend">Withdraws these payslips, restores loan balances and lets you correct and post the cutoff again. The posting stays in the audit trail.</span></div><br>`;
  if (run?.status === 'reversed') html += `<div class="notice">This payroll was reversed by ${esc(run.reversedBy)} on ${esc((run.reversedAt || '').slice(0, 10))}: ${esc(run.reversalReason || '')}</div>`;
  if (run && !run.id && ['admin', 'payroll'].includes(auth.user.role)) html += `<div class="actions"><button class="primary" data-post>Finalize payroll</button><span class="legend">Once final, this payroll can no longer be edited. The date and who finalized it are kept in the payroll history.</span></div><br>`;
  const companyList = companies();
  if (runsCompany && !companyList.includes(runsCompany)) runsCompany = '';
  const runsShown = state.runs.filter(r => r.status !== 'reversed').reverse().map(r => runForCompany(r, runsCompany)).filter(r => r.rows.length);
  const runsFilter = `<label class="field pr-company-filter">Company<select data-runs-company><option value="">All companies</option>${companyList.map(c => `<option ${c === runsCompany ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>`;
  // Payroll History (Nov 25, 2026 design): banner, totals of the runs listed (company filter applies), table with icons.
  const phPaid = runsShown.filter(r => payDateFor(r.start, r.end) <= today() || r.releasedAt).length, phSum = k => runsShown.reduce((n, r) => n + (r.totals[k] || 0), 0);
  const phCard = (tone, ic, value, label, foot) => `<div class="ph-card ph-${tone}"><span>${prIcon(ic)}</span><div><strong>${value}</strong><b>${label}</b><small>${foot}</small></div></div>`;
  const phHead = (ic, label) => `<span class="ph-th">${prIcon(ic)}${label}</span>`;
  html += `<section class="dp-hero ph-hero"><span class="ph-hero-art" aria-hidden="true"><svg viewBox="0 0 110 100"><rect x="10" y="4" width="58" height="74" rx="10" fill="#1f4fc8" transform="rotate(-10 39 41)"/><g stroke="#fff" stroke-width="5" stroke-linecap="round" transform="rotate(-10 39 41)"><path d="M22 22h34M22 36h34M22 50h22"/></g><g fill="#f2b33d" stroke="#c98a12" stroke-width="2"><ellipse cx="78" cy="90" rx="22" ry="7"/><ellipse cx="78" cy="82" rx="22" ry="7"/><ellipse cx="78" cy="74" rx="22" ry="7"/><ellipse cx="84" cy="58" rx="18" ry="7"/><ellipse cx="84" cy="50" rx="18" ry="7"/></g></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Payroll History</h1><p>View past payroll runs and their status.</p></div></section>
    <div class="ph-cards">${phCard('blue', 'people', runsShown.length, 'Payroll Runs', 'Total cutoff records')}${phCard('green', 'check', phPaid, 'Paid', 'Completed payrolls')}${phCard('orange', 'people', runsShown.reduce((n, r) => n + r.rows.length, 0), 'Total Employees', 'Across all payrolls')}${phCard('violet', 'coins', money(phSum('gross')), 'Total Gross', 'All payroll runs')}${phCard('rose', 'doc', money(phSum('deductions')), 'Total Deductions', 'All payroll runs')}</div>
    <section class="panel pr-history"><div class="pr-panel-head">${prIcon('history', 'pr-head-ico')}<div><h2>Payroll History</h2><p>View past payroll runs and their status.</p></div>${runsFilter}${runsShown.length > 5 ? `<button class="pr-viewall" data-runs-all>${showAllRuns ? 'Show recent' : 'View all →'}</button>` : ''}</div>${table(['Cutoff', phHead('cal', 'Salary day'), phHead('cal', 'Finalized on'), 'Company', phHead('people', 'Employees'), phHead('coins', 'Gross'), phHead('minus', 'Deductions'), phHead('bars', 'Net'), phHead('flag', 'Status'), phHead('send', 'Action')], (showAllRuns ? runsShown : runsShown.slice(0, 5)).map(r => [`<a class="cutoff-link" href="/api/runs/${r.id}.pdf?view=1" target="_blank" rel="noopener" title="Open the payroll register PDF">${esc(fmtCutoff(r.start, r.end))}</a>`, esc(new Date(`${payDateFor(r.start, r.end)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })), `<span title="Finalized by ${esc(who(r.postedBy) || '—')}">${esc(r.postedAt ? new Date(r.postedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : '—')}</span>`, (r.companies.length ? r.companies.map(c => `<span class="ph-co${/pdmn/i.test(c) ? ' ph-co-alt' : ''}">${esc(c)}</span>`).join(' ') : '—'), r.rows.length, money(r.totals.gross), money(r.totals.deductions), money(r.totals.net), r.status === 'reversed' ? `${badge('Reversed', 'neutral')}<small>by ${esc(r.reversedBy || '')}</small>` : `${payDateFor(r.start, r.end) <= today() || r.releasedAt ? `<span class="pr-status">Paid</span>${r.releasedAt && payDateFor(r.start, r.end) > today() ? '<small>payslips released early</small>' : ''}` : `${badge('Included · finalized', 'pending')}<small>paid on salary day</small>`}${r.heldEmployees?.length ? `<small>${r.heldEmployees.length} held for review</small>` : ''}`, `<span class="download-links">${r.releasedAt || (String(r.postedAt || '').slice(0, 10) < '2026-11-24' && payDateFor(r.start, r.end) <= today()) ? `<span class="pr-sent" title="${esc(r.paymentConfirmed ? `Paid / Confirmed ${r.paymentConfirmed.date} · ${r.paymentConfirmed.note} · ${r.paymentConfirmed.by}` : r.release ? `Released ${r.release.date} · ${r.release.reference} · ${r.release.by}` : 'Payslips are in employee accounts')}">${prIcon('check')}${r.paymentConfirmed ? 'Paid / Confirmed' : r.release ? 'Released' : 'Sent'}</span>${r.release && !r.paymentConfirmed && (auth.user.finance || auth.user.role === 'admin') ? ` <button class="small" data-confirm-run="${r.id}">Confirm paid</button>` : ''}` : !(auth.user.finance || auth.user.role === 'admin') ? '<small class="muted">Awaiting Finance release</small>' : `<button class="small primary" data-release-run="${r.id}" title="Send the payslips to the employees' accounts now">Record salary release</button>`}</span>`]), runsCompany ? `No finalized payroll for ${esc(runsCompany)} yet.` : 'No payroll has been finalized yet.')}</section>`;
  return html;
}
function loansPage() { return heading('Employee loans', 'Scheduled deductions, clear balances, and a complete repayment history.', addButton('loans', 'Add loan')) + `<div class="cards">${card('Outstanding balance', money(state.loans.reduce((s, l) => s + l.balance, 0)), 'Across all loan types', true)}${card('Active loans', state.loans.filter(l => l.balance > 0).length, 'With an outstanding balance')}${card('Total original amount', money(state.loans.reduce((s, l) => s + l.original, 0)), 'Recorded loans')}${card('Repaid / opening credits', money(state.loans.reduce((s, l) => s + l.original - l.balance, 0)), 'Original amount less remaining balance')}</div><section class="panel"><div class="panel-head"><h2>Loan register</h2>${downloads('loans')}</div>${searchToolbar()}${table(['Employee', 'Type / reference', 'Original', 'Balance', 'Monthly amortization', 'Per payroll', 'Dates', 'Remaining terms', 'Authorization', ''], filtered(state.loans).map(l => [employee(l.employeeId), `${esc(l.type)}<br><small>${esc(l.reference)}</small>`, money(l.original), money(l.balance), money(l.monthlyAmortization), money(l.perPayroll), `${l.startDate}<br><small>to ${l.endDate}</small>`, `${l.remainingTerms} / ${l.terms}`, badge(l.authorized ? 'Authorized' : 'Pending', l.authorized ? '' : 'pending'), editButton('loans', l.id)]))}</section>`; }
const SCHEDULE_LABEL = Object.fromEntries([['every-cutoff', 'Every payroll cutoff'], ['second-cutoff', 'Once a month, 2nd cutoff (16th-end)'], ['first-cutoff', 'Once a month, 1st cutoff (1st-15th)'], ['once', 'One time only, in the cutoff of the start date']]);
// Company deductions: free-form, set by HR/Admin, applied automatically by payroll on their schedule.
function deductionsPage() {
  return heading('Loans & Deductions', '') + deductionsSection();
}
// Deductions, shown on the Loans & Deductions page under the loans.
function deductionsSection() {
  const list = filtered(state.deductions || []).sort((a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name));
  const active = (state.deductions || []).filter(d => d.active);
  return `<h2 class="section-title">➖ Deductions <span class="section-action">${addButton('deductions', 'Add deduction')}</span></h2>` +
    `<div class="cards">${card('Active deductions', active.length, 'Applied by payroll automatically', true)}${card('Employees with deductions', new Set(active.map(d => d.employeeId)).size, 'At least one active deduction')}${card('Per-cutoff total (every cutoff)', money(active.filter(d => d.schedule === 'every-cutoff').reduce((s, d) => s + d.amount, 0)), 'Recurring each payroll')}${card('Paused', (state.deductions || []).length - active.length, 'Kept but not deducted')}</div>` +
    `<section class="panel"><div class="panel-head"><h2>All deductions</h2>${downloads('deductions')}<span class="legend">SSS, PhilHealth and Pag-IBIG amounts are set per employee under Employee profile → Payroll. Loans with balances stay under Employee loans.</span></div>${searchToolbar()}${table(['Employee', 'Deduction', 'Amount', 'When', 'From', 'Until', 'Status', ''], list.map(d => [employee(d.employeeId), `${esc(d.name)}${d.notes ? `<small>${esc(d.notes)}</small>` : ''}`, money(d.amount), SCHEDULE_LABEL[d.schedule], d.startDate, d.endDate || '—', badge(d.active ? 'Active' : 'Paused', d.active ? '' : 'neutral'), editButton('deductions', d.id)]), 'No company deductions yet. Add one to deduct it automatically in payroll.')}</section>`;
}
const KIND_LABEL = { regular: 'Regular holiday', special: 'Special non-working', double: 'Double holiday', ordinary: 'Working day', other: 'Company holiday' };
// Holiday calendar: next-holiday banner and one card per month, each date with its type dot, weekday and edit pencil.
const HOL_SVG = { cal: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>', pen: '<path d="M4 20h4L19 9l-4-4L4 16Z"/><path d="m13.5 6.5 4 4"/>', search: '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/>', info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>', plus: '<path d="M12 5v14M5 12h14"/>' };
const holIcon = (k, cls = '') => `<svg class="hl-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${HOL_SVG[k]}</svg>`;
function holidayCards(list, stats = '') {
  if (!list.length) return '<div class="hl-empty">No dates for this year yet. Add the official holidays, or type a year to fill it in.</div>';
  const sorted = list.slice().sort((a, b) => a.date.localeCompare(b.date)), next = sorted.find(h => h.date >= today() && h.kind !== 'ordinary');
  const months = [...new Set(sorted.map(h => h.date.slice(0, 7)))];
  const fmt = (d, opts) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts });
  const PILL = { regular: 'Regular holiday', special: 'Special non-working', ordinary: 'Working day', double: 'Double holiday', other: 'Company holiday' };
  const banner = next ? `<section class="hl-next">${holIcon('cal', 'hl-next-ico')}<div><span>Next holiday</span><strong>${esc(next.name)}</strong></div><span class="hl-next-date">${fmt(next.date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</span><span class="hl-pill kind-${esc(next.kind)}">${esc(PILL[next.kind] || next.kind)}</span></section>` : '';
  return `<div class="hl-top">${stats}${banner}</div><div class="hl-grid">${months.map(m => `<section class="hl-month" data-hl-month><h3>${fmt(`${m}-01`, { month: 'long' }).toUpperCase()} <small>${m.slice(0, 4)}</small></h3><ul>${sorted.filter(h => h.date.startsWith(m)).map(h => {
    const local = /\(local\)/i.test(h.name), name = h.name.replace(/\s*\(local\)\s*/i, '');
    return `<li class="${h === next ? 'next' : ''}${h.date < today() ? ' past' : ''}" data-hl-row data-hl-name="${esc(h.name.toLowerCase())}" title="${esc(KIND_LABEL[h.kind] || h.kind)}${h.basis ? ` · ${esc(h.basis)}` : ''}"><span class="dot kind-${esc(h.kind)}"></span><b>${fmt(h.date, { day: 'numeric' })}</b><small>${fmt(h.date, { weekday: 'short' })}</small><span class="hl-name">${esc(name)}${local ? ' <i class="hl-local">Local</i>' : ''}</span>${h === next ? '<em>Next</em>' : ''}${canEdit('holidays') ? `<button class="hl-edit" data-edit="holidays" data-id="${esc(h.id)}" title="Review / edit" aria-label="Review or edit">${holIcon('pen')}</button>` : ''}</li>`;
  }).join('')}</ul></section>`).join('')}</div>`;
}
function holidaysPage() {
  const y = holidayYear || today().slice(0, 4);
  // Nov 25, 2026 design: hero, tools with Add Holiday, counts beside the next holiday, month cards.
  const yearList = state.holidays.filter(h => h.date.startsWith(`${y}-`)), off = yearList.filter(h => h.kind !== 'ordinary');
  let workdays = 0; for (let t = Date.UTC(Number(y), 0, 1); new Date(t).getUTCFullYear() === Number(y); t += 86400000) { const d = new Date(t), iso = d.toISOString().slice(0, 10); if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6 && !off.some(h => h.date === iso)) workdays += 1; }
  const hs = (tone, ic, value, label) => `<div class="hl-stat hl-${tone}"><span>${ic}</span><div><small>${label}</small><strong>${value}</strong></div></div>`;
  const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const stats = hs('blue', svg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>'), off.length, 'Total Holidays') + hs('red', svg('<path d="M4 10h16M6 10v7M10 10v7M14 10v7M18 10v7M3 20h18M12 3 3 8h18Z"/>'), off.filter(h => ['regular', 'double'].includes(h.kind)).length, 'Regular Holidays') + hs('amber', svg('<path d="M12 21V11M5 11c0-4 3-7 7-7s7 3 7 7c-2-2-4.5-2-7 0-2.5-2-5-2-7 0Z"/><path d="M8 21h8"/>'), off.filter(h => h.kind === 'special').length, 'Special Non-Working') + hs('green', svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18"/>'), workdays, 'Working Days');
  return `<section class="dp-hero hl-hero"><span class="hl-hero-art" aria-hidden="true"><svg viewBox="0 0 100 100"><rect x="8" y="16" width="80" height="74" rx="14" fill="#fff" stroke="#d7141a" stroke-width="5"/><rect x="8" y="16" width="80" height="22" rx="12" fill="#d7141a"/><rect x="24" y="6" width="8" height="20" rx="4" fill="#14306e"/><rect x="64" y="6" width="8" height="20" rx="4" fill="#14306e"/><g fill="#2f6df0"><rect x="20" y="46" width="12" height="10" rx="2"/><rect x="42" y="46" width="12" height="10" rx="2"/><rect x="64" y="46" width="12" height="10" rx="2"/><rect x="20" y="66" width="12" height="10" rx="2"/><rect x="42" y="66" width="12" height="10" rx="2"/><rect x="64" y="66" width="12" height="10" rx="2"/></g></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Holiday Calendar</h1><p>Manage date-specific holiday classifications for payroll.</p></div></section>`
    + `<div class="hl-tools"><input id="hol-year" class="hl-year" type="text" inputmode="numeric" maxlength="4" pattern="[0-9]{4}" placeholder="YYYY" value="${y}" aria-label="Year (YYYY)"><span class="hl-legend"><span><i class="dot kind-regular"></i>Regular holiday</span><span><i class="dot kind-special"></i>Special non-working</span><span><i class="dot kind-ordinary"></i>Working day</span></span><label class="hl-search">${holIcon('search')}<input type="search" data-hl-search placeholder="Search holidays…" aria-label="Search holidays"></label>${canEdit('holidays') ? `<button class="hl-add" data-add="holidays">${holIcon('plus')}Add Holiday</button>` : ''}</div>
    ${holidayCards(yearList, stats)}
    <section class="hl-note"><span class="hl-note-ico">${holIcon('info')}</span><div><strong>Payroll treatment</strong><small>Holiday pay depends on classification, employee eligibility, and company policy.</small></div><button class="hl-link" data-nav="rules">View rules &amp; rates →</button></section>`;
}
// Holiday search: hides dates (and empty months) in place.
document.addEventListener('input', event => {
  if (!event.target.matches?.('[data-hl-search]')) return;
  const q = event.target.value.trim().toLowerCase();
  document.querySelectorAll('[data-hl-month]').forEach(month => { let any = false; month.querySelectorAll('[data-hl-row]').forEach(r => { const ok = !q || r.dataset.hlName.includes(q); r.hidden = !ok; if (ok) any = true; }); month.hidden = !any; });
});
function rulesPage() {
  const r = state.rules.filter(r => r.approvedBy).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0] || state.rules[0];
  const rateRows = [['Regular overtime', `1 × ${r.ordinaryOT}`, r.ordinaryOT], ['Rest day', `${r.rest}`, r.rest], ['Rest day overtime', `${r.rest} × ${r.premiumOT}`, r.rest * r.premiumOT], ['Ordinary day + NSD', `1 × (1 + ${r.nsd})`, 1 + r.nsd], ['Rest day + NSD', `${r.rest} × (1 + ${r.nsd})`, r.rest * (1 + r.nsd)], ['Special holiday overtime', `${r.special} × ${r.premiumOT}`, r.special * r.premiumOT], ['Regular holiday overtime', `${r.regular} × ${r.premiumOT}`, r.regular * r.premiumOT], ['Regular holiday + NSD', `${r.regular} × (1 + ${r.nsd})`, r.regular * (1 + r.nsd)], ['Regular holiday + rest day + OT', `${r.regular} × ${r.rest} × ${r.premiumOT}`, r.regular * r.rest * r.premiumOT]];
  // Nov 25, 2026 design: hero, note, four status cards + New Rules Version, rates with icons, history, policy reference.
  const sv = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const RI = { layers: sv('<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/>'), shield: sv('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'), clock: sv('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), lock: sv('<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>'), calc: sv('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01"/>'), list: sv('<rect x="4" y="3.5" width="16" height="17" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>'), book: sv('<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19a2 2 0 0 1 2-2h13"/>'), info: sv('<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5M12 8v.01"/>'), cal: sv('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), moon: sv('<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z"/>'), pen: sv('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>'), plus: sv('<path d="M12 5v14M5 12h14"/>'), ext: sv('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>') };
  const rowIcon = name => (/nsd/i.test(name) ? ['violet', RI.moon] : /holiday/i.test(name) ? ['amber', RI.cal] : /rest/i.test(name) ? ['red', RI.cal] : ['blue', RI.clock]);
  const drafts = state.rules.filter(v => !v.approvedBy).sort((x, y) => x.effectiveDate.localeCompare(y.effectiveDate));
  const rc = (tone, ic, label, value, foot) => `<div class="rr-card rr-${tone}"><span>${ic}</span><div><small>${label}</small><strong>${value}</strong>${foot}</div></div>`;
  return `<section class="dp-hero rr-hero"><span class="rr-hero-art" aria-hidden="true"><svg viewBox="0 0 110 100"><path d="M55 8v66M30 74h50" stroke="#14306e" stroke-width="6" stroke-linecap="round"/><path d="M18 26h74" stroke="#1f4fc8" stroke-width="6" stroke-linecap="round"/><path d="M20 28 8 52h24Z M90 28 78 52h24Z" fill="#2f6df0"/><path d="M8 52a12 6 0 0 0 24 0M78 52a12 6 0 0 0 24 0" fill="#1f4fc8"/><rect x="22" y="78" width="66" height="14" rx="4" fill="#1f4fc8"/><rect x="26" y="82" width="58" height="4" fill="#fff"/></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Payroll Rules &amp; Rates</h1><p>Versioned policies. Transparent formulas. An approval behind every change.</p></div></section>`
    + `<div class="rr-info ${r.approvedBy ? '' : 'rr-info-warn'}">${RI.info}<span>${r.approvedBy ? `Reference version effective ${esc(r.effectiveDate)}, approved by ${esc(who(r.approvedBy))}${r.approvedAt ? ` on ${esc(r.approvedAt.slice(0, 10))}` : ''}. Approved versions are locked; use <strong>New rules version</strong> for any change. Payroll selects the version effective on its cutoff start.` : 'The starting rules are an unapproved template. Review employee coverage, contribution and tax tables, and your company policy before approving a version.'}</span></div>`
    + `<div class="rr-top">${rc('blue', RI.layers, 'Current Version', esc(r.effectiveDate), `<em class="rr-chip rr-chip-green">${r.approvedBy ? '✓ Effective' : 'Not approved'}</em>`)}${rc('green', RI.shield, 'Approval Status', r.approvedBy ? 'Approved' : 'Draft', `<small>${r.approvedBy ? `By ${esc(who(r.approvedBy))}` : 'Waiting for approval'}</small>`)}${rc('violet', RI.clock, 'Next Review', drafts.length ? esc(drafts[0].effectiveDate) : '—', `<small>${drafts.length ? `${drafts.length} draft version${drafts.length === 1 ? '' : 's'} to review` : 'No scheduled review'}</small>`)}${rc('red', RI.lock, 'Version Control', r.approvedBy ? 'Locked' : 'Open', `<small>${r.approvedBy ? 'Approved versions are read-only' : 'Draft can still be edited'}</small>`)}${canEdit('rules') ? `<button class="rr-new" data-add="rules">${RI.layers}${RI.plus}New Rules Version</button>` : ''}</div>`
    + `<div class="rr-grid"><section class="rr-panel"><h2 class="rr-title"><span class="rr-title-ico">${RI.calc}</span>Applicable Statutory / Company Payroll Rate</h2><div class="scroll-table rr-table">${table(['Work category', 'Underlying formula', 'Combined rate'], rateRows.map(([name, formula, rate]) => { const [tone, ic] = rowIcon(name); return [`<span class="rr-cat"><i class="rr-ic rr-ic-${tone}">${ic}</i>${name}</span>`, formula, `<span class="rr-rate">${Math.round(rate * 10000) / 100}%</span>`]; }))}</div><p class="rr-foot">${RI.info}NSD earnings add only the differential; base pay is counted once.</p></section>`
    + `<div class="rr-side"><section class="rr-panel"><h2 class="rr-title"><span class="rr-title-ico">${RI.list}</span>Rules History</h2><div class="scroll-table rr-table">${table(['Effective', 'Approval', 'Action'], state.rules.slice().sort((x, y) => y.effectiveDate.localeCompare(x.effectiveDate)).map(v => [v.effectiveDate, v.approvedBy ? esc(who(v.approvedBy)) : '<span class="rr-chip rr-chip-amber">Draft</span>', canEdit('rules') ? `<button class="rr-edit" data-edit="rules" data-id="${esc(v.id)}">${RI.pen}Review / Edit</button>` : '']))}</div></section>`
    + `<section class="rr-panel"><h2 class="rr-title"><span class="rr-title-ico">${RI.book}</span>Policy Reference</h2><p class="rr-policy">${esc(r.basis)}</p><a class="rr-link" href="https://nwpc.dole.gov.ph/wp-content/uploads/2024/11/Workers-Statutory-Monetary-Benefits-Handbook-2024-Edition.pdf" target="_blank" rel="noreferrer">${RI.ext}Read the DOLE/NWPC Handbook ↗</a></section></div></div>`;
}
// The newest version by effective date, draft or approved, so pending tables can be reviewed before approval.
const graceMinutes = () => (state?.rules || []).filter(r => r.approvedBy).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0]?.graceMinutes ?? 0;
const latestRules = () => state.rules.slice().sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate))[0];
async function signOut() {
  screenLockAsked = true;   // signing out on purpose: do not ask for the screen lock again until the app is reopened
  await api('/logout', {}); auth = { user: null }; state = null; currentRun = null;
  if (dialog.open) dialog.close();
  renderLogin();
}
// Excel / PDF download links for one report; the server checks the role again on download.
function downloads(key) {
  return `<span class="download-links" aria-label="Download"><a class="small download-link" href="/api/reports/${key}.xlsx" download>Excel</a><a class="small download-link" href="/api/reports/${key}.pdf" download>PDF</a></span>`;
}
async function reportsPage() {
  const [reports, lib] = await Promise.all([api('/reports'), loadReportLibrary().catch(() => null)]);
  const libraryHtml = lib ? await lib.libraryPanel() : '';
  const runs = state.runs.filter(r => r.status === 'posted').sort((a, b) => b.start.localeCompare(a.start));
  const hr = reports.filter(r => r.hr201), other = reports.filter(r => !r.hr201 && !r.template), depts = hrContext?.departments || [];
  const filterForm = r => r.filters.length ? `<form class="report-filters" data-report="${esc(r.key)}">${r.filters.includes('department') ? `<select name="department" aria-label="Department"><option value="">All departments</option>${depts.map(d => `<option>${esc(d)}</option>`).join('')}</select>` : ''}${r.filters.includes('status') ? '<select name="status" aria-label="Status"><option value="">Active and inactive</option><option>Active</option><option>Inactive</option><option>Archived</option></select>' : ''}${r.filters.includes('from') ? '<input type="date" name="from" aria-label="From date">' : ''}${r.filters.includes('to') ? '<input type="date" name="to" aria-label="To date">' : ''}${r.filters.includes('month') ? `<input type="month" name="month" aria-label="Month" value="${today().slice(0, 7)}">` : ''}</form>` : '';
  // Nov 25, 2026 design: hero, summary cards, HR 201 reports with icons, other reports as tiles, templates beside
  // payroll registers and the report library.
  const ri = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const RI = { people: ri('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>'), tree: ri('<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-2h12v2"/>'), bars: ri('<path d="M4 20h16"/><rect x="6" y="12" width="3" height="6" rx="1"/><rect x="11" y="8" width="3" height="10" rx="1"/><rect x="16" y="4" width="3" height="14" rx="1"/>'), add: ri('<circle cx="9" cy="8" r="4"/><path d="M2 21c0-3.9 3.1-7 7-7 1.8 0 3.4.7 4.6 1.8M19 14v6M16 17h6"/>'), doc: ri('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'), memo: ri('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/>'), cap: ri('<path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/>'), gauge: ri('<path d="M4 18a8 8 0 1 1 16 0"/><path d="m12 18 4-5"/>'), cal: ri('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), plane: ri('<path d="M10 3 8 10H3l-1 2 6 2-2 6h2l5-6 6 1 2-2-6-3 1-7Z"/>'), clock: ri('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), coins: ri('<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>'), bank: ri('<path d="M3 10 12 4l9 6M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>'), id: ri('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.2"/><path d="M5.5 16c.6-1.6 1.9-2.4 3.5-2.4s2.9.8 3.5 2.4M15 10h3M15 13h3"/>'), folder: ri('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1H3z"/><path d="M3 10h18l-2 9H5z"/>'), dl: ri('<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>') };
  const repIcon = t => (/masterlist|directory|employee list/i.test(t) ? RI.people : /department|headcount/i.test(t) ? RI.tree : /classification|summary/i.test(t) ? RI.bars : /new hire/i.test(t) ? RI.add : /memo|acknowledg/i.test(t) ? RI.memo : /training/i.test(t) ? RI.cap : /probation|review/i.test(t) ? RI.gauge : /leave/i.test(t) ? RI.plane : /attendance|time/i.test(t) ? RI.clock : /loan|payroll|pay|13th/i.test(t) ? RI.coins : /contribution|remit|bir|tax/i.test(t) ? RI.bank : /id|personal|government/i.test(t) ? RI.id : /document|201/i.test(t) ? RI.doc : RI.folder);
  const rpCard = (tone, icon, value, label) => `<div class="rp-card rp-${tone}"><span>${icon}</span><div><strong>${value}</strong><small>${label}</small></div></div>`;
  shell(`<section class="dp-hero rp-hero"><span class="rp-hero-art" aria-hidden="true"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#fff" opacity=".85"/><rect x="26" y="14" width="48" height="64" rx="10" fill="#2f6df0"/><path d="M36 30h28M36 40h28M36 50h16" stroke="#fff" stroke-width="5" stroke-linecap="round"/><g fill="#fff"><rect x="54" y="58" width="5" height="12" rx="1"/><rect x="61" y="52" width="5" height="18" rx="1"/><rect x="47" y="62" width="5" height="8" rx="1"/></g></svg></span><div class="dp-hello"><span>People Operations</span><h1>Reports &amp; Downloads</h1><p>Download ready-to-use reports in Excel or PDF. Files contain only what your role may see.</p></div></section>
    <div class="rp-cards">${rpCard('blue', RI.folder, reports.length, 'Available Reports')}${rpCard('green', RI.doc, hr.length, 'HR 201 Reports')}${rpCard('violet', RI.coins, LEGACY.includes(auth.user.role) ? runs.length : '—', 'Payroll Registers')}${rpCard('orange', RI.dl, other.length, 'Other Reports')}</div>` +
    (hr.length ? `<section class="panel rp-panel"><div class="panel-head"><h2 class="rp-title"><span>${RI.doc}</span>HR 201 Reports</h2><span class="legend">Choose filters, then download.</span></div><ul class="report-list wide rp-list">${hr.map(r => `<li><span class="rp-name"><i>${repIcon(r.title)}</i>${esc(r.title)}</span>${filterForm(r)}<span class="download-links"><a class="small download-link" data-report-link="${esc(r.key)}" data-format="xlsx" href="/api/reports/${esc(r.key)}.xlsx" download>Excel</a><a class="small download-link" data-report-link="${esc(r.key)}" data-format="pdf" href="/api/reports/${esc(r.key)}.pdf" download>PDF</a></span></li>`).join('')}</ul></section>` : '') +
    (other.length ? `<section class="panel rp-panel"><div class="panel-head"><h2 class="rp-title"><span>${RI.folder}</span>Attendance, Leave &amp; Payroll Reports</h2><span class="legend">${other.length} reports available to your role</span></div><ul class="report-list rp-tiles">${other.map(r => r.filters.length ? `<li><span class="rp-name"><i>${repIcon(r.title)}</i>${esc(r.title)}</span>${filterForm(r)}<span class="download-links"><a class="small download-link" data-report-link="${esc(r.key)}" data-format="xlsx" href="/api/reports/${esc(r.key)}.xlsx?month=${today().slice(0, 7)}" download>Excel</a><a class="small download-link" data-report-link="${esc(r.key)}" data-format="pdf" href="/api/reports/${esc(r.key)}.pdf?month=${today().slice(0, 7)}" download>PDF</a></span></li>` : `<li><span class="rp-name"><i>${repIcon(r.title)}</i>${esc(r.title)}</span>${downloads(r.key)}</li>`).join('')}</ul></section>` : '') + '<div class="rp-two"><div class="rp-col">' +
    (lib ? lib.templatesPanel(reports) : '') + '</div><div class="rp-col">' +
    (LEGACY.includes(auth.user.role) ? `<section class="panel rp-panel"><div class="panel-head"><h2 class="rp-title"><span>${RI.coins}</span>Payroll Registers</h2><span class="legend">One file per posted cutoff.</span></div>${table(['Period', 'Headcount', 'Total', ''], runs.map(r => [`${r.start} → ${r.end}`, r.rows.length, money(r.totals.net), `<span class="download-links"><a class="small download-link" href="/api/runs/${r.id}.xlsx" download>Excel</a><a class="small download-link" href="/api/runs/${r.id}.pdf" download>PDF</a></span>`]))}</section>` : '') + libraryHtml + '</div></div>');
  if (lib) lib.bind(document.querySelector('.content'), () => reportsPage().catch(e => toast(e.message)));
  // Keep each download link in step with its filters.
  document.querySelector('.content').addEventListener('change', event => {
    const form = event.target.closest('[data-report]'); if (!form) return;
    const params = new URLSearchParams([...new FormData(form)].filter(([, v]) => v)).toString();
    form.closest('li').querySelectorAll('[data-report-link]').forEach(a => { a.href = `/api/reports/${a.dataset.reportLink}.${a.dataset.format}${params ? `?${params}` : ''}`; });
  });
}
// Audit Trail (Nov 25, 2026 design): hero, four summary cards, search + action / actor / date filters, Excel / PDF,
// table with initials, action chips (icon by kind of action) and Inspect Change. The list is the latest 1,000 events.
let auditFilter = { q: '', action: '', actor: '', from: '', to: '' };
async function auditPage() {
  const entries = await api('/audit');
  const ai = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const AI = { doc: ai('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 7h6M9 11h6M9 15h4"/>'), person: ai('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'), gear: ai('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>'), cal: ai('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), clock: ai('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), search: ai('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'), reset: ai('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'), eye: ai('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>'), db: ai('<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>') };
  const ACT = [[/delete|remove|reject|cancel|disable|revers/i, 'red', ai('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>')], [/import|upload/i, 'blue', ai('<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>')], [/fingerprint|passkey|sign-in|login|feishu/i, 'violet', ai('<path d="M12 11v3a6 6 0 0 1-2 4.5M8 11a4 4 0 0 1 8 0v2M5 11a7 7 0 0 1 14 0v1"/>')], [/approve|verify|confirm|post|release|issue|publish/i, 'green', ai('<path d="m6 12.5 4 4 8-9"/>')], [/add|create|apply|request|file/i, 'blue', ai('<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>')], [/./, 'green', ai('<path d="M5 4h11l3 3v13H5Z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>')]];
  const chip = action => { const [, tone, icon] = ACT.find(([re]) => re.test(action)); return `<span class="au-chip au-${tone}">${icon}${esc(String(action).replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()))}</span>`; };
  const ini = n => String(n || '?').split(/[\s.]+/).filter(Boolean).map(x => x[0]).filter((_, i, arr) => i === 0 || i === arr.length - 1).join('').toUpperCase();
  const stamp = iso => new Date(iso).toLocaleString('en-US', { timeZone: 'Asia/Manila', month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const actions = [...new Set(entries.map(e => e.action))].sort(), actors = [...new Set(entries.map(e => e.actor))].sort((x, y) => who(x).localeCompare(who(y)));
  const latest = entries[0], latestDay = latest ? new Date(latest.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : '';
  const draw = () => {
    const f = auditFilter, q = f.q.trim().toLowerCase();
    const list = entries.map((e, i) => ({ e, i })).filter(({ e }) => (!f.action || e.action === f.action) && (!f.actor || e.actor === f.actor))
      .filter(({ e }) => { const d = new Date(e.at).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }); return (!f.from || d >= f.from) && (!f.to || d <= f.to); })
      .filter(({ e }) => !q || `${who(e.actor)} ${e.actor} ${e.action} ${e.kind} ${e.recordId}`.toLowerCase().includes(q));
    const card = (tone, icon, value, label, sub = '') => `<div class="au-card au-c-${tone}"><span>${icon}</span><div><strong>${value}</strong><small>${label}</small>${sub ? `<em>${sub}</em>` : ''}</div></div>`;
    shell(`<section class="dp-hero au-hero"><span class="au-hero-art" aria-hidden="true"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="46" fill="#fff" opacity=".85"/><rect x="24" y="16" width="44" height="58" rx="8" fill="#2f6df0"/><path d="M32 30h20M32 40h28M32 50h16" stroke="#fff" stroke-width="5" stroke-linecap="round"/><circle cx="64" cy="62" r="13" fill="#fff" stroke="#14306e" stroke-width="6"/><path d="m73 71 11 11" stroke="#14306e" stroke-width="8" stroke-linecap="round"/></svg></span><div class="dp-hello"><span>People Operations</span><h1>Audit Trail</h1><p>Track who changed what, when, and why. Payroll snapshots preserve their original records.</p></div></section>
      <div class="au-cards">${card('blue', AI.doc, entries.length.toLocaleString(), 'Total Events')}${card('blue', AI.person, actors.length, 'Unique Actors')}${card('blue', AI.gear, actions.length, 'Action Types')}${card('blue', AI.cal, latest ? (latestDay === today() ? 'Today' : esc(new Date(latest.at).toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric' }))) : '—', 'Latest Activity', latest ? esc(new Date(latest.at).toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })) : '')}</div>
      <section class="au-panel"><div class="au-head"><h2>${AI.clock}Recent Activity</h2><span class="au-files">${downloads('audit')}<small>Last 1,000 events</small></span></div>
        <div class="au-tools"><label class="au-search">${AI.search}<input type="search" data-au="q" value="${esc(f.q)}" placeholder="Search by actor, action, or record…" aria-label="Search by actor, action, or record"></label>
          <label class="field">Action Type<select data-au="action"><option value="">All Actions</option>${actions.map(x => `<option value="${esc(x)}" ${f.action === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></label>
          <label class="field">Actor<select data-au="actor"><option value="">All Actors</option>${actors.map(x => `<option value="${esc(x)}" ${f.actor === x ? 'selected' : ''}>${esc(who(x))}</option>`).join('')}</select></label>
          <label class="field">From<input type="date" data-au="from" value="${esc(f.from)}"></label><label class="field">To<input type="date" data-au="to" value="${esc(f.to)}"></label>
          <button class="au-reset" data-au-reset>${AI.reset}Reset Filters</button></div>
        <div class="au-table"><table><thead><tr><th>Time ↓</th><th>Actor</th><th>Action</th><th>Record</th><th></th></tr></thead><tbody>
          ${list.length ? list.map(({ e, i }) => `<tr><td class="au-time">${AI.cal}${esc(stamp(e.at))}</td><td><span class="au-actor"><i>${esc(ini(who(e.actor)))}</i>${esc(who(e.actor))}</span></td><td>${chip(e.action)}</td><td class="au-rec"><strong>${esc(e.kind)}</strong><small>${esc(e.recordId)}</small></td><td class="au-act"><button class="au-inspect" data-audit-index="${i}">${AI.eye}Inspect Change</button></td></tr>`).join('') : '<tr><td colspan="5" class="au-empty">No events match these filters.</td></tr>'}
        </tbody></table></div><p class="au-foot">Showing ${list.length.toLocaleString()} of ${entries.length.toLocaleString()} events</p></section>`);
    const root = document.querySelector('.content');
    root.querySelectorAll('[data-audit-index]').forEach(b => b.onclick = () => showObject('Audit event', entries[Number(b.dataset.auditIndex)]));
    const qbox = root.querySelector('[data-au="q"]');
    qbox.oninput = () => { auditFilter.q = qbox.value; const pos = qbox.selectionStart; draw(); const again = document.querySelector('[data-au="q"]'); again.focus(); again.setSelectionRange(pos, pos); };
    root.querySelectorAll('select[data-au], input[type=date][data-au]').forEach(el => { el.onchange = () => { auditFilter[el.dataset.au] = el.value; draw(); }; });
    root.querySelector('[data-au-reset]').onclick = () => { auditFilter = { q: '', action: '', actor: '', from: '', to: '' }; draw(); };
  };
  draw();
}
// Two-factor sign-in is required for HR, HR Staff, Payroll and Management accounts (server enforced).
function renderForcedMfa() {
  app.innerHTML = `<main class="login-shell forced-password nv-auth"><section class="panel login-card nv-auth-card nv-auth-mfa"><div class="nv-auth-band"><span class="nv-auth-ico"></span><span>Account security</span></div><div class="panel-body"><h1>Set up two-factor sign-in</h1><p class="sub">Signed in as ${esc(auth.user.username)}. HR, Payroll and Management accounts must use an authenticator app (Google Authenticator, Microsoft Authenticator…) before continuing.</p>
    <form id="forced-mfa" class="form-grid one"><input type="hidden" name="action" value="begin"><label class="field">Your password<input type="password" name="password" required autocomplete="current-password"></label><div data-mfa-step></div>
    <div class="actions"><button class="primary">Get setup key</button><button type="button" data-signout>Sign out</button></div></form></div></section></main>`;
  const form = app.querySelector('#forced-mfa');
  form.onsubmit = async event => {
    event.preventDefault();
    try {
      const result = await api('/mfa', Object.fromEntries(new FormData(form)));
      if (result.secret) { form.querySelector('[data-mfa-step]').innerHTML = `<p>Add this key in your authenticator app (account: ${esc(auth.user.username)}, 6 digits, 30 seconds):</p><code class="mfa-key">${esc(result.secret)}</code><label class="field">Current 6-digit code<input name="code" inputmode="numeric" required maxlength="6" autocomplete="one-time-code"></label>`; form.elements.action.value = 'confirm'; form.querySelector('.primary').textContent = 'Confirm and finish'; return; }
      auth = { user: null }; renderLogin(); toast('Two-factor sign-in is set up. Sign in again with your password and the code from the app.');
    } catch (error) { toast(error.message); }
  };
}
function renderForcedPassword() {
  app.innerHTML = `<main class="login-shell forced-password nv-auth"><section class="panel login-card nv-auth-card nv-auth-key"><div class="nv-auth-band"><span class="nv-auth-ico"></span><span>First sign-in</span></div><div class="panel-body"><h1>Choose your own password</h1><p class="sub">Signed in as ${esc(auth.user.username)}. Your account was created with a default password; set your own before continuing.</p>
    <form id="forced-password" class="form-grid one"><label class="field">Default / current password<input type="password" name="currentPassword" required autocomplete="current-password"></label>
    <label class="field">New password (at least 9 characters)<input type="password" name="newPassword" required minlength="9" maxlength="200" autocomplete="new-password"></label>
    <label class="field">Confirm new password<input type="password" name="confirm" required minlength="9" maxlength="200" autocomplete="new-password"></label>
    <div class="actions"><button class="primary">Save password</button><button type="button" data-signout>Sign out</button></div></form></div></section></main>`;
  app.querySelector('#forced-password').onsubmit = async event => {
    event.preventDefault(); const f = new FormData(event.target);
    if (f.get('newPassword') !== f.get('confirm')) { toast('The new passwords do not match.'); return; }
    if (f.get('newPassword') === f.get('currentPassword')) { toast('Choose a password different from the default.'); return; }
    try { await api('/password', { currentPassword: f.get('currentPassword'), newPassword: f.get('newPassword') }); auth = { user: null }; renderLogin(); passwordSaved(); } catch (error) { toast(error.message); }
  };
}
function render() {
  if (!auth?.user) { renderLogin(); return; }
  if (auth.user.username && lastUser.get() !== auth.user.username) lastUser.set(auth.user.username);   // remembered for the next sign-in on this device
  if (auth.user.mustChangePassword) { renderForcedPassword(); return; }
  if (auth.user.mfaRequired) { renderForcedMfa(); return; }
  offerInstall();
  startLive();
  if (auth.user.role === 'employee') { portal.draw(employeeData, auth); return; }
  if (page === 'overview') page = 'dashboard';
  if (page === 'employees') page = 'files';
  if (page === 'bir') page = 'bir1601c';   // #/bir is a short link to BIR 1601-C
  if (!LEGACY.includes(auth.user.role) && !['dashboard', 'files', 'employee201', 'datasheets', 'memos', 'trainings', 'reports', ...(auth.user.role === 'maker' ? ['audit'] : []), 'approvals', 'movements'].includes(page)) page = 'dashboard';
  const hrPages = { annual: () => { const y = annualYear; annualYear = null; return thirteenthUi.open(y); }, contributions: () => contributionsUi.render(), benefits: async () => { try { return (await loadBenefits()).render(); } catch { shell(heading('Benefits', '') + '<div class="notice">Benefits will be available after the HR server restarts.</div>'); } }, bir1601c: async () => (await loadBir()).render(), discipline: async () => { const ui = await loadDiscipline(); const o = renderOptions; renderOptions = {}; return ui.render(o.caseId || null, o.employeeId !== undefined ? { employeeId: o.employeeId } : {}); }, loans: () => loansUi.render(), dashboard: () => hrDashboard.render(), files: () => files.directory(), employee201: () => files.drawProfile(), datasheets: () => hrAdmin.datasheets(), memos: () => memos.render(), trainings: () => trainings.render(), settings: () => hrAdmin.settingsPage() };
  if (hrPages[page]) { hrPages[page]().catch(e => { shell(`<div class="notice">${esc(e.message)}</div>`); }); return; }
  if (page === 'live') page = 'attendance';   // Live attendance is part of the Attendance page
  if (page === 'profile') { profiles.redraw().catch(e => toast(e.message)); return; }
  const views = { overview, employees: employeesPage, attendance: attendancePage, leave: leavePage, payroll: payrollPage, loans: loansPage, deductions: deductionsPage, holidays: holidaysPage, rules: rulesPage };
  if (page === 'audit') { auditPage().catch(e => toast(e.message)); return; }
  if (page === 'movements') { shell('<div data-mv-page><div class="loading">Loading…</div></div>'); import('./movements-ui.js').then(m => m.mountMovements(document.querySelector('[data-mv-page]'), { api, esc, badge, toast, openDialog, dialog, today })).catch(e => toast(e.message)); return; }
  if (page === 'myapprovals') { import('./approvals-inbox.js').then(m => m.inboxPage({ api, esc, shell, heading, table, badge, toast })).catch(e => toast(e.message)); return; }
  if (page === 'approvals' || page === 'users') { import('./access-ui.js').then(m => m[page === 'users' ? 'usersPage' : 'approvalsPage']({ api, esc, shell, heading, table, badge, account: () => account() })).catch(e => toast(e.message)); return; }
  if (page === 'reports') { reportsPage().catch(e => toast(e.message)); return; }
  // An unknown page (old link, mistyped address) opens the dashboard instead of failing with 'views[page] is not a function'.
  if (typeof views[page] !== 'function') { page = 'dashboard'; history.replaceState(null, '', '#/dashboard'); render(); return; }
  shell(views[page]());
  // Dropdowns with a search box inside (Payroll → Employee). Loaded on demand: if the file cannot be loaded (e.g. the
  // server has not been restarted to serve it), the plain dropdown stays and the page still works.
  if (document.querySelector('select[data-searchable]')) import('./searchable-select.js').then(m => m.enhanceAll()).catch(() => {});
  // Attendance: today's live attendance comes first, above the requests and the records.
  if (page === 'attendance' && ['explanations', 'reviewed'].includes(attendanceView)) {
    const view = attendanceView;
    api('/explanations').then(data => { const box = document.querySelector('[data-explanations]'); if (box && page === 'attendance' && attendanceView === view) { box.innerHTML = portal.explanationsSection(data, view === 'reviewed' ? 'reviewed' : 'open'); showExplanationFocus(box); } }).catch(error => toast(error.message));
  }
  if (page === 'attendance' && attendanceView === 'overtime') { const box = document.querySelector('[data-overtime-apps]'); if (box) overtimeUi.fill(box); }
  if (page === 'payroll' && currentRun && !currentRun.id && currentRun.reviewItems?.length) { const box = document.querySelector('[data-payroll-review]'); if (box) import('./payroll-review.js').then(m => { box.innerHTML = m.reviewHtml(currentRun, esc); m.bindReview(box, { api, toast }, async () => { const r = currentRun; currentRun = await api('/payroll/preview', { start: r.start, end: r.end, pay13th: r.pay13th, ...(r.employeeIds ? { employeeIds: r.employeeIds } : {}) }); render(); }); }).catch(() => { box.innerHTML = '<p class="muted">The review list is available after the HR server restarts.</p>'; }); }
  if (page === 'attendance' && attendanceView === 'requests') { const box = document.querySelector('[data-hr-requests]'); if (box) import('./requests-ui.js').then(m => m.createHrRequests({ api, esc, badge, openDialog, dialog, toast, onLeave: () => { location.hash = '#/leave'; } }).fill(box, (() => { const ref = requestToOpen; requestToOpen = ''; return ref; })())).catch(() => { box.innerHTML = '<p class="muted">This page is available after the HR server restarts.</p>'; }); }
  if (page === 'attendance' && attendanceView === 'clock') { const box = document.querySelector('[data-clock-records]'); if (box) loadClockRecords().then(ui => ui.fill(box)).catch(() => { box.innerHTML = '<p class="muted">This page is available after the HR server restarts.</p>'; }); }
  if (page === 'attendance' && !['explanations', 'reviewed', 'overtime'].includes(attendanceView) && liveData && ['admin', 'hr'].includes(auth.user.role)) {
    const live = document.createElement('div'); live.dataset.liveBlock = ''; live.innerHTML = portal.live(liveData);
    (document.querySelector('.content .at-hero') || document.querySelector('.content .page-heading'))?.after(live);
  }
  if (page === 'attendance' && attendanceView === 'timecard') {
    timecard.bind((employeeId, date) => edit('attendance', null, newAttendanceFor(employeeId, date)), async (employeeId, start, end) => {
      payrollEmployee = employeeId; currentRun = await api('/payroll/preview', { start, end, pay13th: false, employeeIds: [employeeId] }); page = 'payroll'; render();
    }, applyLateOffset);
    timecard.fill();
  }
  if (page === 'payroll' && ['admin', 'hr', 'payroll', 'viewer'].includes(auth.user.role)) {
    thirteenthUi.section(y => { annualYear = y; page = 'annual'; render(); }).then(box => { if (page === 'payroll') document.querySelector('.content')?.append(box); }).catch(error => toast(error.message));
  }
  if (page === 'overview') {
    if (liveData) { const live = document.createElement('div'); live.innerHTML = portal.live(liveData); document.querySelector('.content').append(live); }
    const section = document.createElement('section'); section.className = 'panel';
    section.innerHTML = '<div class="panel-head"><h2>Upcoming work anniversaries</h2><span class="legend">Next 60 days</span></div>' + table(['Employee', 'Anniversary', ''], (state.anniversaries || []).map(e => [employee(e.employeeId), e.nextAnniversary, `<button class="small" data-profile="${esc(e.employeeId)}">Open profile</button>`]), 'No upcoming anniversaries. Add confirmed joining dates to employee records.');
    document.querySelector('.content').append(section);
  }
}
// Attendance Reports card (Dec 3, 2026 design): navy header with a calendar icon and stripes over the tab row.
function attendanceReports(views) {
  const ico = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4M8 15.5h8M12 13v5"/></svg>';
  return `<section class="atr"><header class="atr-head"><span class="atr-ico">${ico}</span><div><h2>Attendance Reports</h2><p>View and manage attendance-related reports and records.</p></div></header><div class="atr-body">${views}</div></section>`;
}
function openDialog(title, body, footer = '') { dialog.classList.remove('rrd-dialog', 'dsh-dialog', 'acx-dialog', 'nc-dialog', 'ef-dialog', 'wide-dialog', 'bne-dialog', 'brm-dialog', 'pcd-dialog', 'trf-dialog', 'dpp-dialog', 'erv-dialog'); dialog.innerHTML = `<div class="dialog-head"><h2>${esc(title)}</h2><button class="small" data-close aria-label="Close dialog">✕</button></div>${body}${footer}`; if (!dialog.open) dialog.showModal(); }
function showObject(title, value) {
  const renderValue = v => typeof v === 'object' && v !== null ? `<dl class="details-grid">${Object.entries(v).map(([k, x]) => `<div><dt>${esc(names[k] || label(k))}</dt><dd>${renderValue(x)}</dd></div>`).join('')}</dl>` : esc(String(v ?? '—'));
  openDialog(title, `<div class="dialog-body">${renderValue(value)}</div>`);
}
// Manual adjustments for the cutoff plus the payslip, on the employee's computation screen.
function computationTools(r) {
  const run = currentRun, list = state.adjustments.filter(a => a.employeeId === r.employeeId && a.date >= run.start && a.date <= run.end);
  const kinds = { additional: 'Additional pay', allowance: 'Allowance', otherDeduction: 'Deduction' };
  const editable = !run.id && canEdit('adjustments');
  const slip = run.id
    ? `<a class="button primary" href="/api/runs/${esc(run.id)}/payslips/${esc(r.employeeId)}.pdf" target="_blank" rel="noopener">Open posted payslip (PDF)</a>`
    : `<button class="primary" data-payslip-preview="${esc(r.employeeId)}">Preview payslip (PDF)</button><span class="legend">Draft built from this computation. Changes below appear in the next preview.</span>`;
  return `<section class="computation-tools"><div class="computation-slip">${slip}</div>
    <h3>Manual adjustments this cutoff</h3>
    ${table(['Date', 'Type', 'Amount', 'Reason', 'Approved', ''], list.map(a => [a.date, kinds[a.kind] || esc(a.kind), `${a.kind === 'otherDeduction' ? '−' : '+'}${money(a.amount)}`, esc(a.reason), a.approved ? 'Yes' : badge('Needs approval', 'pending'), editable ? editButton('adjustments', a.id) : '']), 'No manual adjustments in this cutoff.')}
    <h3>Manual time &amp; pay entry</h3>
    ${r.manualEntry ? `<div class="notice compact manual-summary"><strong>${r.manualEntry.mode === 'replace' ? 'Manual figures replace attendance for this cutoff' : 'Manual hours added on top of attendance'}</strong><br>${manualSummary(r.manualEntry, r.payBasis)}<br><small>By ${esc(r.manualEntry.updatedBy)} · ${esc(r.manualEntry.reason)}</small></div>` : '<p class="legend">None. Pay comes from attendance records.</p>'}
    ${editable ? `<button class="small" data-manual-entry="${esc(r.employeeId)}">${r.manualEntry ? 'Edit manual entry' : '✎ Enter figures manually'}</button>` : ''}
    <h3>Company deductions</h3>
    ${table(['Deduction', 'Amount', 'When', 'Status', ''], (state.deductions || []).filter(d => d.employeeId === r.employeeId).map(d => [esc(d.name), money(d.amount), SCHEDULE_LABEL[d.schedule], badge(d.active ? 'Active' : 'Paused', d.active ? '' : 'neutral'), !run.id ? editButton('deductions', d.id) : '']), 'No company deductions for this employee.')}
    ${!run.id && canEdit('deductions') ? `<button class="small" data-computation-deduction="${esc(r.employeeId)}">＋ Add company deduction</button>` : ''}
    <p class="computation-contrib">${['admin', 'hr', 'payroll'].includes(auth.user.role) ? `<button class="small" data-computation-contrib="${esc(r.employeeId)}">Review SSS / PhilHealth / Pag-IBIG basis</button>` : ''}${r.contributionChangeId ? ' <span class="legend">An approved contribution adjustment applies to this cutoff.</span>' : ''}</p>
    ${editable ? `<button class="small" data-computation-add="${esc(r.employeeId)}">＋ Add adjustment</button>` : run.id ? '<p class="legend">Posted payroll is locked; record corrections as an adjustment in an open cutoff.</p>' : ''}
  </section>`;
}
// Manual time & pay entry: HR types days, absences, late / undertime and hours for one cutoff.
const MANUAL_HOURS = [['regularOT', 'Overtime (regular day)'], ['restDay', 'Rest day hours'], ['restOT', 'Rest day overtime'], ['specialHoliday', 'Special holiday hours worked'], ['specialOT', 'Special holiday overtime'], ['regularHoliday', 'Regular holiday hours worked'], ['regularHolidayOT', 'Regular holiday overtime'], ['nightDiff', 'Night differential hours (10 PM–6 AM)']];
function manualSummary(m, basis) {
  const parts = [];
  if (m.mode === 'replace') { if (basis === 'daily') parts.push(`${m.daysWorked} days worked`); if (m.absenceDays) parts.push(`${m.absenceDays} absent day(s)`); if (m.lateMinutes) parts.push(`late ${m.lateMinutes} min`); if (m.undertimeMinutes) parts.push(`undertime ${m.undertimeMinutes} min`); }
  for (const [k, label] of MANUAL_HOURS) if (m.hours?.[k]) parts.push(`${label.toLowerCase()}: ${m.hours[k]} h`);
  return esc(parts.join(' · ') || 'No figures');
}
const OVERRIDABLE = [['basic', 'Basic salary', 'earnings'], ['regularOT', 'Regular overtime', 'earnings'], ['restDay', 'Rest day pay', 'earnings'], ['restOT', 'Rest day OT', 'earnings'], ['nsd', 'Night differential', 'earnings'], ['specialHoliday', 'Special holiday pay', 'earnings'], ['specialOT', 'Special holiday OT', 'earnings'], ['regularHoliday', 'Regular holiday pay', 'earnings'], ['regularHolidayOT', 'Regular holiday OT', 'earnings'], ['otherHoliday', 'Other holiday pay', 'earnings'], ['otherOT', 'Other holiday OT', 'earnings'], ['additional', 'Adjustment', 'earnings'], ['allowance', 'Allowance', 'earnings'], ['absence', 'Absence / unpaid leave', 'deductions'], ['undertime', 'Undertime', 'deductions'], ['other', 'Other deductions', 'deductions'], ['tax', 'Withholding tax', 'deductions']];
// Net pay as a form: every earning and deduction in its own box. Editable boxes save as manual overrides (with a
// reason); government contributions and loans keep their own approval / balance flows and are shown read-only.
const NET_EARNINGS = [['basic', 'Basic pay (days credited)'], ['leavePay', 'Leave pay', true], ['regularOT', 'Overtime'], ['nsd', 'Night differential'], ['restDay', 'Rest day pay'], ['restOT', 'Rest day overtime'], ['regularHoliday', 'Regular holiday pay'], ['regularHolidayOT', 'Regular holiday overtime'], ['specialHoliday', 'Special holiday pay'], ['specialOT', 'Special holiday overtime'], ['otherHoliday', 'Other holiday pay'], ['otherOT', 'Other holiday overtime'], ['allowance', 'Allowance'], ['additional', 'Adjustment'], ['thirteenth', '13th month pay', true]];
const NET_DEDUCTIONS = [['SSS', 'SSS'], ['PhilHealth', 'PhilHealth'], ['Pag-IBIG', 'Pag-IBIG'], ['tax', 'Withholding tax'], ['sssLoan', 'SSS loan'], ['pagibigLoan', 'Pag-IBIG loan'], ['salaryDeduction', 'Salary loan'], ['loans', 'Other loans', true], ['undertime', 'Undertime'], ['other', 'Other deductions']];
function netPayDialog(employeeId, focus = 'net') {
  const row = currentRun.rows.find(r => r.employeeId === employeeId), m = row.manualEntry, editable = canEdit('adjustments') && !currentRun.id;
  computationContext = { employeeId, start: currentRun.start, end: currentRun.end, pay13th: currentRun.pay13th, employeeIds: currentRun.employeeIds };
  const original = key => (row.overrides || []).find(o => o.component === key)?.original;
  // Salary loans from Employee Loans show in the Salary loan box (read-only there); Other loans keeps the other types.
  const salaryLoanModule = (row.loanDeductions || []).filter(l => l.type === 'Salary Loan').reduce((s, l) => s + l.amount, 0);
  const shown = (side, key) => (side === 'deductions' && key === 'salaryDeduction' ? (row.deductions.salaryDeduction || 0) + salaryLoanModule : side === 'deductions' && key === 'loans' ? Math.round(((row.deductions.loans || 0) - salaryLoanModule) * 100) / 100 : row[side][key] || 0);
  const box = (side, [key, label, locked]) => {
    if (key === 'salaryDeduction' && salaryLoanModule) locked = true;
    const value = shown(side, key), always = ['basic', 'tax', 'SSS', 'PhilHealth', 'Pag-IBIG', 'sssLoan', 'pagibigLoan', 'salaryDeduction'].includes(key);
    const computed = original(key);
    if (!value && computed === undefined && !always && (locked || !['allowance', 'additional', 'regularOT', 'nsd', 'absence', 'undertime', 'other'].includes(key))) return '';
    return `<label class="net-box${computed !== undefined ? ' overridden' : ''}${locked || !editable ? ' locked' : ''}"><span>${esc(label)}</span>
      <input type="number" step="0.01" min="0" name="${esc(key)}" data-side="${side}" data-computed="${computed ?? value}" value="${value}" ${locked || !editable ? 'readonly tabindex="-1"' : ''} aria-label="${esc(label)}">
      ${computed !== undefined ? `<small>Manual · computed ${money(computed)}</small>` : ''}</label>`;
  };
  openDialog(`Pay computation · ${row.employeeName}`, `<form id="net-form"><div class="dialog-body"><p class="sub">${esc(currentRun.start)} — ${esc(currentRun.end)} · ${currentRun.id ? 'Posted (read-only)' : 'Draft (not yet posted)'}</p>
    <div class="net-columns"><fieldset class="net-side"><legend>Earnings</legend>${NET_EARNINGS.map(f => box('earnings', f)).join('')}<div class="net-total"><span>Gross pay</span><strong data-net-gross>${money(row.gross)}</strong></div></fieldset>
    <fieldset class="net-side"><legend>Deductions</legend>${NET_DEDUCTIONS.map(f => box('deductions', f)).join('')}<div class="net-total"><span>Total deductions</span><strong data-net-deductions>${money(row.totalDeductions)}</strong></div></fieldset></div>
    <div class="net-pay"><span>Net pay</span><strong data-net-pay>${money(row.net)}</strong></div>
    ${editable ? `<p class="legend">Type over an amount to change it. Changed boxes are labelled Manual and keep the computed amount for reference. Withholding tax is recomputed after earnings change unless you set it here. Contribution changes here apply to this cutoff only (the employee’s contribution basis stays the same). Loans are changed in Employee Loans.</p>` : ''}</div>
    <div class="dialog-foot pay-foot"><button type="button" data-net-breakdown>View computation</button><button type="button" data-close>Close</button>${editable ? '<button class="primary">Save and recalculate</button>' : ''}</div></form>`);
  dialog.classList.add('wide-dialog');
  const form = dialog.querySelector('#net-form');
  // Opened from Basic pay: put the cursor in the basic pay box; from Gross / Net: highlight that total.
  if (focus === 'basic' && editable) form.elements.basic?.focus();
  else form.querySelector(focus === 'gross' ? '[data-net-gross]' : '[data-net-pay]')?.closest('div')?.classList.add('net-focus');
  const totals = () => {
    const sum = side => [...form.querySelectorAll(`input[data-side="${side}"]`)].reduce((s, i) => s + Number(i.value || 0), 0);
    const restE = Object.entries(row.earnings).filter(([k]) => !form.elements[k]).reduce((s, [, v]) => s + v, 0), restD = Object.entries(row.deductions).filter(([k]) => !form.elements[k]).reduce((s, [, v]) => s + v, 0) - (form.elements.loans ? 0 : salaryLoanModule);
    const gross = sum('earnings') + restE, ded = sum('deductions') + restD;
    form.querySelector('[data-net-gross]').textContent = money(gross); form.querySelector('[data-net-deductions]').textContent = money(ded); form.querySelector('[data-net-pay]').textContent = money(gross - ded);
    form.querySelectorAll('input[data-side]').forEach(i => i.closest('.net-box').classList.toggle('changed', Math.abs(Number(i.value || 0) - Number(i.dataset.computed)) > 0.004));
  };
  form.addEventListener('input', totals);
  form.querySelector('[data-net-breakdown]').onclick = () => { dialog.classList.remove('wide-dialog'); breakdown.open(currentRun, row, 'net'); };
  form.onsubmit = async event => {
    event.preventDefault();
    const allowed = new Set(['basic', 'regularOT', 'restDay', 'restOT', 'nsd', 'specialHoliday', 'specialOT', 'regularHoliday', 'regularHolidayOT', 'otherHoliday', 'otherOT', 'additional', 'allowance', 'absence', 'undertime', 'other', 'tax', 'SSS', 'PhilHealth', 'Pag-IBIG', 'sssLoan', 'pagibigLoan', 'salaryDeduction']);
    const reason = '';
    const overrides = [...form.querySelectorAll('input[data-side]')].filter(i => allowed.has(i.name) && !i.readOnly && Math.abs(Number(i.value || 0) - Number(i.dataset.computed)) > 0.004).map(i => ({ component: i.name, amount: Math.round(Number(i.value || 0) * 100) / 100, reason }));
    const base = m || { mode: 'add', daysWorked: 0, absenceDays: 0, lateMinutes: 0, undertimeMinutes: 0, hours: {}, reason: 'Net pay adjustment' };
    // Keep every saved amount this form does not show (e.g. a locked absence); only the boxes shown are replaced.
    const kept = (base.overrides || []).filter(o => !allowed.has(o.component) || !form.elements[o.component] || form.elements[o.component].readOnly);
    const all = [...kept, ...overrides];
    try {
      const plain = !m || (m.mode === 'add' && !Object.values(m.hours || {}).some(Boolean) && ['Net pay adjustment', 'Withholding tax adjustment'].includes(m.reason));
      if (!all.length && plain && m) await api(`/payroll/inputs/${encodeURIComponent(employeeId)}?start=${currentRun.start}&end=${currentRun.end}`, null, 'DELETE');
      else if (all.length || m) await api(`/payroll/inputs/${encodeURIComponent(employeeId)}`, { start: currentRun.start, end: currentRun.end, mode: base.mode, daysWorked: base.daysWorked || 0, absenceDays: base.absenceDays || 0, lateMinutes: base.lateMinutes || 0, undertimeMinutes: base.undertimeMinutes || 0, hours: base.hours || {}, reason: base.reason, overrides: all });
      dialog.close(); dialog.classList.remove('wide-dialog');
      if (await reopenComputation()) savedPopup(overrides.length ? 'Net pay updated. Changes are labelled Manual.' : 'Saved.');
    } catch (error) { toast(error.message); }
  };
}
// Saves the overrides for the components a form shows (others already saved are kept).
async function saveOverrides(row, shown, changed, defaultReason) {
  const m = row.manualEntry, base = m || { mode: 'add', daysWorked: 0, absenceDays: 0, lateMinutes: 0, undertimeMinutes: 0, hours: {}, reason: defaultReason };
  const all = [...(base.overrides || []).filter(o => !shown.includes(o.component)), ...changed];
  const plain = !m || (m.mode === 'add' && !Object.values(m.hours || {}).some(Boolean) && ['Net pay adjustment', 'Withholding tax adjustment', 'Basic pay adjustment'].includes(m.reason));
  if (!all.length && plain) { if (m) await api(`/payroll/inputs/${encodeURIComponent(row.employeeId)}?start=${currentRun.start}&end=${currentRun.end}`, null, 'DELETE'); return; }
  await api(`/payroll/inputs/${encodeURIComponent(row.employeeId)}`, { start: currentRun.start, end: currentRun.end, mode: base.mode, daysWorked: base.daysWorked || 0, absenceDays: base.absenceDays || 0, lateMinutes: base.lateMinutes || 0, undertimeMinutes: base.undertimeMinutes || 0, hours: base.hours || {}, reason: base.reason, overrides: all });
}
// Basic pay: how it was computed (rate, days, absences, late, undertime) with Basic pay, Absence and Undertime editable.
function basicPayDialog(employeeId) {
  const row = currentRun.rows.find(r => r.employeeId === employeeId), editable = canEdit('adjustments') && !currentRun.id;
  computationContext = { employeeId, start: currentRun.start, end: currentRun.end, pay13th: currentRun.pay13th, employeeIds: currentRun.employeeIds };
  const original = key => (row.overrides || []).find(o => o.component === key)?.original;
  const fact = (label, value, note = '') => `<div class="net-box locked"><span>${esc(label)}</span><strong class="fact-value">${value}</strong>${note ? `<small>${note}</small>` : ''}</div>`;
  const input = (side, key, label) => { const value = row[side][key] || 0, computed = original(key); return `<label class="net-box${computed !== undefined ? ' overridden' : ''}${editable ? '' : ' locked'}"><span>${esc(label)}</span><input type="number" step="0.01" min="0" name="${key}" data-side="${side}" data-computed="${computed ?? value}" value="${value}" ${editable ? '' : 'readonly'}>${computed !== undefined ? `<small>Manual · computed ${money(computed)}</small>` : ''}</label>`; };
  const daily = row.payBasis === 'daily', base = daily ? row.dailyRate * row.workingDays : row.monthlySalary * (currentRun.start.endsWith('-01') || currentRun.start.endsWith('-16') ? 0.5 : 1);
  openDialog(`Basic pay · ${row.employeeName}`, `<form id="basic-form"><div class="dialog-body"><p class="sub">${esc(currentRun.start)} — ${esc(currentRun.end)} · ${currentRun.id ? 'Posted (read-only)' : 'Draft (not yet posted)'}</p>
    <fieldset class="net-side"><legend>How basic pay is computed</legend>
      ${fact(daily ? 'Daily rate' : 'Monthly salary', money(daily ? row.dailyRate : row.monthlySalary), daily ? 'Daily-paid' : 'Monthly-paid')}
      ${fact('Daily rate used', money(row.dailyRate))}${fact('Hourly rate used', money(row.hourlyRate))}
      ${fact('Working days (month)', row.monthWorkingDays ?? row.workingDays, `rest days excluded, holidays included · ${row.workingDays} in this payroll period (${currentRun.start} to ${currentRun.end}); daily rate = monthly ÷ ${row.adjustmentDivisor || row.monthWorkingDays} working days in the month`)}${fact('Days present', row.regularDays ?? row.daysPresent, row.regularDays !== undefined ? 'regular workdays attended' : '')}${row.holidays ? fact('Holiday days', row.holidayPay ? row.holidayDays ?? 0 : 0, esc((row.holidays || []).map(h => `${h.date.slice(5)} ${h.name || ''}${h.worked ? ' (worked)' : ''}${h.pay ? ` ₱${h.pay}` : ''}`).join(' · '))) : ''}${fact('Days credited', (Math.round((row.creditedDays ?? row.daysPresent) * 100) / 100).toFixed(2), [row.creditedHours ? `${Math.round(row.creditedHours * 100) / 100} h credited` : '', row.lateDaysLost ? `${row.lateDaysLost} day lost to late` : '', row.undertimeMinutes ? `${row.undertimeMinutes} min undertime (₱${row.undertimeAmount})` : ''].filter(Boolean).join(' · '))}
      ${fact('Leave days', row.leaveDays)}${fact('Late (not offset)', `${row.lateMinutesUnoffset || 0} min`)}${fact('Cutoff salary base', money(base), daily ? 'Daily rate × scheduled days' : 'Half of the monthly salary')}
    </fieldset>
    <fieldset class="net-side"><legend>Amounts</legend>${fact('Absences', money(row.absenceAmount || 0), 'Already taken off the days credited')}${input('earnings', 'basic', 'Basic pay (days credited)')}${input('deductions', 'undertime', 'Undertime')}
      <div class="net-total"><span>Basic pay less undertime</span><strong data-basic-net>${money((row.earnings.basic || 0) - (row.deductions.undertime || 0))}</strong></div></fieldset>
</div>
    <div class="dialog-foot pay-foot"><button type="button" data-basic-full>Full pay computation</button><button type="button" data-close>Close</button>${editable ? '<button class="primary">Save and recalculate</button>' : ''}</div></form>`);
  dialog.classList.add('wide-dialog');
  const form = dialog.querySelector('#basic-form'), shown = ['basic', 'undertime'];
  form.addEventListener('input', () => {
    const v = k => Number(form.elements[k].value || 0);
    form.querySelector('[data-basic-net]').textContent = money(v('basic') - v('undertime'));
    form.querySelectorAll('input[data-side]').forEach(i => i.closest('.net-box').classList.toggle('changed', Math.abs(Number(i.value || 0) - Number(i.dataset.computed)) > 0.004));
  });
  form.querySelector('[data-basic-full]').onclick = () => { dialog.classList.remove('wide-dialog'); netPayDialog(employeeId, 'net'); };
  form.onsubmit = async event => {
    event.preventDefault();
    const reason = '';
    const changed = shown.filter(k => Math.abs(Number(form.elements[k].value || 0) - Number(form.elements[k].dataset.computed)) > 0.004).map(k => ({ component: k, amount: Math.round(Number(form.elements[k].value || 0) * 100) / 100, reason }));
    try { await saveOverrides(row, shown, changed, 'Basic pay adjustment'); dialog.close(); dialog.classList.remove('wide-dialog'); if (await reopenComputation()) savedPopup(changed.length ? 'Basic pay updated. Changes are labelled Manual.' : 'Saved.'); } catch (error) { toast(error.message); }
  };
}
// Withholding tax typed by Payroll/HR for one employee and cutoff (a manual override; the computed tax is kept).
function taxDialog(row) {
  const m = row.manualEntry, current = (m?.overrides || []).find(o => o.component === 'tax');
  const computed = (row.overrides || []).find(o => o.component === 'tax')?.original ?? row.deductions.tax;
  openDialog(`Adjust withholding tax · ${row.employeeName}`, `<form id="tax-form"><div class="dialog-body"><p class="sub">Cutoff ${currentRun.start} — ${currentRun.end}</p>
    <div class="cards">${card('Computed from the tax table', money(computed), 'System-generated')}${card('Tax used in this payroll', money(row.deductions.tax), current ? 'Manual override' : 'Computed')}</div>
    <div class="form-grid"><label class="field">Withholding tax for this cutoff (PHP)<input type="number" name="amount" min="0" step="0.01" required value="${current ? current.amount : computed}"></label></div>
    <p class="legend">The payslip shows this amount. The computed figure and your reason stay in the computation history.</p></div>
    <div class="dialog-foot">${current ? '<button type="button" data-tax-reset>Reset to computed</button>' : ''}<button type="button" data-close>Cancel</button><button class="primary">Save and recalculate</button></div></form>`);
  const save = async overrides => {
    const base = m || { mode: 'add', daysWorked: 0, absenceDays: 0, lateMinutes: 0, undertimeMinutes: 0, hours: {}, reason: 'Withholding tax adjustment' };
    const others = (base.overrides || []).filter(o => o.component !== 'tax'), all = [...others, ...overrides];
    const empty = !m || (m.mode === 'add' && !Object.values(m.hours || {}).some(Boolean) && !others.length && m.reason === 'Withholding tax adjustment');
    if (!all.length && empty) await api(`/payroll/inputs/${encodeURIComponent(row.employeeId)}?start=${currentRun.start}&end=${currentRun.end}`, null, 'DELETE');
    else await api(`/payroll/inputs/${encodeURIComponent(row.employeeId)}`, { start: currentRun.start, end: currentRun.end, mode: base.mode, daysWorked: base.daysWorked || 0, absenceDays: base.absenceDays || 0, lateMinutes: base.lateMinutes || 0, undertimeMinutes: base.undertimeMinutes || 0, hours: base.hours || {}, reason: base.reason, overrides: all });
  };
  const form = dialog.querySelector('#tax-form');
  form.onsubmit = async event => {
    event.preventDefault();
    try { await save([{ component: 'tax', amount: Number(form.elements.amount.value), reason: '' }]); dialog.close(); if (await reopenComputation()) savedPopup('Withholding tax adjusted. Payroll recalculated.'); } catch (error) { toast(error.message); }
  };
  form.querySelector('[data-tax-reset]')?.addEventListener('click', async () => {
    try { await save([]); dialog.close(); if (await reopenComputation()) savedPopup('Withholding tax reset to the computed amount.'); } catch (error) { toast(error.message); }
  });
}
function manualEntryDialog(employeeId) {
  const row = currentRun.rows.find(x => x.employeeId === employeeId), m = row.manualEntry || { mode: 'add', daysWorked: row.workingDays, absenceDays: 0, lateMinutes: 0, undertimeMinutes: 0, hours: {}, reason: '' };
  const daily = row.payBasis === 'daily';
  const num = (name, label, value, step = '0.25', hint = '') => `<label class="field">${label}<input type="number" name="${name}" min="0" step="${step}" value="${value ?? 0}">${hint ? `<small>${hint}</small>` : ''}</label>`;
  openDialog(`Manual entry · ${row.employeeName}`, `<form id="manual-form"><div class="dialog-body">
    <p class="sub">Cutoff ${currentRun.start} — ${currentRun.end} · ${daily ? 'daily-paid' : 'monthly-paid'} · hourly rate ${money(row.hourlyRate)}</p>
    <fieldset class="form-section-box"><legend>How to use these figures</legend>
      <label class="inline-check"><input type="radio" name="mode" value="add" ${m.mode === 'add' ? 'checked' : ''}> Add these hours on top of attendance records</label>
      <label class="inline-check"><input type="radio" name="mode" value="replace" ${m.mode === 'replace' ? 'checked' : ''}> Use these figures instead of attendance for this cutoff (no attendance needed)</label></fieldset>
    <fieldset class="form-section-box" data-replace-only><legend>Days and time (replaces attendance)</legend><div class="form-grid">
      ${daily ? num('daysWorked', 'Days worked (include paid holidays)', m.daysWorked, '0.5', `${row.workingDays} scheduled days this cutoff`) : num('absenceDays', 'Absent days (unpaid)', m.absenceDays, '0.5', `${row.workingDays} scheduled days this cutoff`)}
      ${num('lateMinutes', 'Late minutes (not offset)', m.lateMinutes, '1')}${num('undertimeMinutes', 'Undertime minutes', m.undertimeMinutes, '1')}</div></fieldset>
    <fieldset class="form-section-box"><legend>Hours worked</legend><div class="form-grid">${MANUAL_HOURS.map(([k, label]) => num(`h.${k}`, label, m.hours?.[k])).join('')}</div>
      <p class="legend">Pay is calculated with the approved Rules &amp; rates: overtime ×1.25, rest day ×1.3, holiday premiums and 10% night differential. Holiday hours are for holidays falling on a scheduled workday.</p></fieldset>
    <details class="form-section-box"${(m.overrides || []).length ? ' open' : ''}><summary>Manual overrides of calculated amounts</summary>
      <p class="legend">Replace a calculated amount for this cutoff. Leave blank to keep the system amount. Each override needs a reason; the original and revised values are kept in the audit trail.</p>
      ${table(['Item', 'Calculated', 'Override amount', 'Reason'], OVERRIDABLE.map(([k, label, side]) => { const o = (m.overrides || []).find(x => x.component === k), calc = (row.overrides || []).find(x => x.component === k)?.original ?? row[side][k] ?? 0; return [esc(label), money(calc), `<input type="number" min="0" step="0.01" name="ov.${k}" value="${o ? o.amount : ''}" aria-label="Override ${esc(label)}">`, `<input name="ovr.${k}" maxlength="500" value="${esc(o?.reason || '')}" aria-label="Reason for ${esc(label)} override">`]; }))}</details>
    <label class="check-row"><input type="checkbox" name="waiveLate" ${m.waiveLate ? 'checked' : ''}> No late deductions this cutoff</label><label class="check-row"><input type="checkbox" name="waiveUndertime" ${m.waiveUndertime ? 'checked' : ''}> No undertime deductions this cutoff</label><label class="check-row"><input type="checkbox" name="waiveOpenTimeIn" ${m.waiveOpenTimeIn ? 'checked' : ''}> Waive: time in without time out (counted as a scheduled day)</label><label class="check-row"><input type="checkbox" name="waiveOvertimeCheck" ${m.waiveOvertimeCheck ? 'checked' : ''}> Waive: approved overtime not supported by attendance (only supported hours are paid)</label>
    <label class="field full">Note (optional)<input name="reason" maxlength="500" value="${esc(m.reason)}" placeholder="e.g. Manual DTR signed by supervisor; biometric was offline"></label>
  </div><div class="dialog-foot">${row.manualEntry ? '<button type="button" class="danger" data-manual-remove>Remove manual entry</button>' : ''}<button type="button" data-close>Cancel</button><button class="primary">Save and recalculate</button></div></form>`);
  const form = dialog.querySelector('#manual-form');
  const toggle = () => form.querySelector('[data-replace-only]').classList.toggle('hidden', form.elements.mode.value !== 'replace');
  form.addEventListener('change', toggle); toggle();
  form.onsubmit = async event => {
    event.preventDefault();
    const v = n => Number(form.elements[n]?.value || 0);
    const body = { start: currentRun.start, end: currentRun.end, mode: form.elements.mode.value, waiveLate: form.elements.waiveLate.checked, waiveUndertime: form.elements.waiveUndertime.checked, waiveOpenTimeIn: form.elements.waiveOpenTimeIn.checked, waiveOvertimeCheck: form.elements.waiveOvertimeCheck.checked, daysWorked: v('daysWorked'), absenceDays: v('absenceDays'), lateMinutes: Math.round(v('lateMinutes')), undertimeMinutes: Math.round(v('undertimeMinutes')), hours: Object.fromEntries(MANUAL_HOURS.map(([k]) => [k, v(`h.${k}`)])), reason: form.elements.reason.value, overrides: OVERRIDABLE.filter(([k]) => form.elements[`ov.${k}`].value !== '').map(([k]) => ({ component: k, amount: Number(form.elements[`ov.${k}`].value), reason: form.elements[`ovr.${k}`].value })) };
    try { await api(`/payroll/inputs/${encodeURIComponent(employeeId)}`, body); dialog.close(); if (await reopenComputation()) savedPopup('Manual entry saved. Payroll recalculated.'); } catch (error) { toast(error.message); }
  };
  form.querySelector('[data-manual-remove]')?.addEventListener('click', async () => {
    if (!window.confirm('Remove the manual entry? Pay will come from attendance again.')) return;
    try { await api(`/payroll/inputs/${encodeURIComponent(employeeId)}?start=${currentRun.start}&end=${currentRun.end}`, null, 'DELETE'); dialog.close(); if (await reopenComputation()) savedPopup('Manual entry removed. Payroll recalculated.'); } catch (error) { toast(error.message); }
  });
}
// Recompute the reviewed employee's payroll after an adjustment changes, then reopen their computation.
// Pop-up after a payroll save: the message and the employee's recalculated gross, deductions and net pay.
function savedPopup(message) {
  const id = computationContext?.employeeId, row = currentRun?.rows.find(r => r.employeeId === id);
  openDialog('Saved and recalculated', `<div class="dialog-body confirm-box"><p class="confirm-icon" aria-hidden="true">✅</p><p>${esc(message)}</p>${row ? `<div class="cards">${card('Gross pay', money(row.gross), esc(row.employeeName))}${card('Total deductions', money(row.totalDeductions), 'This cutoff')}${card('Net pay', money(row.net), 'Recalculated', true)}</div>` : ''}</div>`, '<div class="dialog-foot"><button class="primary" data-close>OK</button></div>');
}
async function reopenComputation() {
  const c = computationContext; if (!c) return false;
  currentRun = await api('/payroll/preview', { start: c.start, end: c.end, pay13th: c.pay13th, ...(c.employeeIds ? { employeeIds: c.employeeIds } : {}) });
  // After saving, return to the payroll table (recalculated) instead of reopening the computation window.
  if (dialog.open) dialog.close();
  page = 'payroll'; render(); return true;
}
async function previewPayslip(employeeId) {
  const c = computationContext, tab = window.open('', '_blank');
  try {
    const response = await fetch('/api/payroll/payslip-preview', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': auth.csrf }, body: JSON.stringify({ start: c.start, end: c.end, pay13th: c.pay13th, employeeIds: [employeeId] }) });
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || 'Payslip preview failed.');
    const url = URL.createObjectURL(await response.blob());
    if (tab) tab.location = url; else window.location.assign(url);
  } catch (error) { tab?.close(); toast(error.message); }
}
// e.g. " · ₱200.00 monthly, full amount this cutoff" so cutoff figures are never mistaken for the monthly rate.
function contributionNote(key, value, r) {
  if (!['SSS', 'SSS EC', 'PhilHealth', 'Pag-IBIG'].includes(key) || r.contributionFactor === undefined) return '';
  if (r.contributionFactor === 0) return ' · deducted on the other cutoff';
  if (r.contributionFactor === 1) return ' · full monthly amount';
  return ` · ${money(value / r.contributionFactor)} monthly × ${r.contributionFactor}`;
}
// Source Calculations, simplified (Dec 3, 2026, HR): one line per pay item with how it was computed; every engine step
// stays available under "Show every step". Holiday pay = holiday days taken out of basic + holiday-work premiums.
function sourceSummary(r) {
  const n2 = v => Number(v || 0).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const hrs = v => `${Math.round((v || 0) * 100) / 100} h`;
  const e = r.earnings || {}, d = r.deductions || {}, q = r.quantities || {}, sumOf = (o, keys) => keys.reduce((t, k) => t + (o[k] || 0), 0);
  const rate = r.adjustmentRate || r.dailyRate || 0, holidayDays = Math.max(0, Math.min(r.holidayPay || 0, e.basic || 0));
  const basic = Math.round(((e.basic || 0) - holidayDays) * 100) / 100;
  const OT = [['regularOT', 'regular'], ['restDay', 'rest day'], ['restOT', 'rest day OT'], ['specialOT', 'special holiday OT'], ['regularHolidayOT', 'regular holiday OT'], ['otherOT', 'other holiday OT']];
  const HOL = ['specialHoliday', 'regularHoliday', 'otherHoliday'], premium = sumOf(e, HOL);
  const otText = OT.filter(([k]) => e[k]).map(([k, l]) => `${hrs(q[k])} ${l}`).join(' · ');
  const earn = [
    ['Basic', rate ? `${n2(basic / rate)} days × ₱${n2(rate)} daily rate` : 'Days credited this cutoff', basic],
    ['Overtime hours', otText || 'No approved overtime', sumOf(e, OT.map(([k]) => k))],
    ['Night differential', e.nsd ? `${hrs(q.nsd)} at night (10 PM – 6 AM)` : 'No night hours', e.nsd || 0],
    ['Leave pay', e.leavePay ? `${n2(r.paidLeaveDays ?? (rate ? e.leavePay / rate : 0))} paid leave days` : 'No paid leave', e.leavePay || 0],
    ['Holiday pay', holidayDays || premium ? [holidayDays ? `${r.holidayDays ?? 0} holiday day(s) ₱${n2(holidayDays)}` : '', premium ? `holiday-work premium ₱${n2(premium)}` : ''].filter(Boolean).join(' + ') : 'No holidays', holidayDays + premium]
  ];
  const otherAdd = sumOf(e, ['allowance', 'additional', 'thirteenth']);
  if (otherAdd) earn.push(['Other additions', ['allowance', 'additional', 'thirteenth'].filter(k => e[k]).map(k => `${names[k] || label(k)} ₱${n2(e[k])}`).join(' · '), otherAdd]);
  const contrib = k => { const f = r.contributionFactor; return !d[k] ? (f === 0 ? 'Deducted on the other cutoff' : 'None this cutoff') : f === undefined || f === 1 ? 'Employee share, full monthly amount' : `Employee share ₱${n2(d[k] / f)} monthly × ${f}`; };
  const loanKeys = ['loans', 'salaryDeduction'], main = new Set(['SSS', 'PhilHealth', 'Pag-IBIG', ...loanKeys]);
  const others = Object.keys(d).filter(k => !main.has(k) && d[k]);
  const ded = [
    ['SSS', contrib('SSS'), d.SSS || 0], ['PhilHealth', contrib('PhilHealth'), d.PhilHealth || 0], ['Pag-IBIG', contrib('Pag-IBIG'), d['Pag-IBIG'] || 0],
    ['Salary loan', sumOf(d, loanKeys) ? [...(r.loanDeductions || []).map(l => `${l.type || l.reference || 'Loan'} ₱${n2(l.amount)}`), d.salaryDeduction ? `salary deduction ₱${n2(d.salaryDeduction)}` : ''].filter(Boolean).join(' · ') || 'Loan amortization' : 'No loan this cutoff', sumOf(d, loanKeys)],
    ['Others', others.length ? others.map(k => `${names[k] || label(k)} ₱${n2(d[k])}`).join(' · ') : 'None', sumOf(d, others)]
  ];
  const line = ([item, how, amount]) => `<tr><td class="pcs-item">${esc(item)}</td><td>${esc(how)}</td><td class="num">${money(amount)}</td></tr>`;
  const total = (t, v) => `<tr class="pcs-total"><td colspan="2">${t}</td><td class="num">${money(v)}</td></tr>`;
  return `<div class="table-wrap pcs"><table><thead><tr><th>Item</th><th>How it was computed</th><th class="num">Amount</th></tr></thead><tbody><tr class="pcs-band"><td colspan="3">Earnings</td></tr>${earn.map(line).join('')}${total('Gross pay', r.gross)}<tr class="pcs-band"><td colspan="3">Deductions</td></tr>${ded.map(line).join('')}${total('Total deductions', r.totalDeductions)}${total('Net pay', r.net)}</tbody></table></div>`;
}
async function showSalary(id, component = '') {
  if (!currentRun) return;
  if (!currentRun.id) computationContext = { employeeId: id, start: currentRun.start, end: currentRun.end, pay13th: currentRun.pay13th, employeeIds: currentRun.employeeIds };
  const r = currentRun.rows.find(r => r.employeeId === id);
  const parts = Object.entries(r.earnings).map(([key, value]) => [names[key] || label(key), value, 'earnings']).concat(Object.entries(r.deductions).map(([key, value]) => [(names[key] || label(key)) + contributionNote(key, value, r), value, 'deductions'])).concat(Object.entries(r.employer || {}).map(([key, value]) => [key + contributionNote(key, value, r), value, 'employer · not deducted']));
  const traces = component ? r.trace.filter(t => t.component === component) : r.trace;
  const auditRows = table(['Date', 'Work classification', 'Hours', 'Day × OT × night', 'Combined rate'], (r.workBreakdown || []).map(w => [w.date, `${esc(w.classification)}${w.overtime ? ' · OT' : ''}${w.night ? ' · NSD' : ''}`, w.hours, `${w.dayMultiplier} × ${w.otMultiplier} × ${w.nightMultiplier}`, `${Math.round(w.combinedMultiplier * 10000) / 100}%`])) + '<p class="legend pcd-note">Combined rates describe total applicable hourly pay. Earnings add only amounts beyond the salary already credited, plus the night differential.</p>';
  const sourceRows = table(['Date', 'Component', 'Calculation', 'Amount', 'Source'], traces.map((t, i) => [t.date, esc(names[t.component] || label(t.component)) + (t.side === 'employer' ? ' <small>employer · not deducted</small>' : ''), `<span class="formula">${esc(t.formula)}</span>`, money(t.amount), `<button class="small" data-source-index="${i}">View record</button>`]));
  // Computation window (Nov 26, 2026 design): navy-headed cards: details (employee, period, status, tools), earnings and
  // deductions (KPI tiles + breakdown), calculation audit, source calculations, lateness and offsets.
  const pg = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const PI = { calc: pg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h.01M12 11h.01M16 11h.01M8 15h.01M12 15h.01M16 15h.01M8 18h.01M12 18h.01M16 18h.01"/>'), bars: pg('<path d="M5 20V10M10 20V5M15 20v-8M20 20V8"/>'), audit: pg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/><path d="M14 3v5h5v3M8 9h3M8 13h5"/><circle cx="17" cy="17" r="4"/><path d="m15.5 17 1 1 2-2"/>'), gear: pg('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>'), clock: pg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), cal: pg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01"/>'), coins: pg('<ellipse cx="12" cy="6.5" rx="7" ry="3"/><path d="M5 6.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5M5 11.5v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>'), minus: pg('<circle cx="12" cy="12" r="9"/><path d="M8 12h8"/>'), wallet: pg('<path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2Z"/><path d="M4 7l11-3v3M16 13h.01"/>'), bank: pg('<path d="M3 10h18L12 4ZM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>') };
  const box = (cls, icon, title, sub, body, tools = '') => `<section class="pcd-card ${cls}"><header class="pcd-head"><span class="pcd-head-ico">${icon}</span><div><h3>${title}</h3><p>${sub}</p></div>${tools}</header><div class="pcd-body">${body}</div></section>`;
  const kpi = (cls, icon, title, value, foot) => `<div class="pcd-kpi ${cls}"><i>${icon}</i><span>${title}</span><strong>${value}</strong><small>${foot}</small></div>`;
  const ini = String(r.employeeName).split(',').map(x => x.trim()).reverse().map(x => x[0] || '').join('').slice(0, 2).toUpperCase();
  const period = new Date(`${currentRun.start}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const details = box('pcd-details', PI.calc, 'Payroll Computation Details', `Preview and review payroll computation for this period · Rules version ${esc(currentRun.ruleId)}`, `<div class="pcd-who"><span class="pcd-av">${esc(ini)}</span><div><strong>${esc(r.employeeName)}</strong><small>${esc(r.employeeId)}</small></div><div class="pcd-meta"><small>Payroll Period</small><span>${PI.cal}${esc(period)}</span><em>${currentRun.start} — ${currentRun.end}</em></div><div class="pcd-meta"><small>Status</small><b class="pcd-status ${currentRun.id ? 'posted' : ''}">${currentRun.id ? 'Posted' : 'Draft'}</b></div></div><div class="pcd-tools">${computationTools(r)}</div>`);
  const kpis = `<div class="pcd-kpis">${kpi('blue', PI.coins, 'Gross Earnings', money(r.gross), `${r.daysPresent} days present`)}${kpi('red', PI.minus, 'Deductions', money(r.totalDeductions), `${r.leaveDays} leave days`)}${kpi('net', PI.wallet, 'Net Salary', money(r.net), 'Earnings less deductions')}${kpi('navy', PI.cal, '13th Month Accrued', money(r.thirteenthAccrued), 'Running entitlement')}${kpi('navy', PI.bank, 'Employer Contributions', money(r.employerTotal ?? 0), 'Paid by GDS · not deducted')}</div>`;
  const breakdown = `<h4 class="pcd-sub">Earnings &amp; Deductions Breakdown</h4>${table(['Component', 'Amount', 'Type'], parts.filter(([, amount]) => amount !== 0).map(([name, amount, side]) => [esc(name), money(amount), `<span class="pcd-type pcd-t-${side.startsWith('earn') ? 'earn' : side.startsWith('ded') ? 'ded' : 'emp'}">${esc(side.replace(/^./, c => c.toUpperCase()))}</span>`]))}`;
  const earn = box('pcd-earn', PI.bars, 'Earnings &amp; Deductions', 'Summary of this payroll period.', kpis + breakdown);
  const audit = box('pcd-audit', PI.audit, `${component ? esc(names[component] || label(component)) : 'Calculation'} Audit`, 'Detailed breakdown of payroll computation.', auditRows);
  const source = box('pcd-source', PI.gear, 'Source Calculations', 'How each amount was computed.', component ? sourceRows : `${sourceSummary(r)}<details class="pcs-steps"><summary>Show every step (${traces.length})</summary>${sourceRows}</details>`);
  const lateRows = r.late.filter(l => l.lateMinutes > 0);
  const lateness = box('pcd-late', PI.clock, 'Lateness and Offsets', 'Attendance exceptions and time offsets for this period.', `<p class="legend pcd-note">Late time covered by an approved offset or exception does not reduce pay. The rest lowers the days credited (${r.creditedDays ?? r.daysPresent} of ${r.daysPresent} days present); it is not a separate deduction.</p>${table(['Date', 'Scheduled', 'Actual', 'Late', 'Approved offset', 'Exception', 'Not offset', 'Days lost', 'Basic reduced by'], lateRows.map(l => [l.date, l.scheduledTime, l.actualTime, `${l.lateMinutes} min`, `${l.approvedOffset} min`, l.validExplanation ? `<span class="pcd-ex ok">${esc(l.explanation)}</span>` : '<span class="pcd-ex">No</span>', `${l.deductibleMinutes} min`, l.dayFraction ?? '—', money(l.deduction)]), 'No late occurrences in this cutoff.')}${lateRows.length ? `<p class="pcd-total">${PI.clock}<span>Total late: <b>${lateRows.reduce((n, l) => n + l.lateMinutes, 0)} min</b></span><span>Not offset: <b>${lateRows.reduce((n, l) => n + l.deductibleMinutes, 0)} min</b></span><span>Basic reduced by: <b>${money(lateRows.reduce((n, l) => n + (l.deduction || 0), 0))}</b></span></p>` : ''}`);
  openDialog(`${r.employeeId} · ${r.employeeName}`, `<div class="dialog-body pcd"><div class="pcd-grid">${details}${earn}${audit}${source}</div>${lateness}</div>`);
  dialog.classList.add('pcd-dialog');
  dialog.querySelectorAll('[data-source-index]').forEach(b => b.onclick = async () => {
    const t = traces[Number(b.dataset.sourceIndex)];
    let sources = state;
    if (currentRun.id) sources = (await api(`/runs/${currentRun.id}`)).sources;
    const source = sources[t.sourceKind]?.find(x => x.id === t.sourceId);
    showObject('Underlying record', source || t);
  });
}

const field = (key, title, type = 'text', options = null, hint = '') => ({ key, title, type, options, hint });
const section = title => ({ section: title });
function definitions(kind) {
  const employeeOptions = state.employees.filter(e => !e.draft).sort((a, b) => a.name.localeCompare(b.name)).map(e => [e.id, e.name]);
  const leaveOptions = state.leaveTypes.map(t => [t.id, t.name]);
  const commonEmployee = field('employeeId', 'Employee', 'select', employeeOptions);
  const approved = field('approved', 'Approved', 'checkbox');
  const fields = {
    employees: [field('id', 'Employee ID', 'text', null, 'A unique, permanent identifier included in payroll and exports.'), field('name', 'Employee name'), field('department', 'Department'), field('monthlySalary', 'Monthly salary (PHP)', 'number'), field('startDate', 'Employment start', 'date'), field('endDate', 'Employment end (optional)', 'optional-date'), field('scheduleStart', 'Normal scheduled start', 'time'), field('restDays', 'Rest days', 'numbers', [[0, 'Sunday'], [1, 'Monday'], [2, 'Tuesday'], [3, 'Wednesday'], [4, 'Thursday'], [5, 'Friday'], [6, 'Saturday']]), field('active', 'Active employee profile', 'checkbox', null, 'Use an employment end date to stop payroll after separation.'), section('Coverage & leave eligibility'), field('coveredOT', 'Covered by overtime policy', 'checkbox'), field('coveredNSD', 'Covered by night differential', 'checkbox'), field('coveredHoliday', 'Covered by regular holiday pay', 'checkbox'), field('covered13th', 'Covered by 13th month pay', 'checkbox'), field('leaveEligibility', 'Eligible leave types (HR verified)', 'multi', leaveOptions, 'Select only entitlements whose eligibility requirements have been verified. Hold Ctrl / Command to select multiple.')],
    attendance: [commonEmployee, field('date', 'Attendance date', 'date'), field('status', 'Day status', 'select', ['present', 'absent', 'off', 'official-business', 'rest-day-swap', 'offset']), field('scheduledIn', 'Approved scheduled start', 'time'), field('timeIn', 'Actual time in (for present)', 'optional-time'), field('timeOut', 'Actual time out (for present)', 'optional-time'), field('endNextDay', 'Time out is on the following day', 'checkbox'), field('location', 'Work location (optional)', 'optional-text', null, 'Where the day was worked when there is no GPS time in, e.g. from a biometric import.'), field('breaks', 'Unpaid breaks', 'breaks', null, 'Enter each break with its full local date and time. Breaks are excluded from work and night hours.'), section('Exceptions & approval'), field('offsetMinutes', 'Approved offset minutes', 'number'), field('exception', 'Approved explanation / attendance exception', 'checkbox', null, 'Exempts lateness and undertime deductions, such as authorized official business.'), field('explanation', 'Explanation / approval basis', 'optional-textarea'), field('holidayEligible', 'Regular holiday pay eligibility verified', 'checkbox'), approved],
    leaves: [commonEmployee, field('typeId', 'Leave type', 'select', leaveOptions), field('startDate', 'First day', 'date'), field('startTime', 'Start time (first day)', 'optional-time', null, 'Blank = start of the work schedule. A leave covering about half the day (e.g. 14:00–18:00) counts as a half day.'), field('endDate', 'Last day', 'date'), field('endTime', 'End time (last day)', 'optional-time', null, 'Blank = end of the work schedule.'), field('days', 'Leave days (computed)', 'number', null, 'Worked out from the dates and times when saved: whole days count 1, half days 0.5. Rest days do not consume leave.'), field('status', 'Request status', 'select', ['pending', 'approved', 'rejected']), field('reason', 'Reason / notes', 'textarea'), field('documentReference', 'Supporting document reference', 'optional-textarea', null, 'Reference a document in your controlled HR document store. Do not paste public document links.'), field('eligibilityVerified', 'Eligibility verified by HR', 'checkbox')],
    leaveTypes: [field('name', 'Leave type name'), field('category', 'Benefit classification', 'select', ['statutory', 'company']), field('paid', 'Paid leave', 'checkbox'), field('entitledDays', 'Days entitled per year', 'number'), field('minServiceMonths', 'Minimum service (months)', 'number'), field('eligibility', 'Eligibility requirements', 'textarea'), field('accrual', 'Accrual method', 'select', ['annual', 'monthly', 'none']), field('carryOverDays', 'Maximum carry-over days', 'number'), field('expirationMonths', 'Carry-over expires after month', 'number', null, '1 = January, 12 = December. Current-year entitlement expires at year end.'), field('balanceRequired', 'Require sufficient accrued balance', 'checkbox'), field('documentsRequired', 'Supporting document usually expected', 'checkbox', null, 'For reference only. Employees may apply without an attachment; use Ask for proof on a request when a document is needed.'), field('approvalRequired', 'Approval required', 'checkbox'), field('affectsPayroll', 'Affects payroll', 'checkbox'), field('includedIn13th', 'Paid leave included in 13th-month basic', 'checkbox')],
    holidays: [field('date', 'Holiday date', 'date'), field('name', 'Holiday name'), field('kind', 'Classification', 'select', [['ordinary', 'Ordinary / special working day'], ['special', 'Special non-working holiday'], ['regular', 'Regular holiday'], ['double', 'Double regular holiday'], ['other', 'Other configured holiday']]), field('basis', 'Proclamation / legal or policy basis', 'textarea')],
    loans: [commonEmployee, field('type', 'Loan type', 'select', ['Salary Loan', 'Emergency Loan', 'Medical Loan', 'Educational Loan', 'Housing Loan', 'Vehicle Loan', 'Calamity Loan', 'SSS Loan', 'Pag-IBIG Loan', 'Other Company Loan']), field('reference', 'Loan reference'), field('loanDate', 'Loan date', 'date'), field('original', 'Original amount (PHP)', 'number'), field('balance', 'Opening outstanding balance (PHP)', 'number'), field('perPayroll', 'Deduction per payroll (PHP)', 'number'), field('deductOn', 'Deduct on', 'select', [['every', 'Every cutoff'], ['first', '1st-15th cutoff only (paid on the 22nd)'], ['second', '16th-end cutoff only (paid on the 8th)']]), field('startDate', 'First deduction date', 'date'), field('endDate', 'Last deduction date', 'date'), field('terms', 'Total payroll deduction terms', 'number'), field('remainingTerms', 'Remaining payroll deduction terms', 'number'), field('authorized', 'Employee deduction authorization verified', 'checkbox')],
    adjustments: [commonEmployee, field('date', 'Effective date', 'date'), field('kind', 'Component', 'select', [['additional', 'Other additional pay'], ['allowance', 'Allowance'], ['otherDeduction', 'Other authorized deduction']]), field('amount', 'Amount (PHP)', 'number'), field('reason', 'Reason / authorization basis', 'textarea'), approved, field('includedIn13th', 'Earnings form part of applicable basic salary', 'checkbox', null, 'Use only if this payment is integrated into basic salary under approved policy.')],
    deductions: [commonEmployee, field('name', 'Deduction name', 'text', null, 'Any name the company uses, e.g. Cash advance, Uniform, Company loan, Damages, Canteen. It prints on the payslip as written.'), field('amount', 'Amount per deduction (PHP)', 'number'), field('schedule', 'When to deduct', 'select', [['every-cutoff', 'Every payroll cutoff'], ['second-cutoff', 'Once a month, 2nd cutoff (16th-end)'], ['first-cutoff', 'Once a month, 1st cutoff (1st-15th)'], ['once', 'One time only, in the cutoff of the start date']]), field('startDate', 'Start date', 'date'), field('endDate', 'Stop after (optional)', 'optional-date', null, 'Leave blank to keep deducting until you switch it off or remove it.'), field('active', 'Active', 'checkbox', null, 'Untick to pause without deleting.'), field('notes', 'Notes (optional)', 'optional-textarea')],
    rules: [field('effectiveDate', 'Effective date', 'date'), field('approvedBy', 'Approval', 'select', [['', 'Save as draft'], ['approve', 'Approve as current administrator']]), field('basis', 'Legal / policy basis', 'textarea'), section('Wage multipliers'), ...[['ordinaryOT', 'Ordinary overtime'], ['rest', 'Rest day'], ['premiumOT', 'Rest / holiday overtime factor'], ['special', 'Special non-working holiday'], ['specialRest', 'Special holiday + rest day'], ['regular', 'Regular holiday'], ['double', 'Double holiday'], ['other', 'Other holiday'], ['nsd', 'Night differential (0.10 = 10%)']].map(([k, n]) => field(k, n, 'number')), section('Unworked holiday pay'), ...[['specialUnworked', 'Special holiday (0 = no pay, 1 = full day)'], ['regularUnworked', 'Eligible regular holiday'], ['doubleUnworked', 'Eligible double holiday'], ['otherUnworked', 'Other holiday']].map(([k, n]) => field(k, n, 'number')), section('Working time & payroll cutoff'), ...[['normalHours', 'Normal work hours per shift'], ['dailyDivisor', 'Daily-paid: monthly equivalent divisor (monthly-paid staff use each month’s working days)'], ['hourlyDivisor', 'Daily rate → hourly divisor'], ['workdaysPerMonth', 'Reference workdays per month'], ['graceMinutes', 'Late grace period (minutes)'], ['lateThresholdMinutes', 'Late is deductible from (minutes late)']].map(([k, n]) => field(k, n, 'number')), field('cutoff', 'Payroll cutoff', 'select', [['semi-monthly', 'Semi-monthly: 1–15 / 16–last day'], ['monthly', 'Monthly: 1–last day']]), field('contributionTiming', 'Government contribution deduction timing', 'select', [['split', 'Split across both cutoffs (half each)'], ['second', 'Full monthly amount on the 16th to end-of-month cutoff'], ['first', 'Full monthly amount on the 1st to 15th cutoff']]), field('deductLate', 'Deduct uncovered late time', 'checkbox'), field('deductUndertime', 'Deduct uncovered undertime', 'checkbox'), field('includeHolidayBaseIn13th', 'Include holiday salary credit in 13th-month basic', 'checkbox'), section('Contribution & withholding tables'), field('contributions.SSS', 'SSS monthly contribution brackets: employee and employer shares (employer share and EC are not deducted from pay)', 'brackets'), field('contributions.PhilHealth', 'PhilHealth monthly contribution brackets: employee and employer shares', 'brackets'), field('contributions.Pag-IBIG', 'Pag-IBIG monthly contribution brackets: employee and employer shares', 'brackets'), field('taxBrackets', 'Withholding brackets for this payroll cutoff', 'brackets', null, 'Tax basis: gross minus attendance deductions, employee contributions, and 13th-month payout. Review any taxable benefit excess as an authorized deduction.'), field('contributionsReviewed', 'Contribution and tax tables reviewed for this effective date', 'checkbox')],
  };
  fields.employees.unshift(field('draft', 'Draft profile — exclude from payroll', 'checkbox', null, 'Keep checked until employment and payroll details are verified.'));
  fields.leaveTypes.push(field('dayBasis', 'Leave entitlement day basis', 'select', [['working', 'Scheduled working days'], ['calendar', 'All calendar days']]));
  const leaveDaysField = fields.leaves.find(f => f.key === 'days');
  leaveDaysField.title = 'Leave days (policy basis)';
  leaveDaysField.hint = 'Count full working or calendar days according to the selected leave policy. Cross-year requests allocate days to each annual balance.';
  fields.rules.push(section('Overtime approval'), field('overtimeApproval', 'Overtime is paid when', 'select', [['separate', 'the employee files it and HR approves it (late clock-out alone is not overtime)'], ['attendance', 'any approved attendance beyond the schedule']]), section('Rounding'), field('creditRounding', 'Monthly-paid days credited', 'select', [['days', 'rounded to 2 decimals, then × daily rate (12.94 days × 1,000 = 12,940.00)'], ['exact', 'kept exact; only the peso amount is rounded (12.9375 days × 1,000 = 12,937.50)']]), section('Calendar review & benefit taxation'), field('calendarReviewedYears', 'Holiday calendar years reviewed', 'yearlist', null, 'Comma-separated years, for example 2026, 2027. Add the applicable proclamations in the holiday calendar before confirming a year.'), field('thirteenthTaxExemption', 'Annual tax exemption allocated to 13th-month pay (PHP)', 'number', null, 'Configure the approved exemption after accounting for other benefits using the same exemption. Taxable excess is included automatically.'));
  return fields[kind];
}
// HR/Admin approve an offset for late time: covered minutes no longer reduce credited days or pay.
async function applyLateOffset(recordId, unoffsetMinutes) {
  const record = state.attendance.find(a => a.id === recordId); if (!record) return;
  const minutes = window.prompt(`Approve an offset for ${record.date}. Minutes to offset (late time not yet covered: ${unoffsetMinutes} min):`, String(unoffsetMinutes));
  if (minutes === null) return;
  const add = Number(minutes);
  if (!Number.isInteger(add) || add <= 0 || add > unoffsetMinutes) { toast(`Enter whole minutes from 1 to ${unoffsetMinutes}.`); return; }
  const reason = window.prompt('Reason for the offset (kept in the audit trail and sent to the employee):', 'Approved offset: ');
  if (!reason || reason.trim().length < 3) { toast('An offset needs a reason.'); return; }
  try {
    // An offset must carry an explanation on the record; the approval reason serves when none exists yet.
    await api('/records/attendance', { ...record, offsetMinutes: record.offsetMinutes + add, explanation: record.explanation?.trim() && !/^Employee clock events:/.test(record.explanation) ? record.explanation : reason.trim(), correctionReason: reason.trim() });
    await refresh(); render(); toast(`${add} min offset approved for ${record.date}.`);
  } catch (error) { toast(error.message); }
}
// A new attendance record for a missing day, prefilled with the employee's schedule and a 1-hour lunch.
function newAttendanceFor(employeeId, date) {
  const e = state.employees.find(x => x.id === employeeId), start = e?.scheduleStart || '09:00';
  const [h, m] = start.split(':').map(Number), end = `${String(Math.min(23, h + 9)).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  return { employeeId, date, scheduledIn: start, timeIn: start, timeOut: end, breaks: [{ start: `${date}T12:00`, end: `${date}T13:00` }], approved: false, explanation: '' };
}
function defaults(kind) {
  const d = today(), id = uid(), employeeId = state.employees[0]?.id || '';
  const base = {
    employees: { id: `EMP-${String(state.employees.length + 1).padStart(3, '0')}`, name: '', department: '', monthlySalary: 0, startDate: d, endDate: '', restDays: [0, 6], scheduleStart: '08:00', active: true, coveredOT: false, coveredNSD: false, coveredHoliday: false, covered13th: false, leaveEligibility: [] },
    attendance: { id, employeeId, date: d, status: 'present', scheduledIn: state.employees[0]?.scheduleStart || '08:00', timeIn: '08:00', timeOut: '17:00', endNextDay: false, breaks: [{ start: `${d}T12:00`, end: `${d}T13:00` }], offsetMinutes: 0, exception: false, explanation: '', approved: false, holidayEligible: false },
    leaves: { id, employeeId, typeId: state.leaveTypes[0]?.id || '', startDate: d, endDate: d, startTime: '', endTime: '', days: 1, reason: '', documentReference: '', status: 'pending', eligibilityVerified: false },
    leaveTypes: { id, name: '', paid: false, category: 'company', entitledDays: 0, minServiceMonths: 0, eligibility: '', accrual: 'annual', carryOverDays: 0, expirationMonths: 12, documentsRequired: false, approvalRequired: true, affectsPayroll: true, includedIn13th: false, balanceRequired: true },
    holidays: { id, date: d, name: '', kind: 'regular', basis: '' },
    loans: { id, employeeId, type: 'Salary Loan', reference: '', loanDate: d, original: 0, balance: 0, monthlyAmortization: 0, skipCutoffs: [], deductOn: 'every', perPayroll: 0, startDate: d, endDate: d, terms: 1, remainingTerms: 1, authorized: false },
    adjustments: { id, employeeId, date: d, kind: 'additional', amount: 0, reason: '', approved: false, includedIn13th: false },
    deductions: { id, employeeId, name: '', amount: 0, schedule: 'every-cutoff', startDate: d, endDate: '', active: true, notes: '' },
    rules: { ...structuredClone(state.rules.at(-1)), id, effectiveDate: d, approvedBy: '', updatedAt: '' },
  };
  base.leaveTypes.dayBasis = 'working';
  Object.assign(base.employees, { draft: true, monthlySalary: null, startDate: '', scheduleStart: '', restDays: [], active: false });
  return base[kind];
}
function valueAt(object, key) { return key.split('.').reduce((o, k) => o?.[k], object); }
function assignAt(object, key, value) { const parts = key.split('.'); let ref = object; for (const k of parts.slice(0, -1)) ref = ref[k]; ref[parts.at(-1)] = value; }
// Contribution brackets add employer columns (employer fixed, employer rate, SSS EC); tax brackets keep the five employee columns.
const BRACKET_PARTS = ['from', 'to', 'fixed', 'rate', 'excessOver'], EMPLOYER_PARTS = ['employerFixed', 'employerRate', 'ec'];
function bracketRow(b = { from: 0, to: null, fixed: 0, rate: 0, excessOver: 0, employerFixed: 0, employerRate: 0, ec: 0 }, employer = false) {
  if (typeof employer !== 'boolean') employer = false; // also used directly as a map() callback
  return `<tr>${[...BRACKET_PARTS, ...(employer ? EMPLOYER_PARTS : [])].map(k => `<td><input aria-label="${label(k)}" data-part="${k}" type="number" min="0" step="any" value="${b[k] ?? ''}" ${k === 'to' ? 'placeholder="No ceiling"' : 'required'}></td>`).join('')}<td><button class="small" type="button" data-remove-row aria-label="Remove bracket">×</button></td></tr>`;
}
function breakRow(b = { start: `${today()}T12:00`, end: `${today()}T13:00` }) { return `<tr><td><input aria-label="Break start" data-part="start" type="datetime-local" value="${esc(b.start)}" required></td><td><input aria-label="Break end" data-part="end" type="datetime-local" value="${esc(b.end)}" required></td><td><button class="small" type="button" data-remove-row aria-label="Remove break">×</button></td></tr>`; }
function formField(f, values, existing) {
  if (f.section) return `<h3 class="form-section">${f.section}</h3>`;
  const value = valueAt(values, f.key), id = `f-${f.key}`, type = f.type;
  if (type === 'brackets' || type === 'breaks') {
    return `<div class="field full"><span>${f.title}</span><div class="scroll-table"><table class="brackets" data-collection="${f.key}" data-type="${type}" ${f.key.startsWith('contributions.') ? 'data-employer="1"' : ''}><thead><tr>${(type === 'brackets' ? [...['From (inclusive)', 'To (exclusive)'], ...(f.key.startsWith('contributions.') ? ['Employee fixed PHP', 'Employee rate (0–1)', 'Excess over', 'Employer fixed PHP', 'Employer rate (0–1)', 'SSS EC PHP (employer)'] : ['Fixed PHP', 'Rate (0–1)', 'Excess over']), ''] : ['Start', 'End', '']).map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${(value || []).map(row => type === 'brackets' ? bracketRow(row, f.key.startsWith('contributions.')) : breakRow(row)).join('')}</tbody></table></div><div class="bracket-controls"><button type="button" class="small" data-add-row="${id}">＋ Add ${type === 'brackets' ? 'bracket' : 'break'}</button></div><small>${f.hint || 'Amount = fixed + rate × max(0, basis − excess over). Leave the final ceiling blank. Contributions use monthly salary and are apportioned across cutoffs.'}</small></div>`;
  }
  if (type === 'checkbox') return `<label class="field check"><input id="${id}" name="${f.key}" type="checkbox" ${value ? 'checked' : ''}>${f.title}${f.hint ? `<small>${f.hint}</small>` : ''}</label>`;
  let control;
  if (['select', 'multi', 'numbers'].includes(type)) {
    const multiple = type !== 'select';
    control = `<select name="${f.key}" id="${id}" ${multiple ? 'multiple' : f.key === 'approvedBy' ? '' : 'required'}>${(f.options || []).map(option => {
      const [v, n] = Array.isArray(option) ? option : [option, label(option)];
      const selected = multiple ? (value || []).includes(v) : value === v || (f.key === 'approvedBy' && value && v === 'approve');
      return `<option value="${esc(v)}" ${selected ? 'selected' : ''}>${esc(n)}</option>`;
    }).join('')}</select>`;
  } else if (type === 'yearlist') control = `<input name="${f.key}" id="${id}" type="text" value="${esc((value || []).join(', '))}" placeholder="2026, 2027">`;
  else if (type.includes('textarea')) control = `<textarea name="${f.key}" id="${id}" ${type.startsWith('optional') ? '' : 'required'}>${esc(value)}</textarea>`;
  else control = `<input name="${f.key}" id="${id}" type="${type.replace('optional-', '')}" value="${esc(value)}" ${type === 'number' ? 'min="0" step="any"' : ''} ${type.startsWith('optional') ? '' : 'required'} ${existing && f.key === 'id' ? 'readonly' : ''}>`;
  return `<label class="field ${type.includes('textarea') || type === 'multi' ? 'full' : ''}" for="${id}">${f.title}${control}${f.hint ? `<small>${f.hint}</small>` : ''}</label>`;
}
// Payroll rules version window (Nov 25, 2026 design): the same fields grouped into titled cards with a left menu;
// the contribution tables become SSS / PhilHealth / Pag-IBIG / Withholding Tax tabs. Field names and saving unchanged.
function rulesLayout(dlg) {
  const grid = dlg.querySelector('#record-form .dialog-body > .form-grid'); if (!grid) return;
  const ic = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const ICONS = { basic: ic('<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>'), wage: ic('<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 10v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4M5 14v4c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6v-4"/>'), holiday: ic('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), time: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), tables: ic('<circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2.3"/><circle cx="19" cy="10" r="2.3"/><path d="M7.5 20c0-2.8 2-4.8 4.5-4.8s4.5 2 4.5 4.8M1.5 19c0-2.2 1.5-3.8 3.5-3.8M22.5 19c0-2.2-1.5-3.8-3.5-3.8"/>'), other: ic('<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>') };
  const iconFor = t => (/wage/i.test(t) ? ICONS.wage : /holiday/i.test(t) ? ICONS.holiday : /time|cutoff/i.test(t) ? ICONS.time : /contribution|withholding/i.test(t) ? ICONS.tables : /basic/i.test(t) ? ICONS.basic : ICONS.other);
  const groups = [{ title: 'Basic Settings', nodes: [] }];
  [...grid.children].forEach(el => { if (el.matches('h3.form-section')) groups.push({ title: el.textContent.trim(), nodes: [] }); else groups.at(-1).nodes.push(el); });
  const title = t => t.replace(/\b\w/g, c => c.toUpperCase()).replace(/ & /g, ' & ');
  const wrap = document.createElement('div'); wrap.className = 'rrd';
  const nav = document.createElement('nav'); nav.className = 'rrd-nav'; nav.setAttribute('aria-label', 'Sections');
  const cards = document.createElement('div'); cards.className = 'rrd-cards';
  groups.filter(g => g.nodes.length).forEach((g, i) => {
    const card = document.createElement('section'); card.className = 'rrd-card'; card.id = `rrd-${i}`;
    card.innerHTML = `<h3 class="rrd-title"><span>${iconFor(g.title)}</span>${esc(title(g.title))}</h3><div class="form-grid rrd-grid"></div>`;
    g.nodes.forEach(n => card.querySelector('.rrd-grid').append(n));
    cards.append(card);
    nav.insertAdjacentHTML('beforeend', `<button type="button" class="${i ? '' : 'on'}" data-rrd-go="rrd-${i}"><span>${iconFor(g.title)}</span>${esc(title(g.title))}</button>`);
    // Contribution tables as tabs.
    const tables = [...card.querySelectorAll('.field')].filter(f => f.querySelector('table[data-type="brackets"]'));
    if (tables.length > 1) {
      const names = tables.map(f => { const t = (f.querySelector('table')?.dataset.label || f.firstChild?.textContent || f.textContent).slice(0, 80); return /^s*PhilHealth/.test(t) ? 'PhilHealth' : /^s*Pag-IBIG/.test(t) ? 'Pag-IBIG' : /withholding/i.test(t) ? 'Withholding Tax' : /^s*SSS/.test(t) ? 'SSS' : 'Table'; });
      const bar = document.createElement('div'); bar.className = 'rrd-tabs full';
      bar.innerHTML = names.map((n, k) => `<button type="button" class="${k ? '' : 'on'}" data-rrd-tab="${k}">${esc(n)}</button>`).join('');
      tables[0].before(bar);
      tables.forEach((f, k) => { f.classList.add('rrd-table'); f.hidden = k > 0; });
      bar.onclick = e => { const b = e.target.closest('[data-rrd-tab]'); if (!b) return; bar.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); tables.forEach((f, k) => { f.hidden = String(k) !== b.dataset.rrdTab; }); };
    }
  });
  grid.replaceWith(wrap); wrap.append(nav, cards);
  dlg.classList.add('rrd-dialog');
  nav.onclick = e => { const b = e.target.closest('[data-rrd-go]'); if (!b) return; nav.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); dlg.querySelector(`#${b.dataset.rrdGo}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
  const close = () => { dlg.classList.remove('rrd-dialog'); dlg.removeEventListener('close', close); };
  dlg.addEventListener('close', close);
}
function edit(kind, id, preset = {}) {
  const existing = state[kind].find(x => x.id === id), values = structuredClone(existing || { ...defaults(kind), ...preset });
  const fields = definitions(kind), locked = kind === 'rules' && existing?.approvedBy;
  if (kind === 'attendance' && existing) fields.push(field('correctionReason', 'Correction / approval reason', 'textarea', null, 'Required. Original attendance, your changes, reason and approver remain in the audit history.'));
  openDialog(`${existing ? 'Review' : 'New'} ${kind === 'leaveTypes' ? 'leave policy' : kind === 'rules' ? 'payroll rules version' : label(kind).replace(/s$/, '')}`, `<form id="record-form"><div class="dialog-body"><div id="form-error" class="form-error hidden" role="alert"></div>${locked ? '<div class="notice">Approved rules cannot be edited. Close this dialog and create a new rules version.</div>' : ''}<div class="form-grid">${fields.map(f => formField(f, values, !!existing)).join('')}</div></div><div class="dialog-foot">${existing && ['leaves', 'holidays', 'adjustments', 'deductions'].includes(kind) ? '<button type="button" class="danger" id="delete-record">Delete record</button>' : ''}<button type="button" data-close>Cancel</button><button type="submit" class="primary" ${locked ? 'disabled' : ''}>Save ${kind === 'rules' ? 'version' : 'record'}</button></div></form>`);
  const form = dialog.querySelector('form');
  if (kind === 'rules') rulesLayout(dialog);
  if (kind === 'leaves' && /^[a-f0-9-]{36}$/.test(existing?.documentReference || '')) {
    const attachment = document.createElement('a'); attachment.href = `/api/documents/${existing.documentReference}/content`; attachment.textContent = 'Download supporting document'; attachment.className = 'button'; form.querySelector('.dialog-body').prepend(attachment);
  }
  if (kind === 'employees' && existing?.monthlySalary != null && form.elements.monthlySalary) { form.elements.monthlySalary.readOnly = true; form.elements.monthlySalary.title = 'Changed through 201 file → Compensation → Request salary change (second approver)'; }
  if (kind === 'employees') {
    const updateDraft = () => {
      const draft = form.elements.draft.checked;
      for (const key of ['department', 'monthlySalary', 'startDate', 'scheduleStart']) form.elements[key].required = !draft;
      form.elements.active.disabled = draft;
      if (draft) form.elements.active.checked = false;
    };
    form.elements.draft.onchange = updateDraft;
    updateDraft();
  }
  form.querySelectorAll('[data-add-row]').forEach(b => b.onclick = () => {
    const t = b.closest('.field').querySelector('table'); t.querySelector('tbody').insertAdjacentHTML('beforeend', t.dataset.type === 'brackets' ? bracketRow(undefined, t.dataset.employer === '1') : breakRow());
  });
  form.addEventListener('click', event => { if (event.target.closest('[data-remove-row]')) event.target.closest('tr').remove(); });
  if (kind === 'attendance') {
    const d = form.elements.date;
    if (existing?.id.startsWith('clock-')) { form.elements.employeeId.disabled = true; d.readOnly = true; }
    let oldDate = d.value;
    d.onchange = () => { form.querySelectorAll('input[type=datetime-local]').forEach(i => { if (i.value.startsWith(oldDate)) i.value = d.value + i.value.slice(10); }); oldDate = d.value; };
    form.elements.employeeId.onchange = () => { form.elements.scheduledIn.value = state.employees.find(e => e.id === form.elements.employeeId.value)?.scheduleStart || '08:00'; };
    form.elements.status.onchange = () => {
      const present = form.elements.status.value === 'present';
      if (!present) { form.elements.timeIn.value = ''; form.elements.timeOut.value = ''; form.querySelector('[data-collection="breaks"] tbody').innerHTML = ''; }
    };
  }
  const reportError = error => { const node = dialog.querySelector('#form-error'); node.textContent = error.message; node.classList.remove('hidden'); node.scrollIntoView({ block: 'center' }); };
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button[type=submit]'); button.disabled = true;
    try {
      for (const f of fields.filter(f => f.key)) {
        const input = form.elements.namedItem(f.key); let value;
        if (['brackets', 'breaks'].includes(f.type)) {
          const collection = [...form.querySelectorAll('[data-collection]')].find(t => t.dataset.collection === f.key);
          value = [...collection.querySelectorAll('tbody tr')].map(row => Object.fromEntries([...row.querySelectorAll('[data-part]')].map(i => [i.dataset.part, f.type === 'brackets' ? (i.value === '' && i.dataset.part === 'to' ? null : Number(i.value)) : i.value])));
        } else if (f.type === 'yearlist') value = input.value.split(',').map(v => v.trim()).filter(Boolean).map(Number);
        else if (f.type === 'checkbox') value = input.checked;
        else if (['multi', 'numbers'].includes(f.type)) value = [...input.selectedOptions].map(o => f.type === 'numbers' ? Number(o.value) : o.value);
        else value = f.type === 'number' ? (kind === 'employees' && f.key === 'monthlySalary' && input.value === '' ? null : Number(input.value)) : input.value;
        assignAt(values, f.key, value);
      }
      await api(`/records/${kind}`, values); await refresh(); dialog.close();
      if (['adjustments', 'deductions'].includes(kind) && computationContext && await reopenComputation()) { toast(`${kind === 'deductions' ? 'Deduction' : 'Adjustment'} saved. Payroll recalculated.`); return; }
      currentRun = null; render(); toast('Record saved.');
    } catch (error) { reportError(error); button.disabled = false; }
  };
  const deleteButton = form.querySelector('#delete-record');
  if (deleteButton) deleteButton.onclick = async () => {
    if (deleteButton.dataset.confirm !== 'yes') { deleteButton.dataset.confirm = 'yes'; deleteButton.textContent = 'Confirm deletion'; return; }
    deleteButton.disabled = true;
    try { await api(`/records/${kind}?id=${encodeURIComponent(id)}`, null, 'DELETE'); await refresh(); if (['adjustments', 'deductions'].includes(kind) && computationContext) { dialog.close(); await reopenComputation(); toast(`${kind === 'deductions' ? 'Deduction' : 'Adjustment'} removed. Payroll recalculated.`); return; } currentRun = null; dialog.close(); render(); toast('Record removed; audit history retained.'); } catch (e) { reportError(e); deleteButton.disabled = false; }
  };
}
// The last account that signed in on this device (username only, this browser only); the sign-in page then asks only
// for the fingerprint or the password, like a phone banking app; another person simply types over the username.
const DOTS_ICON = '<svg class="fp-ico" viewBox="0 0 48 48" aria-hidden="true">' + [[12, 12], [24, 12], [36, 12], [12, 24], [24, 24], [36, 24], [12, 36], [24, 36], [36, 36]].map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="4.2" fill="none" stroke="currentColor" stroke-width="2.6" opacity="${[1, 4, 6, 8].includes(i) ? 1 : 0.55}"/>`).join('') + '</svg>';
// Two tiles under the remembered account: Biometrics Login and Password (password field shown on tap).
// Account access (Nov 24, 2026): which companies a login may see, and the separate salary / sensitive-file permissions.
function accountScopeDialog(button) {
  const scope = JSON.parse(button.dataset.scope || '{}'), chosen = new Set(scope.companies || []), perm = scope.permissions || {};
  const companies = [...new Set([...(state.employees || []).map(e => e.department).filter(Boolean), ...chosen])].sort();
  openDialog(`Access · ${button.dataset.username}`, `<form id="scope-form" class="dialog-body">
    <fieldset class="field"><legend>Companies this login may see</legend><p class="legend">None ticked = every company.</p>${companies.map(c => `<label class="inline-check"><input type="checkbox" name="companies" value="${esc(c)}" ${chosen.has(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</fieldset>
    <label class="check"><input type="checkbox" name="salary" ${perm.salary ? 'checked' : ''}> Salary and compensation records</label>
    <label class="check"><input type="checkbox" name="sensitive" ${perm.sensitive ? 'checked' : ''}> Sensitive files (medical certificates, government IDs, bank details)</label>
    <p class="form-error hidden" role="alert" data-scope-error></p><button class="primary">Save access</button></form>`);
  dialog.querySelector('#scope-form').onsubmit = async ev => {
    ev.preventDefault(); const f = new FormData(ev.target);
    try { await api(`/users/${button.dataset.accScope}/scope`, { companies: f.getAll('companies').map(String), salary: f.get('salary') === 'on', sensitive: f.get('sensitive') === 'on' }); toast('Access saved.'); await account(); }
    catch (error) { const box = dialog.querySelector('[data-scope-error]'); box.textContent = error.message; box.classList.remove('hidden'); }
  };
}
function quickSignIn() {
  const form = document.querySelector('#login-form'), who = lastUser.get(); if (!form || auth?.setup) return;
  const fp = form.querySelector('[data-fingerprint-login]'), labelOf = name => form.elements[name]?.closest('label');
  // Username box (filled in with the account last used on this device), then two tiles: Biometrics Login and Password.
  // The password box and Sign in appear only after Password is tapped; under the tiles, two plain links.
  const tiles = document.createElement('div'); tiles.className = 'login-tiles';
  if (fp) { fp.querySelector('span').textContent = 'Biometrics Login'; tiles.append(fp); }
  const pw = document.createElement('button'); pw.type = 'button'; pw.className = 'fingerprint-login'; pw.dataset.passwordLogin = ''; pw.innerHTML = `${DOTS_ICON}<span>Password</span>`; tiles.append(pw);
  const otpLabel = labelOf('otp'), recovery = form.querySelector('[data-recovery]');
  const links = document.createElement('div'); links.className = 'login-links';
  const otpLink = document.createElement('button'); otpLink.type = 'button'; otpLink.className = 'login-link'; otpLink.textContent = 'Authenticator code';
  otpLink.onclick = () => { otpLabel?.classList.remove('hidden'); form.elements.otp?.focus(); };
  otpLink.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg><span>Authenticator code</span>';
  if (recovery) { recovery.className = 'login-link'; recovery.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4.5" y="10.5" width="15" height="10.5" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3M12 14.5v3"/></svg><span>Forgot password?</span>'; links.append(recovery); }
  const hide = [labelOf('password'), otpLabel, form.querySelector('button.primary')];
  hide.forEach(el => el?.classList.add('hidden')); otpLabel?.classList.add('hidden');
  const after = labelOf('username');
  if (who) form.elements.username.value = who;   // another person simply types over it
  // Only the user ID, centred and larger; the label text becomes the placeholder (still read out to screen readers).
  const userLabel = labelOf('username'); [...userLabel.childNodes].filter(n => n.nodeType === Node.TEXT_NODE).forEach(n => n.remove());
  userLabel.classList.add('login-user'); form.elements.username.placeholder = 'Employee ID / username'; form.elements.username.setAttribute('aria-label', 'Employee ID / username');
  const card = document.createElement('div'); card.className = 'th-card'; after.before(card);
  card.append(after, tiles, ...[labelOf('password'), otpLabel, form.querySelector('[data-feishu-login]')].filter(Boolean)); card.after(links);
  // In-app browsers (Feishu / Lark and other app WebViews) cannot use passkeys, so the Biometrics tile is hidden there
  // (Nov 27, 2026): say why and offer the link to open in Chrome / Safari.
  const ua = navigator.userAgent || '', inApp = /Lark|Feishu/i.test(ua) ? 'Feishu' : /; wv\)|FBAN|FBAV|Instagram|Line\//.test(ua) ? 'this app' : '';
  if (!fp && inApp) {
    const hint = document.createElement('p'); hint.className = 'login-inapp'; hint.setAttribute('role', 'note');
    hint.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/></svg><span>Fingerprint sign-in isn't available inside ${inApp}. Open this page in Chrome (or Safari on iPhone) to use it.</span><button type="button" data-copy-site>Copy link</button>`;
    hint.querySelector('[data-copy-site]').onclick = async e => { try { await navigator.clipboard.writeText(location.origin); e.currentTarget.textContent = 'Link copied'; } catch { e.currentTarget.textContent = location.host; } };
    tiles.after(hint);
  }
  userLabel.insertAdjacentHTML('afterbegin', '<svg class="th-person" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="12" cy="7.5" r="4.5"/><path d="M3.5 21c0-4.7 3.8-8 8.5-8s8.5 3.3 8.5 8z"/></svg>');
  const other = document.createElement('button'); other.type = 'button'; other.className = 'th-switch'; other.setAttribute('aria-label', 'Use another account'); other.title = 'Use another account'; other.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  other.onclick = () => { form.elements.username.value = ''; form.elements.username.focus(); }; userLabel.append(other);
  // Phones: the handshake mascots and the motto inside the card, above the two links (hidden on larger screens).
  const mascot = document.createElement('figure'); mascot.className = 'login-mascot'; mascot.innerHTML = '<img src="/welcome-handshake.webp" width="1405" height="991" alt="" decoding="async"><figcaption>“Build on Trust, Backed by Expertise”</figcaption>'; links.before(mascot);
  // No Sign in button: once the password is typed (typing paused, 9+ characters, the shortest allowed) it signs in by
  // itself. The same password is never tried twice; after two wrong automatic tries it waits for Enter (sign-in limit).
  let tried = new Set(), autoFails = 0, timer = null, autoTry = false;
  const password = form.elements.password;
  password.addEventListener('input', () => {
    clearTimeout(timer);
    if (autoFails >= 2 || password.value.length < 9 || tried.has(password.value)) return;
    timer = setTimeout(() => { if (password.value.length < 9 || tried.has(password.value)) return; tried.add(password.value); autoTry = true; form.requestSubmit(); }, 900);
  });
  form.addEventListener('login-failed', () => { if (autoTry) autoFails++; autoTry = false; });
  form.elements.username.addEventListener('keydown', event => { if (event.key === 'Enter' && hide[0]?.classList.contains('hidden')) { event.preventDefault(); pw.click(); } });
  pw.onclick = () => {
    if (!form.elements.username.value.trim()) { form.elements.username.focus(); form.elements.username.reportValidity?.(); return; }
    hide[0]?.classList.remove('hidden'); tiles.classList.add('hidden'); form.elements.password.focus();
  };
}
function renderLogin() {
  messagesSignedOut();
  document.documentElement.dataset.theme = 'gds';   // the sign-in screen keeps its approved red-and-gold design
  page = 'dashboard'; currentRun = null;
  stopLive(); portal.reset(); document.querySelector('.install-banner')?.remove();
  app.innerHTML = `<div class="login welcome-login"><section class="login-form"><form id="login-form"><img class="login-card-logo" src="${brandLogo}" alt="GDS Capital Inc. logo" width="661" height="245">${auth?.setup ? '<h2>Set up your workspace</h2>' : '<h2 class="th-title" aria-label="TimeHub"><span class="th-time">Time</span><span class="th-hub">Hub</span><svg class="th-clock" viewBox="0 0 64 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round"><path d="M10 8C22 2 40 1 58 6" stroke-width="2.4"/><circle cx="30" cy="27" r="15" stroke-width="3.6"/><path d="M30 18v10h7" stroke-width="3.6"/><path d="M50 22h10M51 28h9M50 34h7" stroke-width="2.6"/></svg></h2>'}${auth?.setup ? '<p>Create your administrator account using the one-time setup code shown in your server terminal.</p>' : ''}<div id="login-error" class="form-error hidden" role="alert"></div>${auth?.setup ? '<label>One-time setup code<input name="token" type="password" autocomplete="off" required></label>' : ''}<label>Employee ID / username<input name="username" autocomplete="username" required minlength="3" maxlength="80"></label><label>Password<input name="password" type="password" autocomplete="${auth?.setup ? 'new-password' : 'current-password'}" required ${auth?.setup ? 'minlength="9"' : ''} maxlength="200"></label><label>Authenticator code (if enabled)<input name="otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6"></label><button class="primary" type="submit">${auth?.setup ? 'Create administrator account' : 'Sign in'} →</button>${!auth?.setup && passkeySupported() ? '<button type="button" class="fingerprint-login" data-fingerprint-login aria-label="Sign in with fingerprint"><svg class="fp-ico" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M10.5 17.5A16 16 0 0 1 37.5 17.5"/><path d="M7 25a17 17 0 0 1 2-6.4M41 25a17 17 0 0 0-1.4-5.6"/><path d="M14 39c-1.6-3.6-2.4-7.6-2-11.6a12 12 0 0 1 24 .6c0 1.8-.2 3.6-.6 5.3"/><path d="M19.5 42.5C17.6 38.5 16.8 34 17.2 29.6a6.8 6.8 0 0 1 13.6.4c.2 4.2-.6 8.4-2.2 12.2"/><path d="M24 29.5c.3 4.6-.5 9.2-2.4 13.4"/><path d="M34.4 38.6c-.6 1.4-1.3 2.8-2.2 4"/></svg><span>Fingerprint login</span></button>' : ''}${auth?.setup ? '' : '<a class="feishu-login" data-feishu-login href="/api/login/feishu/start" hidden><span aria-hidden="true">💬</span> Sign in with Feishu</a>'}<button type="button" data-recovery>Forgot password?</button>${auth?.setup ? '<p class="footnote">Use a unique password of at least 9 characters.</p>' : ''}</form></section><section class="welcome-body" aria-label="Our culture">${welcomeScene()}${welcomeCulture()}</section></div>`;
  quickSignIn();
  document.querySelector('#login-form').onsubmit = async event => {
    event.preventDefault(); const form = event.target, button = form.querySelector('button.primary'); button.disabled = true;
    const data = Object.fromEntries(new FormData(form));
    try {
      if (auth?.setup) await api('/setup', data);
      let result = await api('/login', { username: data.username, password: data.password, otp: data.otp || '' });
      // A new phone for an employee account: confirm with the fingerprint registered on the account.
      if (result.needsPasskey) {
        if (!passkeySupported()) throw new Error('This phone is not registered to your account, and this browser cannot use fingerprint sign-in. Sign in on your registered phone.');
        const error = document.querySelector('#login-error'); error.textContent = 'New phone: confirm with your fingerprint to continue.'; error.classList.remove('hidden');
        let credential;
        try { credential = await passkeyGet(result.options); } catch { throw new Error('Fingerprint sign-in was cancelled or is not available on this phone. If your fingerprint is not saved here, choose “Use a phone or tablet” and scan the code with your registered phone.'); }
        result = await api('/login/passkey', { pendingToken: result.pendingToken, credential });
      }
      auth = result; lastUser.set(auth.user?.username || data.username); await refresh(); render();
    } catch (e) { const error = document.querySelector('#login-error'); error.textContent = e.message; error.classList.remove('hidden'); button.disabled = false; form.dispatchEvent(new Event('login-failed')); if (/authenticator code/i.test(e.message)) { form.elements.otp?.closest('label')?.classList.remove('hidden'); form.elements.otp?.focus(); } }
  };
  // Employees with a fingerprint set up (Account & security) sign in with it alone: no username or password. The phone
  // confirms with the fingerprint or, without one, its own screen-lock PIN / pattern.
  const fingerprintButton = document.querySelector('[data-fingerprint-login]');
  const screenLockSignIn = async (automatic = false) => {
    const error = document.querySelector('#login-error'); error.classList.add('hidden'); fingerprintButton.disabled = true;
    try {
      const start = await api('/login/fingerprint/options', {});
      let credential;
      try { credential = await passkeyGet(start.options); } catch { if (automatic) { fingerprintButton.disabled = false; return; } throw new Error('Fingerprint sign-in was cancelled, or no fingerprint is set up for this site on this phone. Sign in with your username and password, then set it up in Account & security → Fingerprint sign-in.'); }
      auth = await api('/login/fingerprint', { token: start.token, credential }); screenLockHere.set(true); lastUser.set(auth.user?.username || ''); await refresh(); render();
    } catch (e) { if (/not recognised/i.test(e.message)) screenLockHere.set(false); error.textContent = e.message; error.classList.remove('hidden'); fingerprintButton.disabled = false; }
  };
  if (fingerprintButton) fingerprintButton.onclick = () => screenLockSignIn();
  // Sign in with Feishu (src/feishu-login.mjs): shown only when HR set it up; a failed attempt comes back as #feishu-error=….
  const feishuLink = document.querySelector('[data-feishu-login]');
  if (feishuLink) fetch('/api/login/feishu/available').then(r => (r.ok ? r.json() : {})).then(d => { feishuLink.hidden = !d.enabled; }).catch(() => {});
  const feishuError = /^#feishu-error=(.*)$/.exec(location.hash);
  if (feishuError) { history.replaceState(null, '', location.pathname); const error = document.querySelector('#login-error'); try { error.textContent = decodeURIComponent(feishuError[1]); } catch { error.textContent = 'Feishu sign-in failed.'; } error.classList.remove('hidden'); }
  const resetLink = /^#reset=([a-f0-9]{64})$/.exec(location.hash);
  if (resetLink) { history.replaceState(null, '', location.pathname); portal.recovery(resetLink[1]); }
  // App-style opening: on a phone where screen-lock sign-in is set up, ask for it at once (once per app opening; a
  // cancel leaves the normal form). Not after signing out on purpose.
  else if (fingerprintButton && !feishuError && !screenLockAsked && screenLockHere.get()) { screenLockAsked = true; screenLockSignIn(true); }
}
// Clear confirmation after a password change (every session is signed out, so the next step is signing in).
function passwordSaved() {
  openDialog('Password saved', '<div class="dialog-body confirm-box"><p class="confirm-icon" aria-hidden="true">✅</p><p><strong>Your new password is saved.</strong></p><p>For your security you were signed out. Sign in again with your <strong>new password</strong>.</p></div>', '<div class="dialog-foot"><button class="primary" data-close>OK, sign in</button></div>');
}
// My account: profile (the employee record this account belongs to) and change password.
async function myAccount() {
  const me = await api('/me/account'), roleLabel = hrContext?.roleLabel || auth.user.role;
  openDialog('My account', `<div class="dialog-body">
    <section class="my-profile"><span class="hr-avatar large">${esc((me.employeeName || me.username).split(/[ ,]+/).filter(Boolean).slice(0, 2).map(x => x[0]).join('').toUpperCase())}</span><div><h3>${esc(me.employeeName || me.username)}</h3><p class="sub">${esc(me.username)} · ${esc(roleLabel)}${me.email ? ` · ${esc(me.email)}` : ''}</p>
      ${me.employeeId ? `<div class="actions"><button class="small primary" data-my-201="${esc(me.employeeId)}">Open my 201 file</button></div>` : ''}</div></section>
    <section data-my-feishu hidden><hr><h3>Feishu sign-in</h3><div data-my-feishu-box>Loading…</div></section>
    <hr><h3>Change your password</h3><form id="password-form" class="form-grid"><label class="field">Current password<input type="password" name="currentPassword" autocomplete="current-password" required></label><label class="field">New password<input type="password" name="newPassword" autocomplete="new-password" minlength="9" maxlength="200" required></label><button class="primary" type="submit">Save new password</button></form>
    <p class="form-error hidden" role="alert" data-my-error></p></div>`);
  const fail = message => { const e = dialog.querySelector('[data-my-error]'); e.textContent = message; e.classList.remove('hidden'); };
  dialog.querySelector('#password-form').onsubmit = async event => { event.preventDefault(); try { await api('/password', Object.fromEntries(new FormData(event.target))); dialog.close(); auth = { user: null }; renderLogin(); passwordSaved(); } catch (e) { fail(e.message); } };
  dialog.querySelector('[data-my-201]')?.addEventListener('click', b => { dialog.close(); goTo({ page: 'employee201', id: b.currentTarget.dataset.my201 }); });
  mountFeishuLink(dialog.querySelector('[data-my-feishu-box]'), { api, esc, toast, onVisible: on => { const s = dialog.querySelector('[data-my-feishu]'); if (s) s.hidden = !on; } });
}
// Account & Access window (Nov 25, 2026 design): summary cards, the sections as a left menu, the chosen one on the right
// (Add user shows the user accounts under it). The forms, buttons and their actions are unchanged.
function accAdminLayout(dlg, users) {
  const boxes = [...dlg.querySelectorAll('.acc-boxes > details.acc-box')]; if (!boxes.length) return;
  const wrap = dlg.querySelector('.acc-boxes');
  const ic = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
  const IC = { people: ic('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>'), shield: ic('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>'), clock: ic('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), key: ic('<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3"/>'), chev: ic('<path d="m9 6 6 6-6 6"/>') };
  const active = users.filter(u => !u.disabled).length, disabled = users.length - active, pending = users.filter(u => u.mustChangePassword).length;
  const card = (tone, icon, value, label) => `<div class="acx-card acx-${tone}"><span>${icon}</span><div><strong>${value}</strong><small>${label}</small></div></div>`;
  wrap.insertAdjacentHTML('beforebegin', `<div class="acx-cards">${card('red', IC.people, users.length, 'User Accounts')}${card('green', IC.shield, active, 'Active Accounts')}${card('amber', IC.clock, pending, 'Pending Password Change')}${card('amber', IC.key, disabled, 'Disabled Accounts')}</div>`);
  const nav = document.createElement('nav'); nav.className = 'acx-nav'; nav.setAttribute('aria-label', 'Account sections');
  boxes.forEach((d, i) => { const s = d.querySelector('summary'); nav.insertAdjacentHTML('beforeend', `<button type="button" data-acx="${i}">${s.innerHTML}<i>${IC.chev}</i></button>`); d.classList.add('acx-box'); });
  const right = document.createElement('div'); right.className = 'acx-right'; boxes.forEach(d => right.append(d));
  wrap.classList.add('acx'); wrap.append(nav, right);
  const accountsIdx = boxes.findIndex(d => d.querySelector('[data-acc-users]'));
  const show = i => { nav.querySelectorAll('button').forEach((b, k) => b.classList.toggle('on', k === i)); boxes.forEach((d, k) => { const visible = k === i || (i === 0 && k === accountsIdx); d.hidden = !visible; d.open = visible; }); };
  nav.onclick = e => { const b = e.target.closest('[data-acx]'); if (b) show(Number(b.dataset.acx)); };
  show(0);
  dlg.classList.add('acx-dialog'); dlg.addEventListener('close', () => dlg.classList.remove('acx-dialog'), { once: true });
}
async function account() {
  const users = auth.user.role === 'admin' ? await api('/users') : [];
  openDialog(auth.user.role === 'employee' ? 'Account & security' : 'Account & access', `<div class="dialog-body">${auth.user.role === 'admin' ? `<div class="acc-boxes"><details class="acc-box"><summary><span class="acc-icon">➕</span><span><strong>Add user</strong><small>Create a login</small></span></summary><form id="user-form" class="form-grid"><label class="field">Username<input name="username" minlength="3" required autocomplete="off"></label><label class="field">Role<select name="role"><option value="employee">Employee — own records only</option><option value="maker">HR Maker — 201 files, documents, attendance corrections</option><option value="hr_staff">HR Staff — day-to-day 201 work</option><option value="hr">Company Admin / HR Head — employees, approvals, payroll approval</option><option value="dept_manager">Supervisor / Approver — own team</option><option value="payroll">Payroll Officer — salary, deductions, loans, payslips</option><option value="finance">Finance / Releasing Officer — salary and loan releases</option><option value="viewer">Auditor / Viewer — read-only</option><option value="service">Service account — read-only, for an integration (AI assistant); cannot change or approve</option><option value="admin">System Administrator — all settings</option></select></label><label class="field">Linked employee (required for Employee and Department Manager; for HR, Payroll, Management and Admin it names the approver)<select name="employeeId"><option value="">Choose employee</option>${state.employees.map(e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select></label><label class="field">Email (for Forgot password)<input type="email" name="email" maxlength="254" autocomplete="off" required placeholder="name@company.com"></label><label class="field full">Initial password<span class="gen-pass"><input type="password" name="password" minlength="9" maxlength="200" autocomplete="new-password" required><button type="button" class="small" data-gen-password title="Create a strong password and copy it">Generate</button></span></label><button class="primary" type="submit">Add user</button></form></details><details class="acc-box"><summary><span class="acc-icon">👥</span><span><strong>User accounts</strong><small>${users.length} accounts · employee name, username and role</small></span></summary><div data-acc-users>${table(['Employee name', 'Username', 'Role', ''], users.map(u => [`${u.name ? esc(u.displayName && !u.employeeId ? u.name : fullName(u.name)) : ['admin', 'hr', 'payroll', 'viewer'].includes(u.role) ? '<span class="badge rejected" title="Approvals made with this login cannot be traced to one person. Give each approver their own account linked to their employee record.">Shared / unnamed approver</span>' : '<span class="muted">—</span>'}${u.role !== 'employee' && !u.employeeId ? ` <button class="small" data-acc-name="${esc(u.id)}" data-current="${esc(u.displayName || '')}" data-username="${esc(u.username)}" title="The person's name shown for this login">${u.displayName ? 'Edit name' : 'Set name'}</button>` : ''}`, esc(u.username), esc({ admin: 'System Administrator', hr: 'HR Manager', hr_staff: 'HR Staff', maker: 'Maker', dept_manager: 'Department Manager', viewer: 'Management', payroll: 'Payroll', service: 'Service account (read-only)', employee: 'Employee' }[u.role] || u.role), u.id === auth.user.id ? '<small class="muted">You</small>' : `<span class="acc-actions">${u.disabled ? '<span class="badge neutral">Disabled</span> ' : ''}${u.role !== 'employee' ? `<button class="small" data-acc-scope="${esc(u.id)}" data-username="${esc(u.username)}" data-scope="${esc(JSON.stringify(u.scope || {}))}" title="Companies, salary access and sensitive files">Access${u.scope?.companies?.length ? ` · ${u.scope.companies.length} co.` : ''}</button> ` : ''}<button class="small" data-acc-access="${esc(u.id)}" data-disable="${u.disabled ? '' : '1'}" data-username="${esc(u.username)}" data-name="${esc(u.name ? fullName(u.name) : '')}">${u.disabled ? 'Enable' : 'Disable'}</button> <button class="small danger" data-acc-delete="${esc(u.id)}" data-username="${esc(u.username)}" data-name="${esc(u.name ? fullName(u.name) : '')}">Delete</button></span>`]))}</div></details><details class="acc-box"><summary><span class="acc-icon">⚡</span><span><strong>Create accounts for all employees</strong><small>One login for each employee without one</small></span></summary><p class="legend">Username = Employee ID. Everyone chooses their own password at first sign-in.</p><button class="primary" data-employee-accounts>Create accounts</button></details></div>` : ''}</div>`);
  if (auth.user.role === 'admin') accAdminLayout(dialog, users);
  dialog.querySelector('[data-logout]')?.addEventListener('click', signOut);
  dialog.querySelector('[data-employee-accounts]')?.addEventListener('click', async () => {
    const password = window.prompt('Default password for the new employee accounts (at least 9 characters). Employees must change it at first sign-in:');
    if (password === null) return;
    try {
      const r = await api('/users/employee-accounts', { password });
      toast(`${r.created.length} account${r.created.length === 1 ? '' : 's'} created · ${r.alreadyHadAccount} already had one${r.skipped.length ? ` · ${r.skipped.length} skipped (${r.skipped.map(s => `${s.name}: ${s.reason}`).join('; ')})` : ''}.`);
      await account();
    } catch (error) { toast(error.message); }
  });
  // User accounts: Delete asks for confirmation first, then removes the login for good (employee records and the audit trail stay).
  dialog.querySelector('[data-acc-users]')?.addEventListener('click', async event => {
    const nameButton = event.target.closest('[data-acc-name]');
    if (nameButton) {
      const name = window.prompt(`Full name of the person who uses the login ${nameButton.dataset.username} (shown in the list and every 'by' line; blank clears it):`, nameButton.dataset.current);
      if (name === null) return;
      try { await api(`/users/${nameButton.dataset.accName}/name`, { name: name.trim() }); toast(name.trim() ? 'Name saved.' : 'Name cleared.'); await account(); } catch (error) { toast(error.message); }
      return;
    }
    const scopeButton = event.target.closest('[data-acc-scope]');
    if (scopeButton) { accountScopeDialog(scopeButton); return; }
    const access = event.target.closest('[data-acc-access]');
    if (access) {
      const who = access.dataset.name ? `${access.dataset.name} (${access.dataset.username})` : access.dataset.username, off = !!access.dataset.disable;
      if (off && !window.confirm(`Disable the login of ${who}?\n\nThey are signed out on every device and cannot sign in until the account is enabled again. Nothing is deleted.`)) return;
      try { await api(`/users/${access.dataset.accAccess}/access`, { disabled: off }); toast(`Login of ${who} ${off ? 'disabled' : 'enabled'}.`); await account(); } catch (error) { toast(error.message); }
      return;
    }
    const b = event.target.closest('[data-acc-delete]'); if (!b) return;
    const who = b.dataset.name ? `${b.dataset.name} (${b.dataset.username})` : b.dataset.username;
    if (!window.confirm(`Delete the login of ${who}?\n\nThis permanently removes the account; it cannot be undone. The employee's 201 file, payslips and the audit trail are kept.`)) return;
    try { await api(`/users/${b.dataset.accDelete}/delete`, { confirm: b.dataset.username }); toast(`Login of ${who} deleted.`); await account(); }
    catch (error) { toast(error.message); }
  });
  const userForm = dialog.querySelector('#user-form');
  // Generate: a strong 10-character password (no look-alike characters), shown and copied for handing over.
  const genPass = userForm?.querySelector('[data-gen-password]');
  if (genPass) genPass.onclick = async () => {
    const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnopqrstuvwxyz', '23456789', '!@#$%*?-'], all = sets.join(''), pick = s => s[crypto.getRandomValues(new Uint32Array(1))[0] % s.length];
    const chars = [...sets.map(pick), ...Array.from({ length: 6 }, () => pick(all))];
    for (let i = chars.length - 1; i > 0; i--) { const j = crypto.getRandomValues(new Uint32Array(1))[0] % (i + 1); [chars[i], chars[j]] = [chars[j], chars[i]]; }
    const input = userForm.elements.password; input.value = chars.join(''); input.type = 'text';
    try { await navigator.clipboard.writeText(input.value); toast('Password generated and copied. Give it to the user privately.'); } catch { toast('Password generated. Copy it and give it to the user privately.'); }
  };
  if (userForm) userForm.onsubmit = async event => { event.preventDefault(); try { const values = Object.fromEntries(new FormData(userForm)); if (values.role === 'service' || !values.employeeId) delete values.employeeId; let created; try { created = await api('/users', values); } catch (e) { if (!values.email || !/Unrecognized key.*email/i.test(e.message)) throw e; const { email, ...rest } = values; created = await api('/users', rest); await api(`/users/${created.user.id}/email`, { email }); } await account(); toast('User created.'); } catch (e) { toast(e.message); } };
  await portal.accountTools(auth.user, users);
}
// Top-bar account menu: closes after a choice or a click elsewhere.
document.addEventListener('click', event => { const inside = event.target.closest('.tb-account'); document.querySelectorAll('.tb-account[open]').forEach(d => { if (d !== inside || event.target.closest('.tb-menu button')) d.removeAttribute('open'); }); });
document.addEventListener('click', async event => {
  const b = event.target.closest('button'); if (!b) return;
  try {
    if (b.hasAttribute('data-recovery')) { portal.recovery(); return; }
    if (b.hasAttribute('data-update-now')) { if (!dialog.open || window.confirm('Close the open form and load the new version? Unsaved changes in it will be lost.')) location.reload(); return; }
    if (b.dataset.portalTab && updateReady && safeToReload()) { location.reload(); return; }
    if (b.dataset.navGroup) {
      payGroupOpen = !payGroupOpen; try { localStorage.setItem('hr-nav-pay', payGroupOpen ? 'open' : 'closed'); } catch { /* preference only */ }
      b.closest('.nav-group').classList.toggle('open', payGroupOpen); b.setAttribute('aria-expanded', String(payGroupOpen)); return;
    }
    if (b.hasAttribute('data-open-drawer')) { mobileDrawer = !document.querySelector('.shell').classList.contains('drawer-open'); document.querySelector('.shell').classList.toggle('drawer-open', mobileDrawer); b.setAttribute('aria-expanded', String(mobileDrawer)); if (mobileDrawer) document.querySelector('.sidebar .nav button')?.focus(); return; }
    if (b.hasAttribute('data-toggle-sidebar')) { sidebarCollapsed = !sidebarCollapsed; try { localStorage.setItem('hr-sidebar', sidebarCollapsed ? 'collapsed' : 'open'); } catch { /* preference only */ } document.querySelector('.shell')?.classList.toggle('collapsed', sidebarCollapsed); b.setAttribute('aria-expanded', String(!sidebarCollapsed)); return; }
    if (b.hasAttribute('data-bell')) {
      const menu = document.querySelector('[data-bell-menu]');
      // Fresh list on every open: resolved / approved items are gone at once.
      if (menu.classList.contains('hidden')) await loadBell();
      menu.innerHTML = bellItems.length ? bellItems.map((item, i) => `<button role="menuitem" data-bell-item="${i}" title="Open"><span class="bell-go" aria-hidden="true">›</span>${esc(item.text)}<small class="bell-date">${esc(item.date || `As of ${new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' })}`)}</small></button>`).join('') : '<p class="muted">Nothing needs your attention.</p>';
      menu.classList.toggle('hidden'); if (!menu.classList.contains('hidden')) markBellSeen(); return;
    }
    // A bell item opens the page (and tab) where it is handled, at the top, and closes the bell.
    if (b.dataset.bellItem) { const item = bellItems[Number(b.dataset.bellItem)]; document.querySelector('[data-bell-menu]')?.classList.add('hidden'); if (item.nav === 'employee201') { await goTo({ page: 'employee201', id: item.id, tab: item.tab || 'requirements' }); showReviewButtons(); return; } if (item.nav === 'leave') subtab = 'requests'; if (item.nav === 'explanations') explanationFocus = item.focus ? { focus: item.focus, dates: item.dates || [] } : null; if (item.nav === 'requests') requestToOpen = (item.text.match(/AR-\d{4}-\d{4}/) || [''])[0]; location.hash = `#/${item.nav === 'explanations' || item.nav === 'requests' ? 'attendance' : item.nav}`; await goTo({ page: item.nav, docs: item.filter, id: item.id }); window.scrollTo({ top: 0 }); return; }
    await portal.click(b, employeeData, liveData);
    if (b.hasAttribute('data-close')) { dialog.close(); return; }
    if (b.dataset.nav && updateReady && safeToReload()) { location.hash = `#/${b.dataset.nav}`; location.reload(); return; }
    if (b.dataset.nav) { page = b.dataset.nav; filter = ''; mobileDrawer = false; render(); }
    if (b.dataset.contribMonth) { contributionsUi.setMonth(b.dataset.contribMonth); page = 'contributions'; render(); return; }
    // Employee name buttons (Live attendance, Daily records, anniversaries) open the current 201 profile; the older
    // attendance / leave / pay view stays reachable from it ('Attendance, leave & pay').
    if (b.dataset.profile) { await goTo({ page: 'employee201', id: b.dataset.profile }); }
    if (b.dataset.tab) { subtab = b.dataset.tab; filter = ''; render(); }
    if (b.hasAttribute('data-attendance-import')) { attendanceImport.open(); return; }
    if (b.dataset.attendanceView) { attendanceView = b.dataset.attendanceView; render(); }
    if (b.dataset.amMonth) { attendanceMonth = b.dataset.amMonth; render(); }
    if (b.dataset.amDay) { recordsDate = b.dataset.amDay; attendanceView = 'records'; render(); }
    if (b.dataset.add) edit(b.dataset.add);
    if (b.dataset.edit) edit(b.dataset.edit, b.dataset.id);
    if (b.dataset.holYear) { holidayYear = b.dataset.holYear; render(); return; }
    if (b.hasAttribute('data-hol-add-year')) { const r = await api('/holidays/add-year', {}); await refresh(); holidayYear = String(r.year); render(); toast(`${r.year} holidays added (${r.added} dates). Add Eid'l Fitr and Eid'l Adha when proclaimed.`); return; }
    if (b.hasAttribute('data-runs-all')) { showAllRuns = !showAllRuns; render(); return; }
    if (b.dataset.recordsDay) { recordsDate = b.dataset.recordsDay; render(); return; }
    if (b.dataset.confirmRun) {
      const note = window.prompt('Confirm the salary payment.\n\nHow was it confirmed? (e.g. bank statement of Dec 8, batch 0123)');
      if (!note || note.trim().length < 3) return;
      try { await api(`/runs/${b.dataset.confirmRun}/confirm`, { date: today(), note: note.trim() }); await refresh(); render(); toast('Payment confirmed.'); } catch (error) { toast(error.message); }
      return;
    }
    if (b.dataset.releaseRun) {
      const run = state.runs.find(r => r.id === b.dataset.releaseRun);
      const reference = window.prompt(`Record the salary release for ${run?.start} to ${run?.end} (${run?.rows.length} employees).\n\nPayment reference (bank batch / transfer number):`);
      if (!reference || reference.trim().length < 2) return;
      const sent = await api(`/runs/${b.dataset.releaseRun}/release`, { reference: reference.trim(), date: today() }); await refresh(); render(); toast(`Salary release recorded. Payslips are now in ${sent.employees} employees' accounts; each was notified.`); return;
    }
    if (b.dataset.run) { currentRun = await api(`/runs/${b.dataset.run}`); page = 'payroll'; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); document.querySelector('.content')?.scrollTo?.({ top: 0, behavior: 'smooth' }); }
    if (b.dataset.salary && b.dataset.component === 'basic' && currentRun && b.closest('.payroll-computation')) { basicPayDialog(b.dataset.salary); return; }
    if (b.dataset.salary && ['gross', 'net'].includes(b.dataset.component) && currentRun && b.closest('.payroll-computation')) { netPayDialog(b.dataset.salary, b.dataset.component); return; }
    if (b.dataset.salary && b.dataset.component && currentRun) { breakdown.open(currentRun, currentRun.rows.find(x => x.employeeId === b.dataset.salary), b.dataset.component); return; }
    if (b.dataset.salary) await showSalary(b.dataset.salary, b.dataset.component);
    if (b.dataset.payrollEmployee) await showSalary(b.dataset.payrollEmployee);
    if (b.dataset.payslipPreview) await previewPayslip(b.dataset.payslipPreview);
    if (b.dataset.computationContrib) { const id = b.dataset.computationContrib; await contributionEditor.open(id, { onChanged: computationContext ? () => reopenComputation() : () => showSalary(id) }); return; }
    if (b.dataset.manualEntry) { manualEntryDialog(b.dataset.manualEntry); return; }
    if (b.dataset.computationDeduction) { edit('deductions', null, { employeeId: b.dataset.computationDeduction, startDate: currentRun.start }); return; }
    if (b.dataset.computationAdd) edit('adjustments', null, { employeeId: b.dataset.computationAdd, date: currentRun.end, approved: true });
    if (b.hasAttribute('data-account')) await account();
    if (b.hasAttribute('data-my-account')) await myAccount();
    if (b.hasAttribute('data-signout')) await signOut();
    if (b.dataset.reverseRun) {
      const reason = window.prompt('Reason for reversing this posted payroll (kept in the audit trail):'); if (!reason) return;
      currentRun = await api(`/runs/${b.dataset.reverseRun}/reverse`, { reason }); await refresh(); render(); toast('Payroll reversed. Loan balances restored; the cutoff can be corrected and posted again.'); return;
    }
    if (b.dataset.leaveBalance) { leaveBalanceDialog(b.dataset.leaveBalance, b.dataset.leaveTypes ? b.dataset.leaveTypes.split(',') : null); return; }
    if (b.dataset.leaveDecision) {
      const decision = b.dataset.leaveDecision;
      const remarks = decision === 'approve' ? window.prompt('Approve this leave. Remarks for the employee (optional):', '') : window.prompt(decision === 'reject' ? 'Reason for rejecting (the employee will see this):' : 'Reason for cancelling this approved leave (credits will be restored):', '');
      if (remarks === null) return;
      await api(`/leaves/${b.dataset.id}/decision`, { decision, remarks });
      await refresh(); render(); toast({ approve: 'Leave approved. Credits and payroll are updated.', reject: 'Leave rejected. The employee has been notified.', cancel: 'Leave cancelled and credits restored.' }[decision]); return;
    }
    if (b.dataset.leaveDetail) { leaveDetailDialog(b.dataset.leaveDetail); return; }
    if (b.dataset.proofRequest) { askForLeaveProof(b.dataset.proofRequest); return; }
    if (b.dataset.proofReview) {
      const decision = b.dataset.decision;
      const note = decision === 'rejected' ? window.prompt('Why is this proof not accepted? The employee will see this message.') : '';
      if (note === null) return;
      await api(`/leaves/${b.dataset.proofReview}/proof-review`, { decision, note: note || '' });
      await refresh(); render(); if (dialog.open) leaveDetailDialog(b.dataset.proofReview);
      toast(decision === 'verified' ? 'Proof confirmed. You can now approve the leave.' : 'The employee was asked for a new proof.');
    }
    if (b.hasAttribute('data-copy') && currentRun) {
      const rows = [['Employee ID', 'Employee Name', 'Monthly Salary', 'Working Days', 'Month Working Days', 'Days Present', 'Holiday Days', 'Days Credited', 'Late Minutes Not Offset', 'Leave Days / Notes', 'Basic Pay', 'Overtime', 'Holiday Pay', 'Adjustment', '13th Month Pay', 'Gross', 'Deductions', 'Net Salary', 'Loan Balance', 'Loan Date', 'Loan Terms'], ...currentRun.rows.map(r => [r.employeeId, r.employeeName, r.monthlySalary, r.workingDays, r.monthWorkingDays ?? '', r.regularDays ?? r.daysPresent, r.holidayPay ? r.holidayDays ?? 0 : 0, r.creditedDays ?? r.daysPresent, r.lateMinutesUnoffset ?? 0, `${r.leaveDays}: ${r.leaveNotes.join('; ')}`, Math.round((r.earnings.basic - Math.max(0, Math.min(r.holidayPay || 0, r.earnings.basic))) * 100) / 100, ['regularOT', 'restOT', 'specialOT', 'regularHolidayOT', 'otherOT', 'nsd', 'restDay'].reduce((t, k) => t + (r.earnings[k] || 0), 0), Math.max(0, Math.min(r.holidayPay || 0, r.earnings.basic)) + ['specialHoliday', 'regularHoliday', 'otherHoliday'].reduce((t, k) => t + (r.earnings[k] || 0), 0), r.earnings.additional + r.earnings.allowance, r.earnings.thirteenth, r.gross, r.totalDeductions, r.net, r.loanBalance, r.loanDeductions.map(l => l.startDate).join('; '), r.loanDeductions.map(l => `${l.remainingTerms}/${l.terms}`).join('; ')])];
      // Prefix formula-like strings when copying into spreadsheet applications.
      const safe = v => typeof v === 'string' ? (/^[=+@\-\t\r]/.test(v) ? `'${v}` : v).replace(/[\t\r\n]/g, ' ') : v;
      await navigator.clipboard.writeText(rows.map(row => row.map(safe).join('\t')).join('\n')); toast('Payroll summary copied with employee IDs.');
    }
    if (b.hasAttribute('data-post')) {
      const run = currentRun;
      // Items still to fix are shown here (not as a list on the page); the payroll cannot be finalized until they are resolved.
      if (run.blockers?.length) { openDialog(`${run.blockers.length} item${run.blockers.length === 1 ? '' : 's'} to resolve first`, `<div class="dialog-body"><p class="sub">Fix these before finalizing ${esc(run.start)} — ${esc(run.end)}, then click Generate payroll again.</p><ul class="blocker-list">${run.blockers.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`, '<div class="dialog-foot"><button class="primary" data-close>OK</button></div>'); return; }
      const heldRows = run.rows.filter(r => r.held), postRows = run.rows.filter(r => !r.held), postNet = Math.round(postRows.reduce((s, r) => s + r.net, 0) * 100) / 100;
      if (!postRows.length && heldRows.length) { openDialog('Attendance items need HR decisions', `<div class="dialog-body"><p>Every employee in this payroll has attendance items waiting for a payroll decision. Record the decisions in <strong>Attendance for HR review</strong> on this page, then finalize.</p></div>`, '<div class="dialog-foot"><button class="primary" data-close>OK</button></div>'); return; }
      openDialog('Finalize payroll', `<div class="dialog-body"><p>Finalize payroll for <strong>${run.start} — ${run.end}</strong>?</p><p>${postRows.length} employees · Net payroll <strong>${money(postNet)}</strong></p>${heldRows.length ? `<p class="notice">Held for HR review (not finalized now): ${heldRows.map(r => `<strong>${esc(r.employeeName)}</strong> (${r.reviewItems.length})`).join(', ')}. They are finalized later for the same cutoff, once each item has a payroll decision.</p>` : ''}<p>Payslips will appear in employee accounts on salary day, <strong>${esc(payDateFor(run.start, run.end))}</strong>.</p><p class="sub">Once final, this payroll can no longer be edited: amounts, attendance and adjustments for this cutoff are locked, loan balances are updated, and payslips are released. The date, time and your name are recorded in the payroll history. Corrections afterwards go through an adjustment in a later cutoff.</p></div>`, '<div class="dialog-foot"><button data-close>Continue reviewing</button><button class="primary" id="confirm-post">Post payroll</button></div>');
      dialog.querySelector('#confirm-post').onclick = async event => {
        event.target.disabled = true;
        try { currentRun = await api('/payroll/post', { start: run.start, end: run.end, pay13th: run.pay13th, fingerprint: run.fingerprint, ...(run.employeeIds ? { employeeIds: run.employeeIds } : {}) }); await refresh(); dialog.close(); render(); openDialog('Payroll finalized', `<div class="dialog-body confirm-box"><p class="confirm-icon" aria-hidden="true">🔒</p><p>Payroll for <strong>${esc(currentRun.start)} — ${esc(currentRun.end)}</strong> is final.<br>Finalized on ${esc(new Date(currentRun.postedAt).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }))} by ${esc(who(currentRun.postedBy))}. It can no longer be edited.</p></div>`, '<div class="dialog-foot"><button class="primary" data-close>OK</button></div>'); }
        catch (e) {
          // Errors show inside this dialog (a toast would sit behind it). Changed records: recalculate and ask again.
          let message = e.message;
          if (/Records changed after preview/i.test(message)) {
            try { currentRun = await api('/payroll/preview', { start: run.start, end: run.end, pay13th: run.pay13th, ...(run.employeeIds ? { employeeIds: run.employeeIds } : {}) }); render(); message = `Records changed since this payroll was generated, so it was recalculated. Net payroll is now ${money(currentRun.totals.net)}${currentRun.blockers.length ? ` and ${currentRun.blockers.length} item(s) must be resolved first` : ''}. Close this window, review, then click Finalize payroll again.`; }
            catch (again) { message = again.message; }
          }
          const box = dialog.querySelector('[data-post-error]') || Object.assign(document.createElement('p'), { className: 'form-error' });
          box.setAttribute('data-post-error', ''); box.setAttribute('role', 'alert'); box.textContent = message;
          dialog.querySelector('.dialog-body')?.append(box);
          event.target.disabled = /recalculated/.test(message);
        }
      };
    }
  } catch (e) { toast(e.message); }
});
// Semi-monthly cutoffs: choosing a start date fills the matching end (1st → 15th, 16th → last day of the month),
// so a payroll is never run over a whole month by mistake (manual entries are saved per cutoff).
document.addEventListener('change', event => {
  if (event.target.name === 'cutoffPick' && event.target.closest('#cutoff-form')) { const [start, end] = event.target.value.split('|'), f = event.target.closest('form'); f.elements.start.value = start; f.elements.end.value = end; return; }
  const input = event.target; if (input.name !== 'start' || !input.closest('#cutoff-form') || !input.value) return;
  const [y, m, d] = input.value.split('-').map(Number), end = input.closest('form').elements.end;
  const startDay = d <= 15 ? 1 : 16, last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  input.value = `${y}-${String(m).padStart(2, '0')}-${String(startDay).padStart(2, '0')}`;
  end.value = `${y}-${String(m).padStart(2, '0')}-${String(startDay === 1 ? 15 : last).padStart(2, '0')}`;
});
document.addEventListener('submit', async event => {
  if (event.target.id !== 'cutoff-form') return;
  event.preventDefault(); const form = event.target, button = form.querySelector('button'); button.disabled = true;
  payrollEmployee = form.elements.employee.value; computationContext = null;
  // A cutoff that is already finalized opens as it was posted (read-only), not as a new draft to edit.
  const start = form.elements.start.value, end = form.elements.end.value;
  const ids = scopeIds(payrollEmployee);
  if (ids && !ids.length) { toast('No employees in that company are on payroll yet.'); button.disabled = false; return; }
  const posted = state.runs.find(r => r.status === 'posted' && r.start === start && r.end === end && (!ids || r.rows.some(row => ids.includes(row.employeeId))));
  if (posted) { currentRun = posted; render(); toast(`${start} — ${end} is already finalized. It is shown as posted and can no longer be edited.`); return; }
  try { currentRun = await api('/payroll/preview', { start, end, pay13th: form.elements.pay13th.value === 'true', ...(ids ? { employeeIds: ids } : {}) }); render(); }
  catch (e) { toast(e.message); button.disabled = false; }
});
document.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  const position = event.target.selectionStart; filter = event.target.value; render(); const node = document.querySelector('#search'); node.focus(); node.setSelectionRange(position, position);
});
try { auth = await api('/session'); if (auth.user && /^#reset=[a-f0-9]{64}$/.test(location.hash)) { try { await api('/logout', {}); } catch { /* already signed out */ } auth = await api('/session'); } if (auth.user) await refresh(); if (auth.user && auth.user.role !== 'employee' && readRoute()) await applyRoute(); else render(); }   // employees have no page addresses: always draw their workspace
catch (e) { app.innerHTML = `<div class="loading"><h1>Unable to connect</h1><p>${esc(e.message)}</p><p>Check that the HR service is running, then reload this page.</p></div>`; }
document.addEventListener('input', event => {
  if (!event.target.matches('[data-contribution-salary]')) return;
  const panel = event.target.closest('[data-contribution-rule]'), rule = state.rules.find(r => r.id === panel.dataset.contributionRule);
  panel.querySelector('[data-contribution-result]').innerHTML = event.target.value === '' ? '' : renderCalculation(rule, Number(event.target.value), { table });
});
// Leave requests: search and status hide rows in place.
function filterLeaves() {
  const box = document.querySelector('.lm-panel'); if (!box) return;
  const val = k => box.querySelector(`[data-lm-${k}]`)?.value || '';
  const q = val('search').trim().toLowerCase(), emp = val('emp'), type = val('type'), from = val('from'), to = val('to');
  let shown = 0;
  // A date filter keeps applications whose leave overlaps the chosen range.
  for (const r of box.querySelectorAll('[data-lm-row]')) { const ok = (!q || r.dataset.lmName.includes(q)) && (!emp || r.dataset.lmEmp === emp) && (!type || r.dataset.lmType === type) && (!from || r.dataset.lmEnd >= from) && (!to || r.dataset.lmStart <= to); r.hidden = !ok; if (ok) shown++; }
  box.querySelector('[data-lm-count]').textContent = `${shown} application${shown === 1 ? '' : 's'}`;
}
document.addEventListener('input', event => { if (event.target.matches?.('[data-lm-search]')) filterLeaves(); });
document.addEventListener('change', event => { if (event.target.matches?.('[data-lm-emp], [data-lm-type], [data-lm-from], [data-lm-to]')) filterLeaves(); });
// Daily attendance records: search, status and tabs hide rows in place.
function filterDaily() {
  const box = document.querySelector('.dr'); if (!box) return;
  const q = box.querySelector('[data-dr-search]').value.trim().toLowerCase(), st = box.querySelector('[data-dr-status]').value, tabSel = box.querySelector('[data-dr-tab].active')?.dataset.drTab || 'all';
  for (const r of box.querySelectorAll('[data-dr-row]')) r.hidden = !((!q || r.dataset.drName.includes(q)) && (!st || r.dataset.drStatus === st) && (tabSel === 'all' || r.dataset.drRecorded === tabSel));
}
document.addEventListener('input', event => { if (event.target.matches?.('[data-dr-search]')) filterDaily(); });
document.addEventListener('change', event => { if (event.target.matches?.('[data-att-company]')) { attCompany = event.target.value; render(); } });
document.addEventListener('change', event => { if (event.target.matches?.('[data-runs-company]')) { runsCompany = event.target.value; render(); } });
document.addEventListener('change', event => { if (event.target.matches?.('[data-bal-company]')) { balCompany = event.target.value; render(); } else if (event.target.matches?.('[data-bal-status]')) { balStatus = event.target.value; render(); } });
document.addEventListener('click', event => { const b = event.target.closest?.('[data-dr-tab]'); if (!b) return; b.parentElement.querySelectorAll('[data-dr-tab]').forEach(x => x.classList.toggle('active', x === b)); filterDaily(); });
document.addEventListener('change', event => { if (event.target.id === 'employee-status-filter') { employeeStatusFilter = event.target.value; render(); } if (event.target.matches?.('[data-dr-status]')) filterDaily(); if (event.target.id === 'records-date' && event.target.value) { recordsDate = event.target.value; render(); } if (event.target.id === 'hol-year') { const y = event.target.value.trim(); if (!/^\d{4}$/.test(y)) { toast('Type the year as YYYY, e.g. 2028.'); return; } const show = () => { holidayYear = y; render(); }; if (canEdit('holidays') && !state.holidays.some(h => h.date.startsWith(`${y}-`))) api('/holidays/year', { year: y }).then(async r => { await refresh(); show(); if (r.added) toast(`${y} holidays added (${r.added} dates). Add Eid'l Fitr and Eid'l Adha when proclaimed.`); }).catch(e => toast(e.message)); else show(); } });
setupInstall();
// Show / hide password: every password box gets an eye button (sign-in, account and first-time password forms).
const EYE_OPEN = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
const EYE_OFF = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.4 0 10 7 10 7a17.7 17.7 0 0 1-3.2 4.2M6.6 6.6C3.9 8.4 2 12 2 12s3.6 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
const enhancePasswords = root => root.querySelectorAll?.('input[type="password"]:not([data-eye])').forEach(input => {
  input.dataset.eye = '1';
  const wrap = document.createElement('span'); wrap.className = 'pw-wrap';
  input.parentNode.insertBefore(wrap, input); wrap.append(input);
  const eye = document.createElement('button');
  eye.type = 'button'; eye.className = 'pw-eye'; eye.innerHTML = EYE_OPEN; eye.setAttribute('aria-label', 'Show password'); eye.title = 'Show password';
  eye.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password'; eye.innerHTML = show ? EYE_OFF : EYE_OPEN;
    eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); eye.title = show ? 'Hide password' : 'Show password';
    input.focus();
  });
  wrap.append(eye);
});
enhancePasswords(document);
new MutationObserver(changes => { for (const c of changes) for (const n of c.addedNodes) if (n.nodeType === 1) enhancePasswords(n.matches?.('input[type="password"]') ? n.parentNode : n); }).observe(document.body, { childList: true, subtree: true });
// Back from linking Feishu in Account & security (the callback page lands on #feishu-linked).
if (location.hash === '#feishu-linked') { history.replaceState(null, '', location.pathname); setTimeout(() => toast('Feishu account linked. Next time, tap “Sign in with Feishu” on the sign-in page.'), 1200); }
