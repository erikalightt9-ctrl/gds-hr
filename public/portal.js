import { messagesButton } from './messages.js';
import { noticeDetail } from './notice-detail.js';
import { bindReasonPickers, readReason, passkeyCreate, passkeySupported, screenLockHere, mountFeishuLink } from './hr-common.js';
const componentNames = { basic: 'Basic salary', holidayPay: 'Holiday pay', leavePay: 'Leave pay', regularOT: 'Regular overtime', restDay: 'Rest day pay', restOT: 'Rest day overtime', nsd: 'Night shift differential', specialHoliday: 'Special holiday pay', specialOT: 'Special holiday overtime', regularHoliday: 'Regular / double holiday pay', regularHolidayOT: 'Holiday overtime', otherHoliday: 'Other holiday pay', otherOT: 'Other holiday overtime', allowance: 'Allowances', additional: 'Additional pay', thirteenth: '13th month pay', late: 'Late deduction', undertime: 'Undertime', absence: 'Unpaid leave / absence', tax: 'Withholding tax', loans: 'Loan deductions', other: 'Other authorized deductions', SSS: 'SSS', PhilHealth: 'PhilHealth', 'Pag-IBIG': 'Pag-IBIG' };
// Common reasons for an attendance explanation (late, undertime, missed clock-in/out). "Other" lets the employee type one.
const EXPLANATION_REASONS = ['Traffic / transportation delay', 'Medical / health reason', 'Family emergency', 'Official business / client meeting', 'Work from home / field work', 'Forgot to time in or time out', 'System or device problem (GPS / app / internet)', 'Weather / natural calamity', 'Approved schedule change'];
// Icons of the explanation review window (Dec 3, 2026 design).
const ERV_ICON = {
  "head":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"erv-head-ico\"><rect x=\"3\" y=\"4\" width=\"15\" height=\"14\" rx=\"2\"/><path d=\"M3 9h15M7 2v4M14 2v4M6.5 12.5h2M10.5 12.5h2M6.5 15h2\"/><circle cx=\"17.5\" cy=\"17.5\" r=\"4.5\" fill=\"#14306e\"/><path d=\"M17.5 15.5v2l1.5 1\"/></svg>",
  "person":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"erv-avatar\"><circle cx=\"12\" cy=\"8\" r=\"4\"/><path d=\"M4 21c1-4.5 4.5-6.5 8-6.5s7 2 8 6.5\"/></svg>",
  "clock":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 7v5l3 2\"/></svg>",
  "quote":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"erv-q\"><path d=\"M10 7H6a2 2 0 0 0-2 2v3h5v5H4M20 7h-4a2 2 0 0 0-2 2v3h5v5h-5\"/></svg>",
  "cal":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"16\" rx=\"2\"/><path d=\"M3 10h18M8 3v4M16 3v4M7 14h2M11 14h2M15 14h2M7 17h2M11 17h2\"/></svg>",
  "out":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h8M10 12h11M17 8l4 4-4 4\"/></svg>",
  "glass":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M6 3h12M6 21h12M7 3c0 4 5 5 5 9M17 3c0 4-5 5-5 9M7 21c0-4 5-5 5-9M17 21c0-4-5-5-5-9\"/><path d=\"M9.5 19h5\"/></svg>",
  "bag":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><rect x=\"3\" y=\"7\" width=\"18\" height=\"13\" rx=\"2\"/><path d=\"M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18M12 12v2\"/></svg>",
  "scale":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M12 3v18M5 21h14M5 7h14M8 7l-3 7a3 3 0 0 0 6 0zM16 7l-3 7a3 3 0 0 0 6 0z\"/></svg>",
  "check":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\" class=\"erv-sel-ico\"><circle cx=\"12\" cy=\"12\" r=\"10\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M7.5 12.5l3 3 6-6\" stroke=\"#fff\"/></svg>",
  "minus":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><circle cx=\"12\" cy=\"12\" r=\"10\" fill=\"currentColor\" stroke=\"none\"/><path d=\"M7 12h10\" stroke=\"#fff\"/></svg>",
  "pen":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 20h4L19 9l-4-4L4 16zM14 6l4 4\"/></svg>",
  "undo":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M4 5v5h5\"/><path d=\"M5 10a8 8 0 1 1 2 6\"/></svg>",
  "tick":"<svg viewBox=\"0 0 24 24\" aria-hidden=\"true\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" stroke-linecap=\"round\" stroke-linejoin=\"round\"><path d=\"M5 12.5l4.5 4.5L19 7.5\"/></svg>"
};
// Employee menu order: me first, then time, pay and company items.
// Employee menu icons (outline).
const MENU_ICON = {
  benefits: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/>',
  dashboard: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6h-6v6H5a1 1 0 0 1-1-1Z"/>',
  profile201: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  files201: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  attendance: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  overtime201: '<circle cx="12" cy="13.5" r="7"/><path d="M12 10v3.5l2.5 1.5M10 3h4M12 3v3.5"/>',
  leave: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>',
  payslips: '<path d="M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  loans201: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18M7 15h4"/>',
  cases: '<path d="M12 3v18M5 7h14M7 7l-3 7a3 3 0 0 0 6 0zM17 7l-3 7a3 3 0 0 0 6 0zM8 21h8"/>',
  memos: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  trainings: '<path d="m2 9 10-5 10 5-10 5Z"/><path d="M6 11v5c0 1.7 2.7 3 6 3s6-1.3 6-3v-5"/>',
  account: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6Z"/>',
  signout: '<path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/>',
};
const menuIcon = id => `<svg class="em-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${MENU_ICON[id] || MENU_ICON.memos}</svg>`;
// My dashboard is opened by tapping the name in the menu header (Nov 24, 2026), so it is not listed.
const MENU_GROUPS = [['', ['profile201']], ['Time &amp; attendance', ['attendance', 'overtime201', 'leave']], ['Pay', ['payslips', 'loans201', 'benefits']], ['Company', ['memos', 'trainings']]];
export function createPortal(ctx) {
  const { api, esc, money, toast, openDialog, dialog, refresh, render, app, today } = ctx;
  const table = (headers, rows, empty = 'Nothing to show yet.') => ctx.table(headers, rows, empty);
  let attendanceView = 'history', calMonth = '', calDay = '', lvMonth = '', lvDay = '';
  // Home screen paging on phones (Nov 25, 2026): after the finger lifts and scrolling stops between the first and second
  // screen, the page glides to the screen the scroll was heading for (second screen lined up exactly at the top). It never
  // pulls while the finger is down, and below the second screen the page scrolls freely.
  let pagingReady = false;
  function setupHomePaging() {
    if (pagingReady) return; pagingReady = true;
    let touching = false, startY = 0, timer = null, gliding = false;
    const page2 = () => { const el = app.querySelector('.clock-block'); return el && matchMedia('(max-width: 900px)').matches ? Math.round(el.getBoundingClientRect().top + window.scrollY) : null; };
    const settle = () => {
      const top = page2(); if (top === null || touching || gliding) return;
      const y = window.scrollY; if (y <= 2 || Math.abs(y - top) <= 2 || y > top + window.innerHeight * 0.6) return;
      const down = y > startY, target = y > top ? top : down ? (y > 24 ? top : 0) : (y < top - 24 ? 0 : top);
      // Own ease-out glide (350 ms): browser smooth scrolling is not reliable on every phone.
      gliding = true; const from = y, t0 = performance.now();
      const step = now => { const k = Math.min(1, (now - t0) / 350), e = 1 - Math.pow(1 - k, 3); window.scrollTo(0, Math.round(from + (target - from) * e)); if (k < 1 && !touching) requestAnimationFrame(step); else setTimeout(() => { gliding = false; startY = window.scrollY; }, 80); };
      requestAnimationFrame(step);
    };
    const later = () => { clearTimeout(timer); timer = setTimeout(settle, 140); };
    window.addEventListener('touchstart', () => { touching = true; startY = window.scrollY; clearTimeout(timer); }, { passive: true });
    window.addEventListener('touchend', () => { touching = false; later(); }, { passive: true });
    window.addEventListener('scroll', () => { if (!touching && !gliding) later(); }, { passive: true });
  }
  let explanationList = [];
  let tab = 'dashboard', currentPayslip = null, dirty = false, liveFilter = 'All', pendingClock = null, historyOverride = null, historyEnd = false;
  let clockTimer;
  const clockTime = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true });
  const clockDate = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });
  function updateClock() {
    const clock = app.querySelector('[data-ph-clock]');
    if (!clock) { clearInterval(clockTimer); clockTimer = null; return; }
    const now = new Date();
    clock.dateTime = now.toISOString(); clock.textContent = clockTime.format(now);
    app.querySelector('[data-ph-date]').textContent = clockDate.format(now);
    const greet = app.querySelector('[data-ph-greet]');
    if (greet) { const h = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', hour: 'numeric', hour12: false }).format(now)) % 24; greet.textContent = h < 12 ? '☀️ Good Morning' : h < 18 ? '🌤️ Good Afternoon' : '🌙 Good Evening'; }
  }
  const stamp = date => date ? new Date(date).toLocaleString('en-PH', { timeZone: 'Asia/Manila' }) : '—';
  const field = (key, label, type = 'text', value = '', extra = '') => `<label class="field">${label}<input name="${key}" type="${type}" value="${esc(value)}" ${extra}></label>`;
  const card = (label, value) => `<div class="card"><div class="card-label">${label}</div><div class="card-value">${esc(value)}</div></div>`;
  // Notification bell: the count shows updates since the employee last opened it (remembered on this device only).
  const SEEN_KEY = id => `gds-hr-notifications-seen:${id}`;
  const lastSeen = id => { try { return localStorage.getItem(SEEN_KEY(id)) || ''; } catch { return ''; } };
  const markSeen = (id, at) => { try { localStorage.setItem(SEEN_KEY(id), at); } catch { /* storage unavailable: the count simply stays */ } };
  const bell = (data) => {
    const list = data.notifications || [], seen = lastSeen(data.employee.id), unread = list.filter(n => n.at > seen).length;
    return `<span class="bell-wrap employee-bell"><button class="icon-button portal-bell tb-btn tb-bell" data-portal-bell aria-label="Notifications${unread ? ` (${unread} new)` : ''}" aria-haspopup="true" aria-expanded="false"><svg class="tb-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20a2 2 0 0 0 4 0"/><path d="M12 3v2"/></svg>${unread ? `<span class="bell-count">${unread > 9 ? '9+' : unread}</span>` : ''}</button><div class="bell-menu hidden" data-portal-bell-menu role="menu"><strong class="bell-title">Notifications</strong><ul class="portal-notifications">${list.slice(0, 20).map((n, i) => `<li class="${n.at > seen ? 'unread' : ''}"><button type="button" class="notice-item" data-notice="${i}">${esc(n.message)}<small>${stamp(n.at)}</small></button></li>`).join('') || '<li>No notifications yet.</li>'}</ul></div></span>`;
  };
  // A confirmation that stays until the employee taps OK (toasts are easy to miss on a phone).
  // One notification opened from the bell: the full message, when it arrived, the record behind it and a link to it.
  const showNotice = (notice, data) => {
    const d = noticeDetail(notice, data);
    const rows = d.rows.map(([label, value]) => `<div class="notice-row"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`).join('');
    openDialog(`${d.icon} ${d.title}`, `<div class="dialog-body notice-detail"><p class="notice-message">${esc(notice.message)}</p><p class="notice-when">Received ${esc(stamp(notice.at))}</p>${rows ? `<div class="notice-rows">${rows}</div>` : ''}</div>`,
      `<div class="dialog-foot"><button type="button" data-close>Close</button>${d.tab ? `<button type="button" class="primary" data-portal-tab="${esc(d.tab)}" data-close>Open ${esc(d.tabLabel)} →</button>` : ''}</div>`);
  };
  const confirmBox = (title, message) => openDialog(title, `<div class="dialog-body confirm-box"><p class="confirm-icon" aria-hidden="true">✅</p><p>${message}</p></div>`, '<div class="dialog-foot"><button class="primary" data-close>OK</button></div>');
  const attachmentSelect = data => `<label class="field">Supporting document<select name="documentId"><option value="">None</option>${data.documents.filter(d => d.status === 'Active').map(d => `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')}</select></label>`;
  // My attendance calendar: one month, each day coloured by its status; clicking a day shows the details below.
  function calendar(data) {
    const now = today(), month = calMonth || now.slice(0, 7), [y, m] = month.split('-').map(Number), last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const cal = data.calendar || { restDays: [0], grace: 15, holidays: [] }, mins = hm => { const [h, mm] = String(hm || '').split(':').map(Number); return Number.isFinite(h) ? h * 60 + (mm || 0) : null; };
    const typeName = id => data.balances?.find(b => b.typeId === id)?.name || id;
    const dayInfo = d => {
      const a = (data.attendance || []).find(x => x.date === d), leave = (data.leaves || []).find(l => l.status === 'approved' && (l.countedDates || []).includes(d));
      const holiday = cal.holidays.find(h => h.date === d), rest = cal.restDays.includes(new Date(`${d}T00:00:00Z`).getUTCDay());
      const late = a?.status === 'present' && mins(a.timeIn) !== null && mins(a.scheduledIn) !== null ? Math.max(0, mins(a.timeIn) - mins(a.scheduledIn)) : 0;
      const half = leave && (leave.partialDates || []).includes(d);
      let kind = '', label = '';
      if (leave && !half) [kind, label] = ['leave', `On leave · ${typeName(leave.typeId)}`];
      else if (a?.status === 'present') [kind, label] = late >= Math.max(1, cal.grace) ? ['late', `Late · ${late} min`] : ['present', 'Present'];
      else if (a?.status === 'absent') [kind, label] = ['absent', 'Absent'];
      else if (a) [kind, label] = ['off', a.status === 'off' ? 'Off' : a.status.replace(/-/g, ' ')];
      else if (holiday) [kind, label] = ['holiday', holiday.name];
      else if (rest) [kind, label] = ['rest', 'Rest day'];
      else if (d < now) [kind, label] = ['none', 'No record'];
      if (half) label += `${label ? ' · ' : ''}Half-day leave · ${typeName(leave.typeId)}`;
      return { d, a, leave, holiday, kind: kind || (half ? 'leave' : ''), label, late };
    };
    const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), cells = [];
    for (let i = 0; i < first; i++) cells.push('<span class="cal-cell blank"></span>');
    for (let n = 1; n <= last; n++) {
      const d = `${month}-${String(n).padStart(2, '0')}`, x = dayInfo(d);
      cells.push(`<button class="cal-cell ${x.kind ? `k-${x.kind}` : ''}${d === now ? ' today' : ''}${d === calDay ? ' picked' : ''}" data-cal-day="${d}" title="${esc(x.label || '')}"><b>${n}</b>${x.kind && x.kind !== 'rest' ? '<i></i>' : ''}</button>`);
    }
    const pick = calDay && calDay.startsWith(month) ? dayInfo(calDay) : null;
    const nice = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const detail = pick ? `<div class="cal-detail"><strong>${nice(pick.d)}</strong><span class="cal-tag k-${pick.kind || 'none'}">${esc(pick.label || 'Nothing recorded')}</span>${pick.a && pick.a.status === 'present' ? `<dl><div><dt>Time in</dt><dd>${esc(pick.a.timeIn || '—')}</dd></div><div><dt>Time out</dt><dd>${esc(pick.a.timeOut || '—')}${pick.a.endNextDay ? ' (+1 day)' : ''}</dd></div><div><dt>Schedule</dt><dd>${esc(pick.a.scheduledIn || '—')}</dd></div><div><dt>Late</dt><dd>${pick.late ? `${pick.late} min` : '—'}</dd></div></dl>` : ''}${pick.leave ? `<p class="legend">${esc(typeName(pick.leave.typeId))}${pick.leave.reason ? ` · ${esc(pick.leave.reason)}` : ''}</p>` : ''}</div>` : '<p class="legend">Tap a day to see its details.</p>';
    const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const key = [['present', 'Present'], ['late', 'Late'], ['absent', 'Absent'], ['leave', 'Leave'], ['holiday', 'Holiday'], ['none', 'No record']].map(([k, l]) => `<span><i class="k-${k}"></i>${l}</span>`).join('');
    return `<section class="panel cal-panel"><div class="cal-head"><button class="cal-nav" data-cal-nav="-1" aria-label="Previous month">‹</button><h2>${title}</h2><button class="cal-nav" data-cal-nav="1" aria-label="Next month" ${month >= now.slice(0, 7) ? 'disabled' : ''}>›</button></div>
      <div class="cal-grid">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(w => `<span class="cal-wd">${w}</span>`).join('')}${cells.join('')}</div><div class="cal-key">${key}</div>${detail}</section>`;
  }
  // My attendance records: one row per day (date, time in, time out, overtime, location of the time in / out).
  function history(data) {
    const events = historyOverride || data.history, byDay = new Map();
    for (const a of data.attendance || []) if (a.status === 'present') byDay.set(a.date, { date: a.date, timeIn: a.timeIn, timeOut: a.timeOut ? `${a.timeOut}${a.endNextDay ? ' (+1)' : ''}` : '', ot: a.otMinutes || 0 });
    for (const e of events) { const row = byDay.get(e.workDate) || { date: e.workDate, timeIn: '', timeOut: '', ot: 0 }; if (e.kind === 'in') { row.inEvent = row.inEvent || e; row.timeIn = row.timeIn || e.time; } else { row.outEvent = e; row.timeOut = row.timeOut || e.time; } byDay.set(e.workDate, row); }
    const rows = [...byDay.values()].sort((a, b) => b.date.localeCompare(a.date));
    const nice = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const otText = n => (n ? `${Math.floor(n / 60) ? `${Math.floor(n / 60)} h ` : ''}${n % 60 ? `${n % 60} min` : ''}`.trim() : '—');
    // A time from the app opens its GPS location when clicked; biometric / HR times are plain text.
    const time = (value, ev) => (ev && ev.latitude !== null && ev.latitude !== undefined ? `<button class="time-link" data-location="${esc(ev.id)}" title="${esc(ev.place || 'Show location')}">${esc(value || ev.time)}</button>${ev.place ? `<small class="time-place">${esc(ev.atOffice ? 'Office' : ev.place.split(',').slice(0, 2).join(','))}</small>` : ''}` : esc(value || '—'));
    return calendar(data) + `<section class="panel"><div class="panel-head"><h2>My attendance</h2>${downloads('my-attendance')}<span class="legend">Asia/Manila · tap a time to see where it was recorded · overtime is paid only when filed and approved</span></div>${table(['Date', 'Time in', 'Time out', 'OT'], rows.map(r => [nice(r.date), time(r.timeIn, r.inEvent), time(r.timeOut, r.outEvent), otText(r.ot)]))}${events.length >= 200 && !historyEnd ? '<div class="panel-foot"><button data-earlier-history>Load earlier events</button></div>' : ''}</section>${(data.corrections || []).length ? `<section class="panel"><div class="panel-head"><h2>Attendance corrections</h2></div>${table(['Date', 'Reason', 'Corrected by / approver', 'Changes'], data.corrections.map(c => [stamp(c.at), esc(c.reason), `${esc(c.correctedBy)} / ${esc(c.approver)}`, `<details><summary>Original → correction</summary><pre>${esc(JSON.stringify({ original: c.before, correction: c.after }, null, 2))}</pre></details>`]))}</section>` : ''}`;
  }

  // Line icons for the time card buttons (white on red).
  const svg = d => `<svg class="btn-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    in: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M3 4l3 3"/>'),
    out: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l-3 2"/><path d="M21 4l-3 3"/>'),
    away: svg('<circle cx="13" cy="4" r="2"/><path d="M8 21l3-6 3 2v4"/><path d="M6 12l3-4 4 1 3 4h3"/><path d="M11 15l-2-4"/>'),
    leave: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="M9 15l2 2 4-4"/>'),
    overtime: svg(MENU_ICON.overtime201),
  };
  // Credited days to 2 decimals (0.9375 -> 0.94); pay itself is computed at full precision.
  const days2 = n => (n === null || n === undefined ? 'Unavailable' : (Math.round(Number(n) * 100) / 100).toFixed(2));
  function payslipContent(data) {
    const p = currentPayslip;
    return `${(data.upcomingPayslips || []).map(u => `<div class="notice">📅 Your payslip for <strong>${esc(u.start)} → ${esc(u.end)}</strong> will be available on salary day, <strong>${esc(u.payDate)}</strong>.</div>`).join('')}<section class="panel"><div class="panel-head"><h2>My payslips</h2><span class="legend">Released on salary day: the 8th and the 22nd</span></div>${table(['Payroll period', 'Salary day', 'Net salary'], data.payslips.map(p => [`<a class="cutoff-link" href="/api/me/payslips/${esc(p.id)}.pdf?view=1" target="_blank" rel="noopener" title="Open your payslip PDF">${esc(p.start)} → ${esc(p.end)}</a>`, esc(p.payDate || ''), money(p.net)]), 'Your payslips appear here on salary day.')}</section>` + (p ? `<section class="panel"><div class="panel-head"><div><h2>${esc(p.employeeName)}</h2><p>${esc(p.employeeId)} · ${p.start} — ${p.end}</p>${p.leaves ? `<p class="slip-leaves">🌴 Leave: ${esc(p.leaves)}</p>` : ''}</div><a class="button" download href="/api/me/payslips/${esc(p.id)}.pdf">Download PDF</a></div>${p.employer ? `<div class="panel-body"><div class="notice"><strong>Employer contributions paid for you by GDS CAPITAL INC.</strong> (not deducted from your pay): SSS ${money(p.employer.SSS)} · SSS EC ${money(p.employer['SSS EC'])} · PhilHealth ${money(p.employer.PhilHealth)} · Pag-IBIG ${money(p.employer['Pag-IBIG'])} · <strong>Total ${money(p.employerTotal)}</strong></div></div>` : ''}<div class="grid2"><div>${table(['Earnings', 'Amount'], Object.entries(p.earnings).map(([key, value]) => [esc(componentNames[key] || key), money(value)]))}</div><div>${table(['Deductions', 'Amount'], p.deductionItems.map(item => [esc(componentNames[item.label] || item.label), money(item.amount)]))}${table(['Loan (included above)', 'Previous balance', 'Deduction', 'Remaining balance'], p.loans.map(l => [esc(`${l.type}${l.reference ? ` (${l.reference})` : ''}`), l.previousBalance == null ? 'Unavailable' : money(l.previousBalance), money(l.amount), l.remainingBalance == null ? 'Unavailable' : money(l.remainingBalance)]), 'No loan deductions for this period.')}</div></div><div class="cards">${card('Gross salary', money(p.gross))}${card('Total deductions', money(p.totalDeductions))}${card('Net salary', money(p.net))}</div><p>Net salary = ${money(p.gross)} gross − ${money(p.totalDeductions)} deductions = ${money(p.net)}</p><h3>Salary computation</h3><p>Monthly salary: ${money(p.monthlySalary)} · Daily rate: ${money(p.dailyRate)} · Hourly rate: ${money(p.hourlyRate)}</p><p>Scheduled days: ${esc(p.workingDays ?? 'Unavailable')} · Days present: ${esc(p.daysPresent ?? 'Unavailable')} · Days credited: ${days2(p.daysCredited ?? p.creditedDays ?? p.daysPresent)}${p.creditedHours ? ` (${Math.round(p.creditedHours * 100) / 100} h)` : ''} · Leave days: ${esc(p.leaveDays ?? 'Unavailable')}</p>${table(['Date', 'Type', 'Component', 'Calculation / reason', 'Amount'], p.computation.map(t => [esc(t.date || ''), esc(t.side), esc(componentNames[t.component] || t.component), esc(t.formula), money(t.amount)]), 'Calculation detail is unavailable for this historical payslip.')}</section>` : '');
  }
  // Own-records downloads; the server only ever returns the signed-in employee's rows.
  const downloads = key => `<span class="download-links" aria-label="Download"><a class="small download-link" href="/api/reports/${key}.xlsx" download>Excel</a><a class="small download-link" href="/api/reports/${key}.pdf" download>PDF</a></span>`;
  const proofLabels = { required: 'HR asked for a document', submitted: 'Submitted · awaiting HR', verified: '✓ Confirmed by HR', rejected: 'New proof needed' };
  const needsProof = l => ['required', 'rejected'].includes(l.proofStatus) && !['cancelled', 'rejected'].includes(l.status);
  function proofCell(l) {
    if (!l.proofStatus) return '—';
    const view = l.documentReference && /^[\w-]+$/.test(l.documentReference) && l.proofStatus !== 'required' ? ` <a href="/api/me/documents/${esc(l.documentReference)}/content">View</a>` : '';
    const note = ['required', 'rejected'].includes(l.proofStatus) && l.proofNote ? `<small class="proof-note">HR: ${esc(l.proofNote)}</small>` : '';
    const upload = needsProof(l) ? `<form data-leave-proof="${esc(l.id)}" class="proof-form"><input type="file" name="proofFile" accept="application/pdf,image/png,image/jpeg" required aria-label="Proof file for leave ${esc(l.startDate)}"><button class="small primary">Upload proof</button></form>` : '';
    return `<span class="proof-status proof-${esc(l.proofStatus)}">${proofLabels[l.proofStatus] || esc(l.proofStatus)}</span>${view}${note}${upload}`;
  }
  // Uploads a private Leave Supporting document; only the employee and HR can open it.
  async function uploadProof(file) {
    if (!file || !['application/pdf', 'image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PDF, PNG or JPEG up to 5 MB.');
    const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Unable to read the file.')); reader.readAsDataURL(file); });
    return api('/me/documents', { type: 'Leave Supporting', name: file.name, mime: file.type, data, expiry: '', remarks: 'Leave proof' });
  }
  // Leave calendar (Nov 25, 2026): this month's leave by kind (Service incentive / Half day / Vacation / Other leave);
  // pending leave is outlined, rejected and cancelled requests are left off; tapping a date shows its leave details.
  const LV_KINDS = [['sil', 'Service incentive leave'], ['half', 'Half-day leave'], ['vl', 'Vacation leave'], ['other', 'Other leave']];
  function leaveDates(l) {
    if (l.countedDates?.length) return l.countedDates;
    const out = []; for (let d = new Date(`${l.startDate}T00:00:00Z`); d <= new Date(`${l.endDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
    return out;
  }
  function leaveKind(l, date, data) {
    if ((l.partialDates || []).includes(date) || (Number(l.days) > 0 && Number(l.days) < 1)) return 'half';
    const name = data.balances.find(b => b.typeId === l.typeId)?.name || l.typeId || '';
    return /service incentive|\bSIL\b/i.test(name) ? 'sil' : /vacation/i.test(name) ? 'vl' : 'other';
  }
  function leaveCalendar(data) {
    const month = lvMonth || today().slice(0, 7), [y, m] = month.split('-').map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1)), days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = first.getUTCDay();
    const byDate = new Map();
    for (const l of data.leaves.filter(x => ['approved', 'pending'].includes(x.status))) for (const d of leaveDates(l)) if (d.startsWith(month)) byDate.set(d, [...(byDate.get(d) || []), l]);
    const cells = Array.from({ length: lead }, () => '<span class="lv-cal-cell empty"></span>').concat(Array.from({ length: days }, (_, k) => {
      const date = `${month}-${String(k + 1).padStart(2, '0')}`, list = byDate.get(date) || [], kinds = [...new Set(list.map(l => leaveKind(l, date, data)))];
      const pending = list.length && list.every(l => l.status === 'pending');
      return `<button type="button" class="lv-cal-cell${list.length ? ` has lv-${kinds[0]}` : ''}${pending ? ' pending' : ''}${date === lvDay ? ' picked' : ''}${date === today() ? ' today' : ''}" data-lv-day="${date}" aria-label="${date}${list.length ? `, ${list.length} leave` : ''}"><span>${k + 1}</span>${kinds.length > 1 ? `<i class="lv-dots">${kinds.map(x => `<b class="lv-${x}"></b>`).join('')}</i>` : ''}</button>`;
    }));
    const label = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const picked = lvDay && lvDay.startsWith(month) ? byDate.get(lvDay) || [] : null;
    const nice = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const STATUS = { pending: 'Pending', approved: 'Approved' };
    const details = picked === null ? '<p class="lv-cal-hint">Tap a date to see the leave on that day.</p>' : !picked.length ? `<div class="lv-cal-detail"><h4>${esc(nice(lvDay))}</h4><p class="muted">No leave on this date.</p></div>`
      : `<div class="lv-cal-detail"><h4>${esc(nice(lvDay))}</h4>${picked.map(l => { const k = leaveKind(l, lvDay, data); return `<article class="lv-${k}"><div class="lv-cal-detail-head"><strong>${esc(data.balances.find(b => b.typeId === l.typeId)?.name || l.typeId)}</strong><span class="lv-status ${l.status}">${esc(STATUS[l.status] || l.status)}</span></div>
          <dl><div><dt>Dates</dt><dd>${esc(l.startDate === l.endDate ? nice(l.startDate) : `${nice(l.startDate)} – ${nice(l.endDate)}`)}</dd></div><div><dt>Time</dt><dd>${l.startTime || l.endTime ? esc(`${l.startTime || '—'} – ${l.endTime || '—'}`) : 'Whole day'}</dd></div><div><dt>Days</dt><dd>${esc(String(l.days))}</dd></div>${l.reference ? `<div><dt>Reference</dt><dd>${esc(l.reference)}</dd></div>` : ''}</dl>
          <p class="lv-reason"><span>Reason</span>${esc(l.reason || '—')}</p>${l.hrRemarks ? `<p class="lv-reason"><span>HR remarks</span>${esc(l.hrRemarks)}</p>` : ''}</article>`; }).join('')}</div>`;
    return `<div class="lv-cal"><div class="lv-cal-head"><button type="button" class="lv-cal-nav" data-lv-nav="-1" aria-label="Previous month">‹</button><strong>${esc(label)}</strong><button type="button" class="lv-cal-nav" data-lv-nav="1" aria-label="Next month">›</button></div>
      <div class="lv-legend">${LV_KINDS.map(([k, n]) => `<span><b class="lv-${k}"></b>${n}</span>`).join('')}<span><b class="lv-pending-key"></b>Pending</span></div>
      <div class="lv-cal-grid">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => `<span class="lv-cal-wd">${d}</span>`).join('')}${cells.join('')}</div>${details}</div>`;
  }
  function leaveContent(data) {
    return `<section class="lv-card"><form data-employee-leave class="lv-form"><h2 class="lv-title"><span class="lv-title-ico"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/></svg></span>Leave Details</h2><label class="lv-field"><span class="lv-label"><i aria-hidden="true">*</i> Leave Type</span><span class="lv-input"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M8 7v13M16 7v13"/></svg><select name="typeId" required>${data.balances.map(b => { const none = !b.perOccasion && b.remaining <= 0 && b.typeId !== 'unpaid'; return `<option value="${esc(b.typeId)}"${none ? ' disabled' : ''}>${esc(b.name)}${none ? ' · no credits left' : ''}</option>`; }).join('')}</select></span></label>${data.balances.some(b => !b.perOccasion && b.remaining <= 0 && b.typeId !== 'unpaid') ? '<p class="legend lv-nocredit">Leave types with no credits left cannot be filed. Use Unpaid Leave / Absent for those days.</p>' : ''}<div class="lv-row"><label class="lv-field"><span class="lv-label"><i aria-hidden="true">*</i> Start Date</span><span class="lv-input"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/></svg><input type="date" name="startDate" required value="${esc(today())}"></span></label><label class="lv-field"><span class="lv-label"><i aria-hidden="true">*</i> Start Time</span><span class="lv-input"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><input type="time" name="startTime" required value="${esc(data.today?.scheduledIn || '09:00')}"></span></label></div><div class="lv-row"><label class="lv-field"><span class="lv-label"><i aria-hidden="true">*</i> End Date</span><span class="lv-input"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/></svg><input type="date" name="endDate" required value="${esc(today())}"></span></label><label class="lv-field"><span class="lv-label"><i aria-hidden="true">*</i> End Time</span><span class="lv-input"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg><input type="time" name="endTime" required value="${esc(data.today?.scheduledOut || '18:00')}"></span></label></div><label class="lv-field"><span class="lv-label"><i aria-hidden="true">*</i> Reason</span><span class="lv-input lv-area"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg><textarea name="reason" required minlength="3" maxlength="500" rows="3" placeholder="Enter reason for your leave..." data-lv-reason></textarea></span><small class="lv-count" data-lv-count>0/500</small></label><div class="lv-note"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="currentColor"/><path d="M12 10.5v6M12 7.5v.01" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/></svg><div><strong>Note</strong><p>For a half day, set the times (e.g. 14:00 to 18:00). About half a workday or less counts as 0.5 day.</p></div></div><div class="lv-actions"><button type="button" class="lv-cancel" data-lv-cancel>Cancel</button><button type="submit" class="lv-submit" ${data.employee.draft || !data.balances.length ? 'disabled' : ''}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/></svg><span>Submit</span></button></div></form></section><section class="panel"><div class="panel-head"><h2>My leave applications</h2>${downloads('my-leaves')}</div>${leaveCalendar(data)}${(() => {
      // Dates · time · type of leave · days · status (newest first); HR remarks under the status, proof / cancel at the end.
      const nice = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
      const STATUS = { pending: 'Pending', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled' };
      const list = data.leaves.slice().sort((a, b) => b.startDate.localeCompare(a.startDate));
      return table(['Dates', 'Time', 'Type of leave', 'Days', 'Reason', 'Status', ''], list.map(l => [`${l.startDate === l.endDate ? nice(l.startDate) : `${nice(l.startDate)} – ${nice(l.endDate)}`}${l.reference ? `<small>${esc(l.reference)}</small>` : ''}`, l.startTime || l.endTime ? `${esc(l.startTime || '—')} – ${esc(l.endTime || '—')}` : 'Whole day', esc(data.balances.find(b => b.typeId === l.typeId)?.name || l.typeId), l.days, `<span class="wrap">${esc(l.reason || '—')}</span>`, `${esc(STATUS[l.status] || l.status)}${l.decidedAt && l.status !== 'pending' ? `<small>${esc(STATUS[l.status] || l.status)} on ${esc(new Date(l.decidedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' }))}</small>` : ''}${l.hrRemarks ? `<small class="wrap">HR: ${esc(l.hrRemarks)}</small>` : ''}`, `${proofCell(l) === '—' ? '' : proofCell(l)}${l.status === 'pending' ? ` <button class="small" data-cancel-leave="${esc(l.id)}">Cancel request</button>` : ''}`]));
    })()}</section><section class="panel"><div class="panel-head"><h2>My leave credits</h2></div>${table(['Leave type', 'Entitled', 'Used / reserved', 'Pending', 'Remaining after pending'], data.balances.map(b => b.perOccasion ? [esc(b.name), b.maxDays ? `Per occasion · up to ${b.maxDays} days` : 'As needed', b.used, b.pending, b.maxDays ? 'Filed per event' : 'No limit'] : [esc(b.name), b.entitled, b.used, b.pending, b.remaining]))}<p class="panel-foot">Pending requests are shown separately. Approval determines the official balance; future approved leave already reserves days.</p></section>`;
  }
  // History, explanations and supporting documents all concern attendance, so they share one tab.
  function attendanceContent(data) {
    const views = [['history', 'My attendance records', '🕒'], ['requests', 'Requests', '📨'], ['explanations', 'Explanations', '📝'], ['documents', 'Supporting documents', '📁']];
    const body = attendanceView === 'requests' ? '<div data-my-requests><div class="loading">Loading your requests…</div></div>' : attendanceView === 'explanations' ? explanationContent(data) : attendanceView === 'documents' ? documentContent(data) : history(data);
    return `<nav class="portal-subtabs" aria-label="Attendance">${views.map(([id, label, icon]) => `<button data-attendance-view="${id}" class="${id === attendanceView ? 'active' : ''}" ${id === attendanceView ? 'aria-current="page"' : ''}><span aria-hidden="true">${icon}</span> ${label}</button>`).join('')}</nav><div id="attendance-${attendanceView}" class="attendance-section">${body}</div>`;
  }
  // HR review: the time in / out of the explained day (same figures as the 201 attendance history).
  async function showExplanationDay(box, e) {
    if (!box) return;
    try {
      const days = await api(`/attendance-days?employeeId=${encodeURIComponent(e.employeeId)}&month=${e.date.slice(0, 7)}`);
      const d = (days.days || days).find(x => x.date === e.date);
      if (!d || (!d.timeIn && !d.timeOut)) { box.innerHTML = '<span class="legend">No time in / out on record for this day.</span>'; return; }
      const sched = d.scheduled?.start ? `${d.scheduled.start}${d.scheduled.end ? `–${d.scheduled.end}` : ''}${d.scheduled.flexible ? ' (flexible)' : ''}` : '—';
      const cell = (icon, label, value, cls = '') => `<div class="expl-day-cell ${cls}">${ERV_ICON[icon]}<span><small>${label}</small><strong>${esc(value)}</strong></span></div>`;
      box.innerHTML = cell('cal', 'Schedule', sched) + cell('clock', 'Time in', d.timeIn || '—') + cell('out', 'Time out', d.timeOut ? `${d.timeOut}${d.endNextDay ? ' (+1 day)' : ''}` : 'Not yet logged') + cell('glass', 'Late', d.late ? `${d.late} min` : '0', d.late ? 'late' : '') + cell('bag', 'Hours worked', d.hoursWorked == null ? '—' : `${d.hoursWorked} h`);
    } catch { box.innerHTML = '<span class="legend">Time in / out could not be loaded.</span>'; }
  }
  // One explanation with its comments; the employee gets a reply box when HR sent it back.
  function explanationCard(e, view) {
    const STATUS = { pending: ['Waiting for HR review', 'pending'], returned: ['Sent back by HR · reply needed', 'rejected'], approved: [e.autoApproved && !e.hrReviewedAt ? 'Accepted – Late confirmed (automatic)' : e.outcome === 'excused' ? 'Late excused' : 'Late confirmed', ''], rejected: ['Rejected', 'rejected'], waived: ['Waived · not required (Jan–Oct 2026)', 'neutral'] };
    const [label, kind] = STATUS[e.status] || [e.status, 'neutral'];
    const thread = (e.comments || []).map(c => `<div class="expl-comment ${c.side}"><strong>${c.side === 'hr' ? 'HR' : view === 'employee' ? 'You' : 'Employee'}</strong> · <small>${esc(stamp(c.at))}</small><p>${esc(c.text)}</p></div>`).join('');
    const reply = view === 'employee' && e.status === 'returned' ? `<form class="expl-reply" data-explanation-reply="${esc(e.id)}"><textarea name="comment" required minlength="3" maxlength="2000" placeholder="Reply to HR"></textarea><button class="primary">Send reply</button></form>` : '';
    const auto = e.autoApproved && !e.hrReviewedAt;
    const decided = ['approved', 'rejected'].includes(e.status) ? `<p class="legend">${auto ? `Automatic decision: late confirmed, ${e.lateMinutes ?? e.approvedOffset} min late (time in ${esc(e.timeIn || '—')}, schedule ${esc(e.scheduledIn || '—')}), offset ${e.approvedOffset} min for the record only. ${(e.lateMinutes ?? 0) >= 15 ? 'The late time is still deducted from pay.' : 'Under 15 minutes: grace period applies.'}` : `HR decision: ${esc(e.note || '—')}${e.status === 'approved' ? (e.outcome === 'excused' ? ' · late excused' : ` · late confirmed, offset ${e.approvedOffset} min`) : ''}`}</p>` : '';
    return `<article class="expl-card"><header><strong>${esc(e.date)}</strong> · ${esc(e.reason)} <span class="badge ${kind}">${esc(label)}</span></header><p>${esc(e.explanation)}</p>${thread}${decided}${reply}</article>`;
  }
  function explanationContent(data) {
    const due = data.explanationsDue || [];
    return `${due.length ? `<section class="panel"><div class="panel-head"><h2>Explanations required</h2><span class="legend">Time in 15 minutes or more after the scheduled start</span></div>${table(['Date', 'Scheduled', 'Time in', 'Late'], due.map(d => [esc(d.date), esc(d.scheduledIn), esc(d.timeIn), `${d.lateMinutes} min`]))}</section>` : ''}<section class="panel"><div class="panel-head"><h2>Submit attendance explanation</h2><span class="legend">Offsets apply only after HR approval</span></div><form data-employee-explanation><div class="panel-body form-grid">${field('date', 'Attendance date', 'date', due[0]?.date || data.today.date, 'required')}<label class="field">Reason<select name="reason" required data-reason-select><option value="">Choose a reason…</option>${EXPLANATION_REASONS.map(r => `<option>${esc(r)}</option>`).join('')}<option value="Other">Other (please specify)</option></select></label><label class="field hidden" data-reason-other>Other reason<input name="reasonOther" maxlength="200"></label><label class="field">Explanation<textarea name="explanation" required minlength="3" maxlength="2000"></textarea></label>${field('requestedOffset', 'Requested offset (minutes)', 'number', '0', 'required min="0" max="1440"')}${attachmentSelect(data)}</div><div class="panel-foot"><button class="primary" ${data.employee.draft ? 'disabled' : ''}>Submit explanation</button></div></form></section><section class="panel"><div class="panel-head"><h2>My explanations</h2></div>${data.explanations.length ? `<div class="panel-body expl-list">${data.explanations.map(e => explanationCard(e, 'employee')).join('')}</div>` : '<p class="muted panel-body">Nothing to show yet.</p>'}</section>`;
  }
  function documentContent(data) {
    return `<section class="panel"><div class="panel-head"><h2>Supporting documents</h2><span class="legend">For leave and attendance explanations</span></div><form data-employee-upload><div class="panel-body form-grid"><label class="field">File<input type="file" name="file" accept="application/pdf,image/png,image/jpeg" required></label>${field('remarks', 'Remarks', 'text', '', 'maxlength="1000"')}</div><div class="panel-foot"><button class="primary">Upload supporting document</button><span class="legend">PDF, PNG or JPEG · Maximum 5 MB · Visible to you and HR</span></div></form>${table(['File', 'Uploaded', ''], data.documents.map(d => [esc(d.name), stamp(d.uploadedAt), `<a href="/api/me/documents/${esc(d.id)}/content">Download</a>`]))}</section>`;
  }
  function dashboardContent(data) {
    const t = data.today;
    const owed = data.leaves.filter(needsProof);
    const proofReminder = owed.length ? `<div class="notice proof-reminder" role="status"><strong>HR asked for a supporting document for ${owed.length === 1 ? 'your leave' : `${owed.length} leave requests`}</strong> — ${owed.map(l => `${esc(data.balances.find(b => b.typeId === l.typeId)?.name || l.typeId)} ${esc(l.startDate)}${l.proofStatus === 'rejected' ? ' (HR asked for a new one)' : ''}`).join(', ')}. Upload your medical certificate or other proof. <button class="small" data-portal-tab="leave">Upload proof</button></div>` : '';
    return `${proofReminder}${data.employee.draft ? '<div class="notice">Your employee profile needs HR setup. You can view your portal, but attendance and leave submission will be available after HR completes your employment details.</div>' : ''}${t.exceptions.length ? `<div class="notice">Attendance exception: ${t.exceptions.map(esc).join(' · ')}</div>` : ''}<p class="pm-foot">GDS Capital · Employee workspace</p>`;
  }
  // Time in / Time out comes first, right after sign-in.
  // Quick Actions: every section of the menu as a card, in menu order (Nov 24, 2026).
  const QUICK_LABEL = { benefits: 'Benefits', profile201: 'My Profile', attendance: 'Attendance', overtime201: 'Overtime', leave: 'Leave', payslips: 'Payslip', loans201: 'Loan', memos: 'Notices', trainings: 'Training', cases: 'Due Process' };
  const QUICK_ORDER = ['benefits', 'attendance', 'overtime201', 'leave', 'payslips', 'loans201', 'memos', 'trainings'];
  const quickCards = () => { const all = [['attendance'], ['leave'], ['payslips'], ...(ctx.portalHr?.tabs || [])].map(([id]) => id); return QUICK_ORDER.filter(id => all.includes(id)).map(id => `<button type="button" class="sc-quick sc-q-${id}" data-portal-tab="${id}"><span class="sc-quick-ico">${menuIcon(id)}</span><span>${QUICK_LABEL[id] || id}</span></button>`).join(''); };
  // Today's attendance (Nov 25, 2026 design): status chip, the late / grace notice, time in with its punctuality
  // (On Time / within the grace period / N min late, from the server's own late calculation), time out or 'Not yet
  // logged', working hours and undertime as payroll counts them, and the GPS reading of the latest time in / out
  // (Office or Off-site, date and time, map).
  function todayCard(data, chip, lateBox, graceBox) {
    const t = data.today, svg = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const I = { cal: svg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01"/>'), clock: svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'), out: svg('<path d="M14 4H8a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h6"/><path d="M11 12h10M18 9l3 3-3 3"/>'), bag: svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18M11 12v2h2v-2"/>'), glass: svg('<path d="M7 3h10M7 21h10M8 3c0 4 8 5 8 9s-8 5-8 9M16 3c0 4-8 5-8 9"/>'), check: svg('<path d="m5 12 5 5 9-10"/>'), pin: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5.3 7 13 7 13s7-7.7 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>', building: svg('<path d="M4 21V5l7-2v18M11 8h7v13M7 8h.01M7 12h.01M7 16h.01M14 12h1M14 16h1M2.5 21h19"/>'), map: svg('<path d="M12 21s6-5.6 6-11a6 6 0 0 0-12 0c0 5.4 6 11 6 11z"/><circle cx="12" cy="10" r="2.2"/>') };
    const punctual = !t.actualIn ? '' : t.late ? `<em class="ta-chip ta-red">${t.late} min late</em>` : t.graceLate ? `<em class="ta-chip ta-amber">${t.graceLate} min · within grace</em>` : `<em class="ta-chip ta-green">${I.check}On Time</em>`;
    const outNote = t.actualOut ? '' : t.actualIn ? '<small class="ta-muted">Not yet logged</small>' : '';
    const tile = (icon, label, value, extra = '') => `<div class="ta-tile"><span class="ta-ico">${icon}</span><div><span>${label}</span><strong>${value}</strong>${extra}</div></div>`;
    const ev = [t.clockOut, t.clockIn].find(x => x && x.latitude !== null && x.latitude !== undefined) || null;
    const when = ev ? new Date(ev.recordedAt || ev.capturedAt || Date.now()).toLocaleString('en-US', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).replace(/, (\d{1,2}:)/, ' • $1') : '';
    const where = ev ? (ev.outOfOffice || ev.attendanceType === 'offsite' ? 'Off-site' : 'Office') : '';
    const mapUrl = ev ? `https://www.openstreetmap.org/?mlat=${Number(ev.latitude)}&mlon=${Number(ev.longitude)}#map=18/${Number(ev.latitude)}/${Number(ev.longitude)}` : '';
    const gps = ev ? `<div class="ta-gps"><div class="ta-gps-left"><strong>${I.pin}GPS Coordinates</strong><span>${I.building}${where}${ev.kind === 'out' ? ' · time out' : ' · time in'}</span></div><div class="ta-gps-mid"><code>${Number(ev.latitude).toFixed(6)}, ${Number(ev.longitude).toFixed(6)}</code><small>${I.clock}${esc(when)}</small></div><a class="ta-map" href="${mapUrl}" target="_blank" rel="noopener">${I.map}<span>View Map</span></a></div>`
      : `<div class="ta-gps ta-gps-empty"><strong>${I.pin}GPS Coordinates</strong><span>Recorded with your time in.</span></div>`;
    return `<section class="pm-card pm-attend ta-card"><div class="ta-head"><h2><span class="ta-title-ico">${I.cal}</span>Today’s attendance</h2><span class="ta-status ta-${chip}">${chip === 'ok' ? I.check : ''}${esc(t.status)}</span></div>
      ${lateBox}${graceBox}
      <div class="ta-tiles">${tile(I.clock, 'Actual Time In', esc(t.actualIn || '—'), punctual)}${tile(I.out, 'Actual Time Out', esc(t.actualOut || '—'), outNote)}${tile(I.bag, 'Working Hours', `${t.hours} h`)}${tile(I.glass, 'Undertime', `${t.undertime} min`)}</div>
      ${gps}</section>`;
  }
  // My Attendance analytics (Nov 25, 2026 design): loaded after the page draws, from /api/me/attendance-summary (the same
  // day-by-day statuses HR and payroll use). portal-attendance-stats.js draws it.
  let maMonth = '';
  const attendanceStats = () => '<section class="pm-card ma-card" data-att-summary><div class="loading">Loading your attendance…</div></section>';
  function fitSecondScreen() {
    const block = app.querySelector('.clock-block'), cards = [...(block?.querySelectorAll(':scope > .ta-card, :scope > .ma-card') || [])];
    if (!block || !cards.length) return;
    cards.forEach(c => { c.style.zoom = ''; });
    if (!matchMedia('(max-width: 900px)').matches) return;
    const bar = app.querySelector('.sc-bottom'), barSpace = bar ? window.innerHeight - bar.getBoundingClientRect().top + 8 : 0;
    const avail = window.innerHeight - barSpace - 12 - 10 * (cards.length - 1) - 4, need = cards.reduce((n, c) => n + c.getBoundingClientRect().height, 0);
    if (need > avail) { const z = Math.max(0.6, Math.floor(avail / need * 1000) / 1000); cards.forEach(c => { c.style.zoom = String(z); }); }
  }
  window.addEventListener('resize', () => fitSecondScreen());
  async function loadAttendanceSummary() {
    const box = app.querySelector('[data-att-summary]'); if (!box) return;
    try {
      const [{ renderAttendanceSummary }, summary] = await Promise.all([import('./portal-attendance-stats.js'), api(`/me/attendance-summary${maMonth ? `?month=${maMonth}` : ''}`)]);
      setTimeout(fitSecondScreen, 0);
      renderAttendanceSummary(box, summary, { esc, onMonth: m => { maMonth = m; loadAttendanceSummary(); }, onRefresh: () => loadAttendanceSummary(), onLeave: () => { tab = 'leave'; dirty = false; render(); window.scrollTo({ top: 0 }); } });
    } catch (error) { box.innerHTML = `<div class="notice">${esc(/not found|import|module|fetch/i.test(error.message) ? 'Attendance analytics will appear after the HR server restarts.' : error.message)}</div>`; }
  }
  function clockSection(data) {
    const t = data.today;
    const returned = (data.explanations || []).find(e => e.status === 'returned'), due = data.explanationsDue || [];
    const kind = t.open ? 'out' : 'in';
    const chip = { Late: 'late', Present: 'ok', 'Missing time out': 'late', Absent: 'late', 'No time in': 'late', 'On leave': 'leave' }[t.status] || 'idle';
    const alertIcon = '<svg class="pm-ico pm-alert-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/></svg>';
    const lateBox = returned ? `<div class="pm-alert">${alertIcon}<div><strong>HR sent back your explanation</strong><small>${esc((returned.comments || []).at(-1)?.text || '')}</small></div><button class="pm-link" data-portal-tab="explanations">Reply to HR →</button></div>`
      : due.length ? `<div class="pm-alert">${alertIcon}<div><strong>Written explanation required</strong><small>You timed in 15 minutes or more after your scheduled start on:</small><small>${due.slice(0, 6).map(d => `${esc(d.date)} (${d.lateMinutes} min late)`).join(' · ')}${due.length > 6 ? ` and ${due.length - 6} more` : ''}</small></div><button class="pm-link" data-portal-tab="explanations">Submit explanation →</button></div>` : '';
    const graceBox = !lateBox && t.graceLate && !t.actualOut ? `<div class="pm-alert pm-grace">${alertIcon}<div><strong>${t.graceLate} minute${t.graceLate === 1 ? '' : 's'} late · within the grace period</strong><small>Stay until ${esc(t.offsetUntil)} to offset it. Minutes not offset are deducted from your salary.</small></div></div>` : '';
    punchState = { next: kind, last: t.lastEvent || (t.open ? t.clockIn : t.clockOut) || null };
    return `<div class="att-mode sc-office sc-punch-top"><div class="sc-punch">${['in', 'out'].map(k => `<button type="button" class="clock-btn sc-punch-btn ${k === kind ? 'primary is-next' : 'is-other'}" data-clock="${k}" ${data.employee.draft ? 'disabled' : ''}>${k === 'in' ? ICON.in : ICON.out}<span>${k === 'in' ? 'Time In' : 'Time Out'}</span>${k === kind ? '<em>Next</em>' : ''}</button>`).join('')}${data.employee.draft ? '' : `<button type="button" class="clock-btn sc-punch-btn is-other sc-corr" data-ar-request>${ICON.leave}<span>Correction Request</span></button>`}</div></div><section class="sc-quick-wrap"><div class="sc-quick-head"><span class="sc-ws-ico"><svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="M12 2 1.5 7.5 12 13l10.5-5.5z"/><path d="m4.2 10.9-2.7 1.4L12 17.8l10.5-5.5-2.7-1.4L12 15z" opacity=".75"/><path d="m4.2 15.4-2.7 1.4L12 22.3l10.5-5.5-2.7-1.4L12 19.5z" opacity=".5"/></svg></span><div class="sc-ws-title"><h2>My Workspace</h2><small>Your employee services</small></div></div><div class="sc-quick-grid">${quickCards()}</div></section><!--sc-split-->${todayCard(data, chip, lateBox, graceBox)}${attendanceStats(data)}
      
      `;
  }
  function draw(data, auth) {
    if (!data) return;
    const hrTabs = ctx.portalHr?.tabs || [], isHr = hrTabs.some(([key]) => key === tab);
    const tabs = [['dashboard', 'My dashboard', '🏠'], ['attendance', 'Attendance', '🕒'], ['leave', 'My leave', '🌴'], ['payslips', 'My payslips', '💰'], ...hrTabs];
    const content = isHr ? '<div id="portal-hr"><div class="loading">Loading…</div></div>' : tab === 'attendance' ? attendanceContent(data) : tab === 'leave' ? leaveContent(data) : tab === 'payslips' ? payslipContent(data) : dashboardContent(data);
    app.innerHTML = `<div class="employee-shell theme-scarlet"><header class="employee-top"><button class="employee-menu-button" data-portal-menu aria-controls="employee-sidebar" aria-expanded="false" aria-label="Open menu">☰</button><img class="portal-logo" src="${ctx.brandLogo}" alt="GDS Capital Inc. logo"><span class="employee-top-spacer" aria-hidden="true"></span><div class="employee-top-actions">${messagesButton()}${bell(data)}</div></header><div class="employee-body"><div class="employee-scrim" data-portal-menu-close hidden></div><aside class="employee-sidebar em-side" id="employee-sidebar" aria-label="Employee menu"><div class="em-user"><button type="button" class="em-home" data-portal-tab="dashboard" title="Open My dashboard" aria-label="Open My dashboard"><span class="em-avatar"><span class="em-ini">${esc(String(data.employee.greetingName || data.employee.name).split(/\s+/).filter(Boolean).map(s => s[0]).slice(0, 1).concat(String(data.employee.greetingName || '').split(/\s+/).filter(Boolean).slice(-1).map(s => s[0])).join('').toUpperCase())}</span><img src="/api/hr/me/photo" alt="" data-own-photo></span><span class="em-who"><strong>${esc(data.employee.greetingName || data.employee.name)}</strong><small>Employee account</small></span></button></div><nav>${MENU_GROUPS.map(([heading, ids]) => { const items = ids.map(id => tabs.find(x => x[0] === id)).filter(Boolean); return items.length ? `<div class="em-group">${heading ? `<span class="employee-menu-heading">${heading}</span>` : ''}${items.map(([id, label]) => `<button data-portal-tab="${id}" class="${id === tab ? 'active' : ''}" ${id === tab ? 'aria-current="page"' : ''}>${menuIcon(id)}<span>${label}</span><svg class="em-chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button>`).join('')}</div>` : ''; }).join('')}</nav><div class="employee-sidebar-foot"><button class="em-account" data-account>${menuIcon('account')}<span>Account &amp; Security</span><svg class="em-chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button><button class="sidebar-signout em-signout" data-signout>${menuIcon('signout')}<span>Sign out</span></button></div></aside><main class="employee-main">${auth.demo ? '<div class="notice">Preview workspace · Sample payroll data · Changes do not update live records.</div>' : ''}${tab === 'dashboard' ? '' : '<button type="button" class="sc-back" data-portal-tab="dashboard"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 6-6 6 6 6"/></svg>Home</button>'}${tab === 'dashboard' ? `<div class="sc-first"><section class="employee-welcome pm-welcome sc-welcome"><span class="sc-photo"><span class="sc-ini">${esc(String(data.employee.greetingName || data.employee.name).split(/\s+/).filter(Boolean).map(w => w[0]).filter((_, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase())}</span><img src="/api/hr/me/photo" alt="" data-own-photo></span><div class="employee-welcome-copy"><h1><span>Welcome,</span> ${esc(String(data.employee.greetingName || data.employee.name).split(' ')[0])}!</h1><button type="button" class="sc-namelink" data-portal-tab="profile201">${esc(data.employee.greetingName || data.employee.name)}<svg class="sc-chev" width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="m9 6 6 6-6 6"/></svg></button></div><img class="welcome-mascot" src="/welcome-mascot.png" width="150" height="163" alt="Red-and-gold company mascot welcoming you"></section><div class="philippine-clock pm-clock sc-clock" aria-label="Philippine time clock"><div class="sc-clock-main"><span class="clock-zone">🇵🇭 Philippine Time · <b>UTC+8</b></span><time data-ph-clock aria-live="off"></time><span data-ph-date class="clock-date"></span></div><span class="sc-greet" data-ph-greet></span><svg class="sc-skyline" viewBox="0 0 240 90" aria-hidden="true" fill="currentColor"><path d="M0 90V78h10v-6h8v8h6V66h10v24h4V58h6v-6h4v6h6v32h4V70h12v20h4V40l6-8 6 8v50h4V62h10v28h4V50h8v-8h4v8h8v40h4V68h12v22h4V30l5-22 5 22v60h4V60h10v30h6V72h10v18h6V56h12v34h4V76h10v14z"/></svg></div>` : !['profile201', 'attendance', 'benefits'].includes(tab) ? '' : `<div class="portal-page-head"><span aria-hidden="true">${(tabs.find(x => x[0] === tab) || [])[2] || ''}</span><h1>${(tabs.find(x => x[0] === tab) || [])[1] || ''}</h1></div>`}${tab === 'dashboard' ? (([first, rest]) => `${first}</div><div class="clock-block">${rest || ''}</div>`)(clockSection(data).split('<!--sc-split-->')) : ''}<div id="portal-content">${content}</div></main></div><nav class="sc-bottom" aria-label="Quick navigation"><button type="button" data-account>${menuIcon('account')}<span>Account</span></button><button type="button" data-bell-bottom aria-label="Notifications"><svg class="sc-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15Z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg><span>Notifications</span></button><button type="button" data-support><svg class="sc-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 13v-1a8 8 0 0 1 16 0v1"/><rect x="3" y="13" width="4" height="6" rx="1.5"/><rect x="17" y="13" width="4" height="6" rx="1.5"/><path d="M19 19a3 3 0 0 1-3 2h-2"/></svg><span>Support</span><span class="bell-count sc-support-count hidden" data-msg-count></span></button><button type="button" data-signout><svg class="sc-ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4M10 16l-4-4 4-4M6 12h10"/></svg><span>Sign Out</span></button></nav></div>`;
    clearInterval(clockTimer); updateClock(); clockTimer = setInterval(updateClock, 1000);
    // Own photo: hidden when there is none (the initials stay).
    app.querySelectorAll('[data-own-photo]').forEach(img => { img.addEventListener('error', () => img.parentElement.classList.add('no-photo')); img.addEventListener('load', () => img.parentElement.classList.add('has-photo')); });
    const sidebar = app.querySelector('#employee-sidebar'), scrim = app.querySelector('.employee-scrim'), menuButton = app.querySelector('[data-portal-menu]');
    const setMenu = open => { sidebar.classList.toggle('open', open); scrim.hidden = !open; menuButton.setAttribute('aria-expanded', String(open)); };
    menuButton.onclick = () => setMenu(!sidebar.classList.contains('open'));
    scrim.onclick = () => setMenu(false);
    app.querySelectorAll('[data-open-menu]').forEach(b => { b.onclick = () => setMenu(true); });
    app.querySelectorAll('[data-support]').forEach(b => { b.onclick = () => app.querySelector('.employee-top [data-msg-open]')?.click(); });
    // Bottom-bar Notifications: opens the header bell's list and shows the same counts (Nov 24, 2026).
    const bottomBell = app.querySelector('[data-bell-bottom]'), headBell = app.querySelector('[data-portal-bell]');
    if (bottomBell && headBell) {
      bottomBell.onclick = event => { event.stopPropagation(); headBell.click(); };
      const sync = () => { bottomBell.querySelectorAll('.bell-count, .bell-pending').forEach(x => x.remove()); headBell.querySelectorAll('.bell-count, .bell-pending').forEach(x => bottomBell.append(x.cloneNode(true))); };
      sync(); new MutationObserver(sync).observe(headBell, { childList: true });
    }
    loadAttendanceSummary();
    setupHomePaging();
    // Analytics bar heights (the page's security policy blocks inline style attributes; CSSOM is allowed).
    app.querySelectorAll('.sc-bar[data-bar]').forEach(el => el.style.setProperty('--bar', `${el.dataset.bar}%`));
    app.querySelectorAll('.sc-bars-ref[data-ref]').forEach(el => el.style.setProperty('--r', el.dataset.ref));
    // The whole Welcome card opens My profile & 201 file (Nov 24, 2026).
    const welcome = app.querySelector('.sc-welcome');
    if (welcome) { welcome.setAttribute('role', 'link'); welcome.tabIndex = 0; welcome.title = 'Open My profile & 201 file'; const open = () => app.querySelector('.sc-namelink')?.click(); welcome.onclick = e => { if (!e.target.closest('button')) open(); }; welcome.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }; }
    sidebar.addEventListener('click', event => { if (event.target.closest('[data-portal-tab]')) setMenu(false); });
    // Phones: swipe the menu left to close it; swipe right from the left edge of the screen to open it.
    let touch = null;
    const swipeStart = event => { const p = event.touches[0]; touch = { x: p.clientX, y: p.clientY, open: sidebar.classList.contains('open') }; };
    const swipeEnd = event => {
      if (!touch) return; const p = event.changedTouches[0], dx = p.clientX - touch.x, dy = Math.abs(p.clientY - touch.y);
      if (dy < 60 && touch.open && dx < -50) setMenu(false);
      else if (dy < 60 && !touch.open && touch.x < 30 && dx > 50) setMenu(true);
      touch = null;
    };
    app.addEventListener('touchstart', swipeStart, { passive: true });
    app.addEventListener('touchend', swipeEnd, { passive: true });
    const bellButton = app.querySelector('[data-portal-bell]'), bellMenu = app.querySelector('[data-portal-bell-menu]');
    if (bellButton) {
      const setOpen = open => { bellMenu.classList.toggle('hidden', !open); bellButton.setAttribute('aria-expanded', String(open)); };
      bellButton.onclick = event => {
        event.stopPropagation(); const opening = bellMenu.classList.contains('hidden'); setOpen(opening);
        if (opening && data.notifications?.length) { markSeen(data.employee.id, data.notifications[0].at); bellButton.querySelector('.bell-count')?.remove(); }
      };
      bellMenu.onclick = event => {
        event.stopPropagation();
        const item = event.target.closest('[data-notice]'), notice = item && data.notifications?.[Number(item.dataset.notice)];
        if (notice) { setOpen(false); showNotice(notice, data); }
      };
      app.querySelector('.employee-main').addEventListener('click', () => setOpen(false));
    }
    if (isHr) ctx.portalHr.fill(tab, app.querySelector('#portal-hr'));
    const requestBox = app.querySelector('[data-my-requests]');
    if (requestBox) requestsUi().then(ui => ui.fill(requestBox)).catch(() => { requestBox.innerHTML = '<p class="muted">Requests are available after the HR server restarts.</p>'; });
    if (tab === 'dashboard') ctx.portalHr?.celebrations(app.querySelector('.employee-main'));
    ctx.portalHr?.compliance(app, tab === 'dashboard');
    bindReasonPickers(app);
    app.querySelectorAll('[data-lv-reason]').forEach(area => { const count = area.closest('.lv-field')?.querySelector('[data-lv-count]'); area.addEventListener('input', () => { if (count) count.textContent = `${area.value.length}/500`; }); });
    app.querySelectorAll('[data-lv-cancel]').forEach(b => { b.onclick = () => { const f = b.closest('form'); f.reset(); f.querySelector('[data-lv-count]').textContent = '0/500'; dirty = false; }; });
    app.querySelectorAll('form').forEach(form => { form.oninput = () => { dirty = true; }; form.onchange = () => { dirty = true; }; form.onsubmit = submitForm; });
    app.querySelector('[data-reason-select]')?.addEventListener('change', event => { const other = app.querySelector('[data-reason-other]'); const show = event.target.value === 'Other'; other.classList.toggle('hidden', !show); other.querySelector('input').required = show; });
    async function submitForm(event) {
      event.preventDefault(); const form = event.target, b = form.querySelector('button:not([type="button"])') || form.querySelector('button'); b.disabled = true;
      let confirmation = null;
      try {
        const values = Object.fromEntries(new FormData(form));
        if (form.hasAttribute('data-employee-leave')) {
          const file = form.elements.proofFile?.files[0]; delete values.proofFile;
          values.reason = String(values.reason || '').trim() || readReason(values); delete values.reasonChoice; delete values.reasonOther; delete values.reasonDetails;
          if (file) values.documentId = (await uploadProof(file)).id;
          await api('/me/leaves', values);
          const typeName = data.balances?.find(x => x.typeId === values.typeId)?.name || 'Leave';
          confirmation = ['Leave request submitted', `Your <strong>${esc(typeName)}</strong> request for <strong>${esc(values.startDate)}${values.endDate && values.endDate !== values.startDate ? ` to ${esc(values.endDate)}` : ''}</strong> was sent to HR.<br>Status: <strong>Pending HR approval</strong>. You will be notified here when HR decides.`];
        }
        if (form.dataset.leaveProof) {
          const uploaded = await uploadProof(form.elements.proofFile.files[0]);
          await api(`/me/leaves/${form.dataset.leaveProof}/proof`, { documentId: uploaded.id });
          confirmation = ['Leave proof uploaded', 'Your proof was attached to the leave request.<br>Status: <strong>Waiting for HR review</strong>.'];
        }
        if (form.dataset.explanationReply) { await api(`/me/explanations/${form.dataset.explanationReply}/reply`, { comment: values.comment }); confirmation = ['Reply sent', 'Your reply was sent to HR. The explanation is back in HR\'s review list.']; }
        if (form.hasAttribute('data-employee-explanation')) {
          if (values.reason === 'Other') { values.reason = String(values.reasonOther || '').trim(); if (values.reason.length < 3) throw new Error('Type the other reason (at least 3 characters).'); }
          delete values.reasonOther; const sent = await api('/me/explanations', { ...values, requestedOffset: Number(values.requestedOffset) }); confirmation = sent.autoApproved ? ['Explanation accepted', `Your explanation was accepted (Late confirmed). You were ${sent.lateMinutes} minutes late; ${sent.lateMinutes >= 15 ? 'the late time is still deducted from your pay.' : 'late under 15 minutes follows the grace period.'}`] : ['Explanation submitted', 'Your explanation was sent to HR for review. You will be notified here when HR decides.']; }
        if (form.hasAttribute('data-employee-upload')) {
          const file = form.elements.file.files[0]; if (!file || file.size > 5 * 1024 * 1024) throw new Error('Select a PDF, PNG or JPEG up to 5 MB.');
          const encoded = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Unable to read file.')); reader.readAsDataURL(file); });
          await api('/me/documents', { type: 'Leave Supporting', name: file.name, mime: file.type, data: encoded, expiry: '', remarks: values.remarks });
          confirmation = ['Document uploaded', `<strong>${esc(file.name)}</strong> was uploaded and is available to HR.`];
        }
        dirty = false; await refresh(); render();
        if (confirmation) confirmBox(...confirmation); else toast('Submitted successfully. HR receives the update automatically.');
      } catch (error) { toast(error.message); b.disabled = false; }
    }
  }
  // Reads a fresh device position. A precise fix is tried first; if the device times out
  // (common indoors), one standard-accuracy attempt follows. Each failure says what to fix.
  function geoError(error) {
    const ios = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const reasons = {
      1: ios ? 'Location permission is blocked for Safari. On your iPhone open Settings → Privacy & Security → Location Services → Safari Websites, choose "While Using the App", then reload this page and tap Allow.'
             : 'Location permission is blocked for this site. Click the icon left of the address bar, set Location to Allow, then reload this page.',
      2: 'Your device could not determine its location. Turn on Wi-Fi and location services, move near a window, and try again.',
      3: 'Finding your location took too long. Move near a window or turn on Wi-Fi, then try again.',
    };
    return new Error(`${reasons[error?.code] || 'Location could not be captured.'} No attendance was recorded.`);
  }
  function capturePosition() {
    const read = options => new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
    const fail = geoError;
    return read({ enableHighAccuracy: true, maximumAge: 0, timeout: 15000 })
      .catch(error => error?.code === 3 ? read({ enableHighAccuracy: false, maximumAge: 0, timeout: 15000 }) : Promise.reject(error))
      .catch(error => Promise.reject(fail(error)));
  }
  // Time in / out are always clickable (Nov 24, 2026). The server decides what is valid; here the employee is told at once
  // when the other action is due (no two time ins or two time outs in a row) and can file a correction for HR instead.
  let punchState = { next: 'in', last: null }, clockBusy = false;
  async function punchClick(kind, button) {
    if (clockBusy) return;
    if (kind === punchState.next) { clockBusy = true; try { await clock(kind, button); } finally { clockBusy = false; } return; }
    const last = punchState.last, other = punchState.next;
    const why = kind === 'in' ? `You are already timed in${last?.kind === 'in' ? ` since ${esc(last.time)}` : ''}. Time out first: two time ins in a row are not recorded.` : `You have no open time in${last?.kind === 'out' ? ` (your last time out was ${esc(last.time)})` : ''}. Time in first: a time out needs a time in before it.`;
    openDialog(`Time ${other} is next`, `<div class="dialog-body"><p>${why}</p><p class="legend">If the record is wrong (for example you missed a time in or out), file a correction and HR will review it.</p><div class="dialog-actions"><button class="primary" data-do-next>Time ${other} now</button><button data-do-correct>Request a correction</button></div></div>`, '<div class="dialog-foot"><button data-close>Cancel</button></div>');
    dialog.querySelector('[data-do-next]').onclick = () => { dialog.close(); app.querySelector(`[data-clock="${other}"]`)?.click(); };
    dialog.querySelector('[data-do-correct]').onclick = async () => { dialog.close(); try { (await requestsUi()).openForm('', () => { tab = 'attendance'; attendanceView = 'requests'; dirty = false; render(); }); } catch { toast('Requests are available after the HR server restarts.'); } };
  }
  async function clock(kind, button, extra = { mode: 'office', reason: '' }) {
    button.disabled = true; button.textContent = 'Getting your location…'; dirty = true;
    try {
      if (!navigator.geolocation) throw new Error('This browser does not support location capture. Contact HR.');
      if (!pendingClock || pendingClock.kind !== kind || pendingClock.mode !== extra.mode) {
        const location = await capturePosition();
        pendingClock = { kind, ...extra, connection: connectionInfo(), requestId: crypto.randomUUID(), latitude: location.coords.latitude, longitude: location.coords.longitude, accuracy: location.coords.accuracy, capturedAt: new Date(location.timestamp).toISOString() };
      }
      const recordedAt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
      await clockApi(pendingClock); pendingClock = null; dirty = false; await refresh(); render();
      confirmBox(`Time ${kind} submitted`, `Your <strong>${extra.mode === 'outside' ? 'off-site work ' : ''}time ${kind}</strong> at <strong>${recordedAt}</strong> was recorded with your location${extra.mode === 'outside' ? ' and your reason' : ''}.${kind === 'in' ? '<br>Remember to time out at the end of your shift.' : '<br>Thank you, have a good rest!'}`);
    } catch (error) {
      if (!/fetch|network|connect/i.test(error.message)) pendingClock = null; dirty = false; button.disabled = false;
      // Late time in not yet explained (Dec 3, 2026): explain first, then the same time out is recorded.
      if (/^Late explanation:/.test(error.message)) { button.textContent = `Time ${kind}`; lateExplainDialog(error.message, () => clock(kind, button, extra)); return; }
      // Time out more than 1 hour after the schedule (Dec 1, 2026): ask the overtime reason, then record the time out with it.
      if (/^Overtime reason:/.test(error.message)) {
        button.textContent = `Time ${kind}`;
        openDialog('Reason for your overtime', `<form id="ot-reason" class="dialog-body"><p>${esc(error.message.replace(/^Overtime reason:\s*/, ''))}</p><label class="field">Overtime reason<textarea name="reason" rows="3" minlength="5" maxlength="500" required placeholder="e.g. Drove the client from Makati back to BGC"></textarea></label><p class="legend">It is sent to HR as an overtime application for approval.</p><div class="dialog-actions"><button class="primary">Submit time out</button></div></form>`);
        dialog.querySelector('#ot-reason').onsubmit = ev => { ev.preventDefault(); const overtimeReason = String(new FormData(ev.target).get('reason') || '').trim(); dialog.close(); clock(kind, button, { ...extra, overtimeReason }); };
        return;
      }
      // Flexible time outside office hours: ask for the reason, then record the same time in / out with it.
      if (extra.mode === 'office' && /^Flexible time:/.test(error.message)) {
        button.textContent = `Time ${kind}`;
        openDialog(`Reason for your time ${kind}`, `<form id="flex-reason" class="dialog-body"><p>${esc(error.message)}</p><label class="field">Reason<textarea name="reason" rows="3" minlength="5" maxlength="500" required placeholder="e.g. Event at SMX, call time 2:00 PM"></textarea></label><div class="dialog-actions"><button class="primary">Submit time ${kind}</button></div></form>`, '<div class="dialog-foot"><button data-close>Cancel</button></div>');
        dialog.querySelector('#flex-reason').onsubmit = ev => { ev.preventDefault(); const reason = String(new FormData(ev.target).get('reason') || '').trim(); dialog.close(); clock(kind, button, { mode: 'office', reason }); };
        return;
      }
      // Not at the office: say so plainly and offer the Off-site work time in / out (with a reason).
      if (extra.mode === 'office' && /authorized office Wi-Fi|not at the office/i.test(error.message)) {
        button.textContent = `Time ${kind}`;
        // Nov 24, 2026: no extra box: the Off-site work time in / out opens at once (reason, location and address).
        toast('Not connected to the office Wi-Fi: continue with Off-site work.');
        offsiteDialog(kind, extra.overtimeReason || '');
        return;
      }
      toast(error.message); button.textContent = `Retry time ${kind}`;
      if (/open time-in|time-in before time-out/i.test(error.message)) { await refresh(); render(); }
    }
  }
  // Live GPS for off-site work: listen to the device's readings and stop at the first one within the accuracy goal;
  // after WATCH_MS take the best reading so far (a reading above the limit is still recorded but flagged for HR).
  // With no reading at all, one standard-accuracy attempt follows. Usually 2-8 seconds instead of up to 30.
  const GPS_GOAL_METERS = 50, WATCH_MS = 8000;
  function watchBestPosition({ onProgress = () => {} } = {}) {
    return new Promise((resolve, reject) => {
      let best = null, done = false, id = null;
      const finish = (ok, value) => { if (done) return; done = true; clearTimeout(timer); if (id !== null) navigator.geolocation.clearWatch(id); (ok ? resolve : reject)(value); };
      const timer = setTimeout(() => {
        if (best) { finish(true, best); return; }
        if (id !== null) { navigator.geolocation.clearWatch(id); id = null; }
        navigator.geolocation.getCurrentPosition(position => finish(true, position), error => finish(false, geoError(error)), { enableHighAccuracy: false, maximumAge: 0, timeout: 10000 });
      }, WATCH_MS);
      id = navigator.geolocation.watchPosition(position => {
        if (!best || position.coords.accuracy < best.coords.accuracy) best = position;
        onProgress(best.coords.accuracy);
        if (best.coords.accuracy <= GPS_GOAL_METERS) finish(true, best);
      }, error => { if (error?.code === 1) finish(false, geoError(error)); }, { enableHighAccuracy: true, maximumAge: 0, timeout: WATCH_MS });
    });
  }
  // Off-site work time in / out. GPS (high accuracy) -> the server finds the readable address -> the employee checks it,
  // may correct the wording (never the coordinates), confirms, and submits. Nothing is recorded until then.
  const OFFSITE_PURPOSES = ['Client meeting', 'Field work / site visit', 'Bank or government errand', 'Delivery or pick-up', 'Training or seminar', 'Work from home (approved)', 'Company event', 'Other'];
  // Explain a late time in before time out (Dec 3, 2026, HR). The server message names the date as [YYYY-MM-DD].
  function lateExplainDialog(message, after) {
    const date = (message.match(/\[(\d{4}-\d{2}-\d{2})\]/) || [])[1] || '';
    const text = message.replace(/^Late explanation:\s*/, '').replace(/\[\d{4}-\d{2}-\d{2}\]\s*/, '');
    openDialog('Explain your late time in', `<form id="late-explain" class="dialog-body"><p>${esc(text.charAt(0).toUpperCase() + text.slice(1))}</p><label class="field">Reason<select name="reason" required><option value="">Choose a reason…</option>${EXPLANATION_REASONS.map(r => `<option>${esc(r)}</option>`).join('')}<option value="Other">Other (please specify)</option></select></label><label class="field hidden" data-le-other>Other reason<input name="reasonOther" maxlength="200"></label><label class="field">Explanation<textarea name="explanation" rows="3" required minlength="3" maxlength="2000" placeholder="What happened?"></textarea></label><p class="legend">Accepted automatically (the late time is still deducted). Your time out is recorded right after.</p><p class="form-error" data-le-error hidden></p><div class="dialog-actions"><button class="primary">Send explanation and time out</button></div></form>`, '<div class="dialog-foot"><button data-close>Cancel</button></div>');
    const form = dialog.querySelector('#late-explain'), other = form.querySelector('[data-le-other]'), error = form.querySelector('[data-le-error]');
    form.elements.reason.onchange = () => { const show = form.elements.reason.value === 'Other'; other.classList.toggle('hidden', !show); form.elements.reasonOther.required = show; };
    form.onsubmit = async ev => {
      ev.preventDefault();
      const values = Object.fromEntries(new FormData(form)), reason = values.reason === 'Other' ? String(values.reasonOther || '').trim() : values.reason;
      const submit = form.querySelector('button.primary'); submit.disabled = true;
      try {
        if (!date) throw new Error('The date could not be read. Use Attendance → Explanations, then time out again.');
        if (reason.length < 3) throw new Error('Type the other reason (at least 3 characters).');
        await api('/me/explanations', { date, reason, explanation: String(values.explanation || '').trim(), requestedOffset: 0, documentId: '' });
        dialog.close(); toast('Explanation sent to HR.'); after();
      } catch (e) { error.textContent = e.message; error.hidden = false; submit.disabled = false; }
    };
  }
  function offsiteDialog(kind, overtimeReason = '') {
    let reading = null, found = null;
    dirty = true;
    openDialog(`Off-site work time ${kind}`, `<form class="dialog-body form-grid" id="oof-form">
      <label class="field full">Purpose<select name="purpose" required><option value="">Choose the purpose…</option>${OFFSITE_PURPOSES.map(x => `<option>${x}</option>`).join('')}</select></label>
      <label class="field full">Reason / details<textarea name="details" required minlength="3" maxlength="450" placeholder="e.g. Meeting with ABC Corp. until 3 PM"></textarea></label>
      ${kind === 'out' ? `<label class="field full" data-ot-reason ${overtimeReason ? '' : 'hidden'}>Overtime reason <small>your time out is more than 1 hour after your schedule; sent to HR for approval</small><textarea name="overtimeReason" minlength="5" maxlength="500" placeholder="e.g. Drove the client from Makati back to BGC">${esc(overtimeReason)}</textarea></label>` : ''}
      <div class="full oof-loc" data-oof-loc><p class="muted">Getting your exact location…</p></div>
      <label class="full oof-confirm"><input type="checkbox" name="confirm" required disabled> I confirm this is my current location</label>
      <p class="full oof-error" data-oof-error hidden></p>
      <button class="primary full" type="submit" disabled>Submit off-site time ${kind}</button></form>`, '<div class="dialog-foot"><button data-close>Cancel</button></div>');
    const form = dialog.querySelector('#oof-form'), box = form.querySelector('[data-oof-loc]'), confirm = form.elements.confirm, submit = form.querySelector('button[type="submit"]'), errorBox = form.querySelector('[data-oof-error]');
    dialog.addEventListener('close', () => { dirty = false; }, { once: true });
    const showError = message => { errorBox.textContent = message; errorBox.hidden = !message; };
    const ready = () => { submit.disabled = !(reading && confirm.checked && (found?.formatted || form.elements.address?.value.trim())); };
    async function locate() {
      reading = null; found = null; confirm.checked = false; confirm.disabled = true; ready(); showError('');
      box.innerHTML = '<p class="muted">Getting your exact location… allow location access if asked.</p>';
      try {
        if (!navigator.geolocation) throw new Error('This browser cannot capture your location. Use another browser or contact HR.');
        const position = await watchBestPosition({ onProgress: accuracy => { box.innerHTML = `<p class="muted">Getting your exact location… ±${Math.round(accuracy)} m${accuracy > GPS_GOAL_METERS ? ' (improving)' : ''}</p>`; } });
        reading = { latitude: position.coords.latitude, longitude: position.coords.longitude, accuracy: position.coords.accuracy, capturedAt: new Date(position.timestamp).toISOString() };
        box.innerHTML = '<p class="muted">Finding the street address…</p>';
        found = await api('/me/locate', { latitude: reading.latitude, longitude: reading.longitude, accuracy: reading.accuracy })
          .catch(error => ({ formatted: '', error: `Address lookup failed (${error.message}).`, accuracy: Math.round(reading.accuracy), limit: 50, lowAccuracy: reading.accuracy > 50 }));
      } catch (error) {
        reading = null;
        box.innerHTML = `<p class="oof-warn">${esc(error.message)}</p><button type="button" class="small" data-oof-retry>Try again</button>`;
        return;
      }
      const x = reading.longitude, y = reading.latitude, bounds = [x - .002, y - .002, x + .002, y + .002].join(',');
      const missing = found.missing?.length ? `<p class="oof-warn">The map service did not return the ${esc(found.missing.join(', '))}. Check the address and add what is missing.</p>` : '';
      box.innerHTML = `<p class="oof-label">Off-site location</p>
        ${found.formatted ? `<p class="oof-address" data-oof-address>${esc(found.formatted)}</p>${missing}<button type="button" class="small" data-oof-correct>Correct the address</button>` : `<p class="oof-warn">${esc(found.error || 'No address was found for this location.')} Type the full address where you are; HR will review it against your GPS reading.</p>`}
        <textarea name="address" maxlength="450" rows="3" ${found.formatted ? 'hidden' : 'required'} placeholder="Unit / floor, building, street, barangay, city, province">${esc(found.formatted || '')}</textarea>
        <p class="legend">GPS ${y.toFixed(6)}, ${x.toFixed(6)} · accuracy ±${esc(found.accuracy)} m${found.source ? ` · address from ${esc(found.source)}` : ''}</p>
        ${found.lowAccuracy ? `<p class="oof-warn">Accuracy ±${esc(found.accuracy)} m is above the ${esc(found.limit)} m limit. Move to an open area or near a window and try again; if you submit anyway, HR will be asked to review it.</p>` : ''}
        <div class="loc-map"><iframe class="attendance-map" title="Your location" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bounds)}&amp;layer=mapnik&amp;marker=${encodeURIComponent(`${y},${x}`)}"></iframe></div>
        <button type="button" class="small" data-oof-retry>Detect my location again</button>`;
      confirm.disabled = false; ready();
    }
    form.addEventListener('click', event => {
      if (event.target.closest('[data-oof-retry]')) locate();
      if (event.target.closest('[data-oof-correct]')) { const area = form.elements.address; area.hidden = false; area.focus(); event.target.closest('[data-oof-correct]').remove(); }
    });
    form.addEventListener('input', ready); form.addEventListener('change', ready);
    form.onsubmit = async event => {
      event.preventDefault();
      if (!reading) { showError('Your location has not been captured yet.'); return; }
      const f = new FormData(form), reason = `${String(f.get('purpose') || '').trim()} — ${String(f.get('details') || '').trim()}`;
      const typed = String(f.get('address') || '').trim();
      submit.disabled = true; submit.textContent = 'Submitting…'; showError('');
      try {
        const otBox = form.elements.overtimeReason, ot = otBox && !otBox.closest('[hidden]') ? String(otBox.value || '').trim() : overtimeReason;
        await clockApi({ kind, requestId: crypto.randomUUID(), ...reading, mode: 'outside', reason, address: typed && typed !== found?.formatted ? typed : '', addressConfirmed: true, connection: connectionInfo(), ...(ot ? { overtimeReason: ot } : {}) });
        const recordedAt = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit', hour12: true }).format(new Date());
        dialog.close(); dirty = false; await refresh(); render();
        confirmBox(`Off-site time ${kind} submitted`, `Your <strong>off-site work time ${kind}</strong> at <strong>${recordedAt}</strong> was recorded at:<br><strong>${esc(typed || found?.formatted || '')}</strong>`);
      } catch (error) {
        // Time out more than 1 hour after the schedule: show the overtime reason box in this form.
        const otWrap = form.querySelector('[data-ot-reason]');
        if (/^Late explanation:/.test(error.message)) { dialog.close(); lateExplainDialog(error.message, () => toast('Explanation sent. Tap Time out again to record your off-site time out.')); return; }
        if (/^Overtime reason:/.test(error.message) && otWrap) { otWrap.hidden = false; otWrap.querySelector('textarea').required = true; otWrap.querySelector('textarea').focus(); }
        showError(/stale/i.test(error.message) ? 'Your location reading is more than 5 minutes old. Detect your location again, then submit.' : error.message.replace(/^Overtime reason:\s*/, 'Overtime: '));
        submit.textContent = `Submit off-site time ${kind}`; ready();
      }
    };
    locate();
  }
  // A server that has not been restarted since this screen changed rejects the new fields: send the earlier ones.
  const LEGACY_CLOCK_KEYS = ['kind', 'requestId', 'latitude', 'longitude', 'accuracy', 'capturedAt', 'mode', 'reason'];
  async function clockApi(payload) {
    try { return await api('/me/clock', payload); } catch (error) {
      if (!/unrecognized key/i.test(error.message)) throw error;
      return api('/me/clock', Object.fromEntries(Object.entries(payload).filter(([k]) => LEGACY_CLOCK_KEYS.includes(k))));
    }
  }
  // Attendance requests (loaded on first use, so the portal never depends on this file being served).
  let requestsModule = null;
  const requestsUi = async () => requestsModule || (requestsModule = (await import('./requests-ui.js')).createEmployeeRequests({ api, esc, openDialog, dialog, toast, confirmBox, onLeave: () => { tab = 'leave'; dirty = false; render(); preselectLeave(''); } }));
  // The browser's own report of the connection (Android Chrome); other browsers do not share it.
  function connectionInfo() { const c = navigator.connection; return c ? { type: String(c.type || '').slice(0, 30), effectiveType: String(c.effectiveType || '').slice(0, 10) } : null; }
  function map(event) {
    if (event.latitude === null) { toast('This HR correction has no device GPS reading. The original time-in remains in history.'); return; }
    const x = event.longitude, y = event.latitude, bounds = [Math.max(-180, x - .003), Math.max(-90, y - .003), Math.min(180, x + .003), Math.min(90, y + .003)].join(',');
    const pin = `https://www.google.com/maps/search/?api=1&query=${y},${x}`;
    openDialog('Time in / out location', `<div class="dialog-body loc-box"><p class="loc-when">${esc(event.workDate)} · ${esc(event.kind === 'out' ? 'Time out' : 'Time in')} ${esc(event.time)}${event.outOfOffice ? ' · <b>Off-site work</b>' : ''}</p>
      <p class="loc-place ${event.atOffice ? 'office' : ''}">📍 <span id="location-address">${esc(event.place || 'Finding the exact address…')}</span>${event.atOffice ? `<small>${event.onOfficeNetwork ? 'Office Wi-Fi' : 'At the office'}</small>` : ''}</p>
      <div class="loc-map"><iframe class="attendance-map" title="Pinned location" referrerpolicy="no-referrer" src="https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bounds)}&amp;layer=mapnik&amp;marker=${encodeURIComponent(`${y},${x}`)}"></iframe></div>
      <p class="loc-actions"><a class="button small" href="${pin}" target="_blank" rel="noopener noreferrer">Open pin in Google Maps</a></p>
      <p class="legend">Device accuracy ±${esc(event.accuracy)} m · recorded ${esc(stamp(event.recordedAt))} · GPS ${esc(y)}, ${esc(x)}${event.reason ? ` · Reason: ${esc(event.reason)}` : ''}</p></div>`, '<div class="dialog-foot"><button data-close>Close</button></div>');
    if (!event.place) {
      const box = dialog.querySelector('#location-address');
      api(`/location-address/${event.id}`, {}).then(result => { if (box.isConnected) box.textContent = result.address || result.message; }).catch(error => { if (box.isConnected) box.textContent = error.message; });
    }
  }
  // countsOnly: just the heading and today's counts (HR dashboard); each count opens the Live Attendance page.
  // Live attendance: count cards (click to filter), search + status / location filters, and one row per employee
  // with an initials badge, a status pill, time in / out, a location link, Details and a ⋮ menu of actions.
  const SVG = {
    all: '<path d="M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3Zm0 2c-2.7 0-6 1.3-6 3.5V19h12v-2.5C14 14.3 10.7 13 8 13Zm8 0c-.3 0-.7 0-1.1.1A4.4 4.4 0 0 1 16 16.5V19h6v-2.5c0-2.2-3.3-3.5-6-3.5Z"/>',
    present: '<path d="M12 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm0 2c-3.3 0-8 1.7-8 4.5V21h10.3a6 6 0 0 1-.3-2 6 6 0 0 1 .6-2.6A13 13 0 0 0 12 14Zm8.3 1.3-3.6 3.6-1.6-1.6-1.1 1.1 2.7 2.7 4.7-4.7Z"/>',
    late: '<path d="M12 3a9 9 0 1 0 9 9 9 9 0 0 0-9-9Zm0 16.2A7.2 7.2 0 1 1 19.2 12 7.2 7.2 0 0 1 12 19.2Zm.9-11.7h-1.8v5.1l4.4 2.6.9-1.5-3.5-2.1Z"/>',
    absent: '<path d="M10 12a4 4 0 1 0-4-4 4 4 0 0 0 4 4Zm0 2c-3.3 0-8 1.7-8 4.5V21h16v-2.5c0-2.8-4.7-4.5-8-4.5Zm12.3-5.9-1.4-1.4-1.9 1.9-1.9-1.9-1.4 1.4 1.9 1.9-1.9 1.9 1.4 1.4 1.9-1.9 1.9 1.9 1.4-1.4-1.9-1.9Z"/>',
    leave: '<path d="M20 7h-4V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2H4a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2Zm-10-2h4v2h-4Zm10 14H4v-5h6v2h4v-2h6Zm0-7H4V9h16Z"/>',
    missing: '<path d="M12 2 1 21h22Zm0 4.2L19.5 19h-15Zm-1 4.8v4h2v-4Zm0 5v2h2v-2Z"/>',
    check: '<path d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2Zm-1.4 14.6-4.2-4.2 1.4-1.4 2.8 2.8 5.8-5.8 1.4 1.4Z"/>',
    pin: '<path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 14.5 9 2.5 2.5 0 0 1 12 11.5Z"/>',
    doc: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Zm0 2.4L17.6 8H14ZM8 12h8v1.6H8Zm0 3.4h8V17H8Z"/>',
    search: '<path d="M10 3a7 7 0 1 0 4.2 12.6l5.1 5.1 1.4-1.4-5.1-5.1A7 7 0 0 0 10 3Zm0 2a5 5 0 1 1-5 5 5 5 0 0 1 5-5Z"/>',
    export: '<path d="M12 3 7 8l1.4 1.4L11 6.8V15h2V6.8l2.6 2.6L17 8Zm-7 13v4h14v-4h-2v2H7v-2Z"/>',
    dots: '<circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>',
  };
  const icon = (name, cls = '') => `<svg class="lv-ico ${cls}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${SVG[name]}</svg>`;
  const STATUS_LOOK = { Present: ['present', 'check'], Late: ['late', 'late'], Absent: ['absent', 'absent'], 'No time in': ['absent', 'absent'], 'Awaiting time in': ['idle', 'late'], 'On leave': ['leave', 'leave'], 'Missing time out': ['missing', 'missing'] };
  // One grouping for the live list, its cards and the dashboard tile (they add up to All, like Attendance → Daily).
  const liveGroup = e => (['Present', 'Late', 'On leave', 'Missing time out'].includes(e.status) ? e.status : ['Awaiting time in', 'No time in', 'Absent'].includes(e.status) ? 'No time in' : 'Other');
  const initialsOf = name => { const [last, first] = String(name).split(',').map(x => x.trim()); return `${(first || '').charAt(0)}${(last || '').charAt(0)}`.toUpperCase() || '?'; };
  // Search, status and location filters hide rows in place (no redraw, so typing is not interrupted).
  const filterLive = panel => {
    const q = panel.querySelector('[data-lv-search]').value.trim().toLowerCase(), st = panel.querySelector('[data-lv-status]').value, loc = panel.querySelector('[data-lv-loc]').value, co = panel.querySelector('[data-lv-company]')?.value || '';
    let shown = 0;
    for (const r of panel.querySelectorAll('[data-lv-row]')) { const ok = (!q || r.dataset.name.includes(q)) && (!st || r.dataset.status === st) && (!loc || r.dataset.loc === loc) && (!co || r.dataset.company === co); r.hidden = !ok; if (ok) shown++; }
    panel.querySelector('[data-lv-count]').textContent = `${shown} employee${shown === 1 ? '' : 's'} total`;
  };
  // Live attendance ⋯ menus close when anything else (or one of their items) is clicked.
  document.addEventListener('click', e => { document.querySelectorAll('.lv-more[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.lv-more-menu button')) d.open = false; }); });
  for (const type of ['input', 'change']) document.addEventListener(type, e => { const panel = e.target.closest?.('.lv'); if (panel && e.target.matches('[data-lv-search], [data-lv-status], [data-lv-loc], [data-lv-company]')) filterLive(panel); });
  // Live attendance → Reason: today's out-of-office, late explanation, leave and overtime reasons for one employee,
  // each with its explanation, attachment and leave proof.
  const PROOF = { required: 'HR asked for a document', submitted: 'Proof submitted · awaiting HR', verified: 'Proof confirmed by HR', rejected: 'New proof requested' };
  function showReasons(e) {
    const ICON = { 'out-of-office': '📍', flexible: '🕘', late: '⏰', leave: '🌴', overtime: '⏱️' };
    const block = r => `<section class="lv-reason-card"><div class="lv-reason-card-head"><strong>${ICON[r.kind] || '📝'} ${esc(r.title)}</strong>${r.status ? `<span class="badge ${r.status === 'Approved' ? '' : r.status === 'Rejected' ? 'rejected' : 'pending'}">${esc(r.status)}</span>` : ''}</div>
      <p class="lv-reason-label">${esc(r.label)}</p>${r.detail ? `<p class="legend">${esc(r.detail)}</p>` : ''}
      <p class="lv-reason-text">${r.explanation ? esc(r.explanation) : '<span class="legend">No further explanation given.</span>'}</p>
      ${r.kind === 'leave' && r.proof ? `<p class="legend">${esc(PROOF[r.proof] || r.proof)}${r.proofNote ? ` · ${esc(r.proofNote)}` : ''}</p>` : ''}
      ${r.documentId ? `<a class="button" href="/api/documents/${esc(r.documentId)}/content" target="_blank" rel="noopener">📎 ${r.kind === 'leave' ? 'View proof of leave' : 'View attachment'}</a>` : ''}</section>`;
    openDialog(`Reasons today · ${e.name}`, `<div class="dialog-body"><p class="sub">${esc(e.employeeId)} · ${esc(e.status)}${e.actualIn ? ` · in ${esc(e.actualIn)}` : ''}${e.actualOut ? ` · out ${esc(e.actualOut)}` : ''}</p>${(e.reasons || []).map(block).join('')}</div>`, '<div class="dialog-foot"><button class="primary" data-close>Close</button></div>');
  }
  function live(data, { countsOnly = false } = {}) {
    const statuses = ['All', 'Present', 'Late', 'No time in', 'On leave', 'Missing time out', 'Other'];
    const count = s => (s === 'All' ? data.employees.length : data.employees.filter(e => liveGroup(e) === s).length);
    const CARD = { All: ['all', 'All employees'], Present: ['present', 'Present'], Late: ['late', 'Late'], 'No time in': ['absent', 'No time in'], 'On leave': ['leave', 'On leave'], 'Missing time out': ['missing', 'Missing time out'], Other: ['leave', 'Rest day / holiday / other'] };
    const filtered = data.employees.filter(e => liveFilter === 'All' || liveGroup(e) === liveFilter);
    const located = e => !!(e.clockOut || e.clockIn) && (e.clockOut || e.clockIn).latitude !== null;
    const row = e => {
      const [look, pill] = STATUS_LOOK[e.status] || ['idle', 'late'], ev = e.clockOut || e.clockIn;
      // Live attendance shows today's attendance only; the one action kept is correcting a missing time out.
      const requests = e.status === 'Missing time out' && e.open ? [`<button class="lv-req" data-correct-clock="${esc(e.employeeId)}" data-date="${e.date}">Correct missing time out</button>`] : [];
      return `<tr data-lv-row data-name="${esc(`${e.name} ${e.employeeId}`.toLowerCase())}" data-status="${esc(e.status)}" data-loc="${located(e) ? 'yes' : 'no'}" data-company="${esc(e.department || '')}">
        <td><button class="lv-emp" data-profile="${esc(e.employeeId)}" title="Open 201 profile"><span class="lv-avatar lv-${look}">${esc(initialsOf(e.name))}</span><span><strong>${esc(e.name)}</strong><small>${esc(e.employeeId)}</small></span></button></td>
        <td><span class="lv-pill lv-${look}">${icon(pill)}${esc(e.status)}</span></td>
        <td class="lv-time">${e.autoPresent ? '<span class="lv-wfh" title="Work from home: present without time in / out">WFH</span>' : esc(e.actualIn || '—')}</td><td class="lv-time">${e.autoPresent ? '<span class="lv-muted">—</span>' : esc(e.actualOut || '—')}</td>
        <td>${located(e) ? `<button class="lv-loc" data-location="${esc(ev.id)}" title="${esc(ev.atOffice ? 'Office' : ev.place || 'View location')}">${icon('pin')}<span>View Location</span></button>` : '<span class="lv-muted">No location</span>'}</td>
        <td class="lv-reasons">${(e.reasons || []).length ? `<button class="lv-reason" data-live-reason="${esc(e.employeeId)}" title="View the explanation, attachments and proof">${(e.reasons || []).slice(0, 2).map(r => `<span class="lv-reason-chip lv-reason-${esc(r.kind)}">${esc(r.label)}</span>`).join('')}${e.reasons.length > 2 ? `<span class="lv-reason-more">+${e.reasons.length - 2}</span>` : ''}</button>` : '<span class="lv-muted">—</span>'}</td>
        <td class="lv-requests" data-lv-req="${esc(e.employeeId)}"><details class="lv-more"><summary aria-label="Actions for ${esc(e.name)}">${icon('dots')}</summary><div class="lv-more-menu">${requests.join('')}<button data-profile="${esc(e.employeeId)}">Open 201 file</button>${located(e) ? `<button data-location="${esc(ev.id)}">View location</button>` : ''}${(e.reasons || []).length ? `<button data-live-reason="${esc(e.employeeId)}">View reasons</button>` : ''}</div></details></td></tr>`;
    };
    const html = `<section class="panel live-panel lv">
      <div class="lv-head"><div class="lv-title"><i class="lv-ring" aria-hidden="true"></i><div><h2>Live Attendance</h2><p>Today's employee attendance</p></div></div><div class="lv-head-tools"><span class="lv-live"><i></i>Live</span><a class="lv-btn" href="/api/reports/daily-attendance.pdf?date=${esc(data.employees[0]?.date || '')}&view=1" target="_blank" rel="noopener">${icon('export')}Export</a></div></div>
      <div class="lv-cards">${statuses.map(s => `<button data-live-filter="${s}" class="lv-card${s === liveFilter ? ' active' : ''}"><span class="lv-card-ico lv-${CARD[s][0]}">${icon(CARD[s][0])}</span><span><strong>${count(s)}</strong><small>${CARD[s][1]}</small></span></button>`).join('')}</div>
      <div class="lv-filters"><label class="lv-search">${icon('search')}<input type="search" data-lv-search placeholder="Search name or employee ID" aria-label="Search name or employee ID"></label>
        <select data-lv-company aria-label="Subsidiary"><option value="">All subsidiaries</option>${[...new Set([...(data.companies || []), ...data.employees.map(e => e.department)].filter(Boolean))].sort().map(c => `<option>${esc(c)}</option>`).join('')}</select>
        <select data-lv-status aria-label="Status"><option value="">Status</option>${[...new Set(data.employees.map(e => e.status))].sort().map(s => `<option>${esc(s)}</option>`).join('')}</select>
        <select data-lv-loc aria-label="Location"><option value="">Location</option><option value="yes">With location</option><option value="no">No location</option></select></div>
      <div class="lv-table-wrap"><table class="lv-table"><thead><tr><th>Employee</th><th>Status</th><th>Time in</th><th>Time out</th><th>Location</th><th>Reason</th><th>Action</th></tr></thead><tbody>${filtered.map(row).join('') || '<tr><td colspan="7" class="empty">Nothing to show.</td></tr>'}</tbody></table></div>
      <p class="lv-foot" data-lv-count>${filtered.length} employee${filtered.length === 1 ? '' : 's'} shown${data.workforce ? ` · ${data.workforce.timekeeping} who time in, of ${data.workforce.active} active employees${data.workforce.notTimekeeping.length ? ` (not timekeeping: ${data.workforce.notTimekeeping.map(n => `${esc(n.name)} — ${esc(n.why)}`).join('; ')})` : ''}` : ''}</p></section>`;
    if (!countsOnly) return html;
    // Dashboard: today's attendance at a glance.
    const glance = { All: ['all', 'All'], Present: ['dot-green', 'Present'], Late: ['dot-amber', 'Late'], 'No time in': ['late', 'No time in'], 'On leave': ['leave', 'On leave'], 'Missing time out': ['missing', 'Missing time out'], Other: ['leave', 'Rest day / other'] };
    const when = new Date().toLocaleDateString('en-US', { timeZone: 'Asia/Manila', month: 'long', day: 'numeric', year: 'numeric' });
    return `<section class="panel db-live"><div class="db-live-head"><div><h2>Today's attendance <span class="lv-live"><i></i>Live</span></h2><p>Live attendance at a glance · ${esc(when)}</p></div><button class="db-open" data-nav="live">Open live attendance ↗</button></div><div class="db-live-stats">${statuses.map(s => { const [k, label] = glance[s]; return `<button data-nav="live" title="Open live attendance"><span class="db-live-label">${k.startsWith('dot') ? `<i class="db-dot ${k}"></i>` : icon(k)}${label}</span><strong>${count(s)}</strong></button>`; }).join('')}</div></section>`;
  }
  // HR / Admin: Attendance → Explanations. Late arrivals still waiting for the employee's explanation, explanations to
  // review (with the Review button), those sent back, and decisions already made.
  // view 'reviewed' (its own Attendance tab) shows only the decided explanations; the Explanations tab shows the rest.
  // Waiting for the Employee (Nov 26, 2026 design): clipboard header with the number of employees, red-headed table, late pills.
  // Paging of Waiting for the Employee (Dec 3, 2026 design): 10 rows a page, rows hidden (not removed) so the bell can still find them.
  const WFE_PAGE = 10;
  let waitingList = [];
  function wfePage(section, page) {
    const rows = [...section.querySelectorAll('[data-wfe-row]')], pages = Math.max(1, Math.ceil(rows.length / WFE_PAGE)), p = Math.min(Math.max(1, page), pages);
    rows.forEach((r, i) => { r.hidden = i < (p - 1) * WFE_PAGE || i >= p * WFE_PAGE; });
    const pager = section.querySelector('[data-wfe-pager]'); if (pager) pager.innerHTML = wfePager(p, rows.length);
  }
  function wfePager(p, total) {
    const pages = Math.max(1, Math.ceil(total / WFE_PAGE)), from = (p - 1) * WFE_PAGE + 1, to = Math.min(p * WFE_PAGE, total);
    const b = (page, label, aria, cls = '') => `<button type="button" class="${cls}" data-wfe-page="${page}" aria-label="${aria}"${page < 1 || page > pages || page === p ? ' disabled' : ''}>${label}</button>`;
    return `<span>Showing ${from}–${to} of ${total} record${total === 1 ? '' : 's'}</span><nav>${b(1, '«', 'First page')}${b(p - 1, '‹', 'Previous page')}${Array.from({ length: pages }, (_, i) => b(i + 1, i + 1, `Page ${i + 1}`, i + 1 === p ? 'on' : '')).join('')}${b(p + 1, '›', 'Next page')}${b(pages, '»', 'Last page')}</nav>`;
  }
  // Review a late arrival that has no explanation yet: the day's attendance and what happens next.
  function reviewWaiting(d) {
    openDialog('Late arrival without explanation', `<div class="dialog-body wfe-dialog"><p class="wfe-who"><strong>${esc(d.employeeName)}</strong> · ${esc(d.date)}</p><div class="expl-day" data-expl-day><span class="legend">Loading time in / out…</span></div><p class="legend">No explanation yet. The employee was notified and is asked for it in the portal (Attendance → Explanations). The late time follows the payroll lateness rules either way.</p></div>`, '<div class="dialog-foot"><button data-close>Close</button></div>');
    showExplanationDay(dialog.querySelector('[data-expl-day]'), d);
  }
  function waitingFor(data, day) {
    const g = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
    const I = { clip: g('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 13l2 2 4-4"/>'), people: g('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>'), cal: g('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), person: g('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'), clock: g('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), in: g('<path d="M10 17l5-5-5-5M15 12H3M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>'), hour: g('<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/>') };
    I.eye = g('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>');
    const th = (i, t) => `<th><span class="th-i">${i}${t}</span></th>`, people = new Set(data.due.map(d => d.employeeId || d.employeeName)).size;
    waitingList = data.due;
    return `<section class="wfe" data-expl-waiting><header class="ahd"><span class="ahd-ico">${I.clip}</span><div class="ahd-text"><h2>Waiting for the Employee</h2><p>Time in 15 minutes or more after the scheduled start of that day, with no explanation yet.</p></div><div class="ahd-count"><span>${I.people}</span><div><strong>${people}</strong><small>Employee${people === 1 ? '' : 's'}</small></div></div></header>
      <div class="table-wrap rtable"><table><thead><tr>${th(I.cal, 'Date')}${th(I.person, 'Employee')}${th(I.clock, 'Scheduled')}${th(I.in, 'Time In')}${th(I.hour, 'Late')}<th>Action</th></tr></thead><tbody>${data.due.map((d, i) => `<tr data-wfe-row="${i}"${i >= WFE_PAGE ? ' hidden' : ''}><td><span data-expl-date="${esc(d.date)}">${esc(day(d.date))}</span></td><td><strong>${esc(d.employeeName)}</strong></td><td>${esc(d.scheduledIn)}</td><td>${esc(d.timeIn)}</td><td><span class="wfe-late${d.lateMinutes >= 120 ? ' wfe-high' : ''}">${d.lateMinutes} min</span></td><td><button type="button" class="wfe-review" data-wfe-review="${i}">${I.eye}Review</button></td></tr>`).join('') || '<tr><td colspan="6" class="empty">Every late arrival has an explanation.</td></tr>'}</tbody></table></div>${data.due.length ? `<footer class="wfe-foot" data-wfe-pager>${wfePager(1, data.due.length)}</footer>` : ''}</section>`;
  }
  function explanationsSection(data, view = 'open') {
    explanationList = data.explanations;
    const name = id => data.names[id] || id, day = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
    const byStatus = st => data.explanations.filter(e => e.status === st);
    const card = (e, action = '') => `<div class="expl-hr"><p class="expl-who"><strong>${esc(name(e.employeeId))}</strong> <small>${esc(e.employeeId)}</small></p>${explanationCard(e, 'hr')}${action}</div>`;
    const reviewed = data.explanations.filter(e => ['approved', 'rejected'].includes(e.status));
    // Reviewed (Nov 26, 2026 design): header with a clipboard and the total, one card per employee (initials, name, ID)
    // holding each decided explanation: date | reason, outcome chip, explanation, HR decision line.
    if (view === 'reviewed') {
      const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
      const CAL = svg('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), PEOPLE = svg('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>'), CHECK = svg('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>'), X = svg('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>');
      const initials = n => { const [last, first] = String(n).split(',').map(x => x.trim()); return `${(first || last || '?')[0]}${first ? last[0] : ''}`.toUpperCase(); };
      const auto = e => e.autoApproved && !e.hrReviewedAt;
      const chip = e => (e.status === 'rejected' ? `<span class="rv-chip rv-no">${X}Rejected</span>` : `<span class="rv-chip ${e.outcome === 'excused' ? 'rv-ok' : 'rv-late'}">${CHECK}${e.outcome === 'excused' ? 'Late excused' : auto(e) ? 'Late confirmed · automatic' : 'Late confirmed'}</span>`);
      const item = e => `<article class="rv-item"><header><span class="rv-date">${CAL}${esc(e.date)}</span><i class="rv-sep"></i><strong>${esc(e.reason)}</strong>${chip(e)}</header><p>${esc(e.explanation)}</p><p class="rv-decision">${PEOPLE}<span>${auto(e) ? `Accepted automatically: ${e.lateMinutes ?? e.approvedOffset} min late (time in ${esc(e.timeIn || '—')}, schedule ${esc(e.scheduledIn || '—')})` : `HR decision: ${esc(e.note || '—')}`}</span>${e.status === 'approved' ? `<small>· ${e.outcome === 'excused' ? 'Late excused' : `Late confirmed, offset ${e.approvedOffset} min${auto(e) ? ' for the record only; late still deducted from 15 min' : ''}`}</small>` : ''}${auto(e) ? `<button class="small" data-review-explanation="${esc(e.id)}">Change decision</button>` : ''}</p></article>`;
      const groups = [...reviewed.reduce((m, e) => m.set(e.employeeId, [...(m.get(e.employeeId) || []), e]), new Map())];
      return `<section class="rv"><header class="rv-head"><span class="rv-head-ico">${svg('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 13l2 2 4-4"/>')}</span><div><h2>Reviewed</h2><p>Late arrival explanations accepted automatically or decided by HR. HR can change an automatic decision.</p></div><div class="rv-total"><span>${svg('<path d="m6 12.5 4 4 8-9"/>')}</span><div><strong>${reviewed.length}</strong><small>Total Reviewed</small></div></div></header>
        ${groups.map(([id, list]) => `<section class="rv-emp"><div class="rv-who"><i>${esc(initials(name(id)))}</i><div><strong>${esc(name(id))}</strong><small>${esc(id)}</small></div></div>${list.map(item).join('')}</section>`).join('') || '<p class="rv-empty">Nothing to show yet.</p>'}</section>`;
    }
    return `<section class="panel nv-panel nv-i-clip nv-expl" data-expl-review><div class="panel-head"><div><h2>To review</h2><p class="legend">Explanations submitted by employees.</p></div><span class="badge pending">${byStatus('pending').length}</span></div>
        <div class="panel-body expl-list">${byStatus('pending').map(e => card(e, `<button class="primary small" data-review-explanation="${esc(e.id)}">Review</button>`)).join('') || '<p class="muted">Nothing to review.</p>'}</div></section>
      ${waitingFor(data, day)}
      ${byStatus('returned').length ? `<section class="panel nv-panel nv-i-reply nv-expl"><div class="panel-head"><div><h2>Sent back to the employee</h2><p class="legend">Waiting for the employee's reply.</p></div></div><div class="panel-body expl-list">${byStatus('returned').map(e => card(e)).join('')}</div></section>` : ''}`;
  }
  // Opens the leave form with a type chosen, e.g. the dashboard's unpaid leave / absence shortcut.
  function preselectLeave(typeId, attempts = 20) {
    const select = document.querySelector('[data-employee-leave] [name="typeId"]');
    if (!select) { if (attempts) setTimeout(() => preselectLeave(typeId, attempts - 1), 100); return; }
    if ([...select.options].some(o => o.value === typeId)) { select.value = typeId; select.dispatchEvent(new Event('change', { bubbles: true })); }
    select.closest('form').scrollIntoView({ behavior: 'smooth', block: 'start' });
    select.closest('form').querySelector('[name="startDate"]')?.focus({ preventScroll: true });
  }
  async function click(button, employeeData, liveData) {
    if (button.dataset.portalTab) {
      // Older links point at the merged sections; open the Attendance tab at that section.
      const section = ['explanations', 'documents'].includes(button.dataset.portalTab) ? button.dataset.portalTab : null;
      if (section) attendanceView = section; else if (button.dataset.portalTab === 'attendance') attendanceView = 'history';
      // My profile & 201 file (one page): 201 document links open its Documents sub-tab, everything else the Profile.
      let target = button.dataset.portalTab;
      if (target === 'cases') { ctx.portalHr?.showCases?.(); target = 'memos'; } else if (target === 'memos') ctx.portalHr?.showMemos?.();
      if (target === 'files201') { ctx.portalHr?.showDocuments?.(); target = 'profile201'; } else if (['profile201', 'datasheet'].includes(target)) { ctx.portalHr?.showProfile?.(); target = 'profile201'; }
      tab = section ? 'attendance' : target; dirty = false; render(); window.scrollTo({ top: 0 });
    }
    if (button.dataset.calNav) { const [y, m] = (calMonth || today().slice(0, 7)).split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + Number(button.dataset.calNav), 1)); calMonth = d.toISOString().slice(0, 7); calDay = ''; render(); return; }
    if (button.dataset.lvNav) { const [y, m] = (lvMonth || today().slice(0, 7)).split('-').map(Number), d = new Date(Date.UTC(y, m - 1 + Number(button.dataset.lvNav), 1)); lvMonth = d.toISOString().slice(0, 7); lvDay = ''; render(); return; }
    if (button.dataset.lvDay) { lvDay = lvDay === button.dataset.lvDay ? '' : button.dataset.lvDay; render(); app.querySelector('.lv-cal')?.scrollIntoView({ block: 'nearest' }); return; }
    if (button.dataset.calDay) { calDay = button.dataset.calDay; render(); return; }
    if (button.dataset.attendanceView) { attendanceView = button.dataset.attendanceView; dirty = false; render(); }
    if (button.dataset.attendanceJump) { attendanceView = button.dataset.attendanceJump; dirty = false; render(); }
    if (button.hasAttribute('data-ar-request')) { try { (await requestsUi()).openForm('', () => { tab = 'attendance'; attendanceView = 'requests'; dirty = false; render(); }); } catch { toast('Requests are available after the HR server restarts.'); } return; }
    if (button.hasAttribute('data-file-overtime')) { tab = 'overtime201'; dirty = false; render(); window.scrollTo({ top: 0 }); return; }   // the overtime tab opens with the application form
    if (button.hasAttribute('data-file-unpaid')) { tab = 'leave'; dirty = false; render(); preselectLeave(''); /* opens the leave form; the employee picks the leave type */ }
    if (button.dataset.clock) { punchClick(button.dataset.clock, button); return; }
    if (button.hasAttribute('data-net-recheck')) { const fresh = await api('/me/dashboard'); await refresh(); render(); toast(fresh.network?.office ? 'Connected to the office Wi-Fi.' : 'Still not on the office Wi-Fi.'); return; }
    if (button.dataset.cancelLeave) { await api(`/me/leaves/${button.dataset.cancelLeave}/cancel`, {}); await refresh(); render(); confirmBox('Leave request cancelled', 'Your pending leave request was cancelled. No leave credits were used.'); }
    if (button.dataset.ownPayslip) { currentPayslip = await api(`/me/payslips/${button.dataset.ownPayslip}`); render(); }
    if (button.dataset.liveReason) { const person = liveData?.employees?.find(x => x.employeeId === button.dataset.liveReason); if (person) showReasons(person); return; }
    if (button.dataset.location) { const event = [...(historyOverride || employeeData?.history || []), ...(liveData?.history || [])].find(e => e.id === button.dataset.location); if (event) map(event); }
    if (button.hasAttribute('data-earlier-history')) { const current = historyOverride || employeeData.history; const earlier = await api(`/me/history?before=${encodeURIComponent(current.at(-1).id)}`); historyOverride = [...current, ...earlier]; historyEnd = earlier.length < 200; render(); }
    if (button.dataset.liveFilter) { liveFilter = button.dataset.liveFilter; render(); }
    if (button.dataset.wfePage) { wfePage(button.closest('[data-expl-waiting]'), Number(button.dataset.wfePage)); return; }
    if (button.dataset.wfeReview) { const d = waitingList[Number(button.dataset.wfeReview)]; if (d) reviewWaiting(d); return; }
    if (button.dataset.reviewExplanation) {
      const explanation = explanationList.find(e => e.id === button.dataset.reviewExplanation);
      // Dec 3, 2026 design: navy header, quoted explanation, icon tiles for the day, icon labels.
      const thread = (explanation.comments || []).map(c => `<div class="expl-comment ${c.side}"><strong>${c.side === 'hr' ? 'HR' : 'Employee'}</strong> · <small>${esc(stamp(c.at))}</small><p>${esc(c.text)}</p></div>`).join('');
      openDialog('Review Attendance Explanation', `<form id="explanation-review"><div class="dialog-body erv-body">
        <div class="erv-top"><article class="erv-card"><header>${ERV_ICON.person}<span class="erv-what"><strong>${esc(explanation.date)}</strong><span class="erv-dot">•</span><strong>${esc(explanation.reason)}</strong></span><span class="erv-status">${ERV_ICON.clock}${explanation.autoApproved && !explanation.hrReviewedAt ? 'Accepted automatically · Late confirmed' : 'Waiting for HR review'}</span></header><blockquote class="erv-quote">${ERV_ICON.quote}<p>${esc(explanation.explanation)}</p></blockquote>${thread}</article>
        <div class="expl-day" data-expl-day><span class="legend">Loading time in / out…</span></div></div>
        <div class="erv-row"><label class="field erv-field"><span class="erv-label">${ERV_ICON.scale}Decision <b>*</b></span><span class="erv-select">${ERV_ICON.check}<select name="status" data-expl-decision><option value="approved">Late confirmed — explanation accepted, late time stands (less any offset)</option><option value="excused">Late excused — no lateness counted that day</option><option value="rejected">Reject</option><option value="returned">Send back to the employee with a comment</option></select></span></label>
        <label class="field erv-field"><span class="erv-label">${ERV_ICON.minus}Approved offset (minutes)</span><input name="approvedOffset" type="number" value="${esc(explanation.autoApproved ? explanation.approvedOffset : (explanation.requestedOffset ?? 0))}" min="0" max="1440" required></label></div>
        <label class="field erv-field erv-note"><span class="erv-label">${ERV_ICON.pen}<span data-note-label>Review reason</span> <b>*</b></span><textarea name="note" rows="3" required minlength="3" maxlength="2000" placeholder="Enter your review notes or remarks…"></textarea></label>
        </div><div class="dialog-foot"><button type="button" data-close>${ERV_ICON.undo}Cancel</button><button class="primary">${ERV_ICON.tick}Save decision</button></div></form>`, '');
      dialog.classList.add('erv-dialog');
      dialog.querySelector('.dialog-head h2').insertAdjacentHTML('afterbegin', ERV_ICON.head);
      dialog.querySelector('.dialog-head h2').insertAdjacentHTML('beforeend', '<small>Verify the employee’s explanation and make a decision.</small>');
      dialog.querySelector('form').onsubmit = async event => { event.preventDefault(); const values = Object.fromEntries(new FormData(event.target)); try { if (values.status === 'returned') await api(`/explanations/${explanation.id}/return`, { comment: values.note }); else await api(`/explanations/${explanation.id}/review`, { ...values, ...(values.status === 'excused' ? { status: 'approved', outcome: 'excused', approvedOffset: 0 } : { approvedOffset: Number(values.approvedOffset) }) }); dialog.close(); toast(values.status === 'returned' ? 'Sent back to the employee with your comment.' : 'Decision saved.'); await refresh(); render(); } catch (error) { toast(error.message); } };
      showExplanationDay(dialog.querySelector('[data-expl-day]'), explanation);
      const decision = dialog.querySelector('[data-expl-decision]'), offsetBox = dialog.querySelector('[name=approvedOffset]');
      decision.onchange = () => { const back = decision.value === 'returned', noOffset = back || decision.value === 'excused' || decision.value === 'rejected'; offsetBox.closest('label').classList.toggle('hidden', noOffset); offsetBox.required = !noOffset; dialog.querySelector('[data-note-label]').textContent = back ? 'Comment to the employee' : 'Review reason'; };
    }
    if (button.dataset.correctClock) {
      const employeeId = button.dataset.correctClock, date = button.dataset.date;
      openDialog('Correct missing time out', `<form id="clock-correction"><div class="dialog-body form-grid"><p>${esc(employeeId)} · ${date}<br>The original GPS time-in remains unchanged. Review unpaid breaks before payroll approval.</p>${field('timeOut', 'Corrected time out', 'time', '', 'required')}<label class="field"><input type="checkbox" name="endNextDay">Time out is the following day</label>${field('reason', 'Correction reason', 'text', '', 'required minlength="3" maxlength="2000"')}</div><div class="dialog-foot"><button type="button" data-close>Cancel</button><button class="primary">Save correction</button></div></form>`, '');
      dialog.querySelector('form').onsubmit = async event => { event.preventDefault(); const form = event.target; try { await api('/live/correct', { employeeId, date, timeOut: form.elements.timeOut.value, endNextDay: form.elements.endNextDay.checked, reason: form.elements.reason.value }); dialog.close(); await refresh(); render(); } catch (error) { toast(error.message); } };
    }
  }
  // Forgot password. With `token` (from an emailed link) only the new-password step is shown.
  function recovery(token = '') {
    const requestStep = `<p>Enter your username, Employee ID or registered email. We will email a one-time reset link to the email registered on your account.</p><form id="request-recovery" autocomplete="off">${field('identifier', 'Username, Employee ID or email', 'text', '', 'required maxlength="80" autocomplete="username" autocapitalize="none" spellcheck="false"')}<button class="primary">Email me a reset link</button></form><p class="legend">No email on file, or it did not arrive? HR will verify your identity and give you a one-time reset code.</p><hr><h3>Have a reset code from HR?</h3>`;
    const resetStep = `<form id="redeem-recovery" autocomplete="off">${token ? `<p>Choose a new password for your account. The link works once.</p><input type="hidden" name="token" value="${esc(token)}">` : field('token', 'One-time reset code', 'text', '', 'required maxlength="64" autocomplete="one-time-code" autocapitalize="none" spellcheck="false"')}${field('password', 'New password (at least 9 characters)', 'password', '', 'required minlength="9" maxlength="200" autocomplete="new-password"')}${field('confirm', 'Confirm new password', 'password', '', 'required minlength="9" maxlength="200" autocomplete="new-password"')}<button class="primary">Reset password</button></form>`;
    openDialog(token ? 'Set a new password' : 'Forgot password', `<div class="dialog-body">${token ? '' : requestStep}${resetStep}</div>`, '<div class="dialog-foot"><button data-close>Close</button></div>');
    dialog.querySelector('#request-recovery')?.addEventListener('submit', async event => { event.preventDefault(); try { const result = await api('/recovery/request', Object.fromEntries(new FormData(event.target))); toast(result.message); } catch (e) { toast(e.message); } });
    dialog.querySelector('#redeem-recovery').onsubmit = async event => {
      event.preventDefault();
      const { token: code, password, confirm } = Object.fromEntries(new FormData(event.target));
      if (password !== confirm) { toast('The two passwords do not match.'); return; }
      try { await api('/recovery/reset', { token: code.trim(), password }); dialog.close(); toast('Password reset. Sign in with your new password.'); } catch (e) { toast(e.message); }
    };
  }
  async function accountTools(user, users) {
    const container = document.createElement('section'); container.className = 'portal-account-tools';
    const requests = user.role === 'admin' ? await api('/recovery/requests') : [];
    container.innerHTML = `<div class="acc-boxes">${user.role === 'employee' ? '<details class="acc-box" data-phones-box><summary><span class="acc-icon">📱</span><span><strong>Fingerprint sign-in</strong><small>Your registered phone and fingerprint</small></span></summary><div data-phones>Loading…</div></details>' : ''}${user.role !== 'admin' ? '<details class="acc-box" data-feishu-box hidden><summary><span class="acc-icon">💬</span><span><strong>Feishu sign-in</strong><small>Sign in with your Feishu account</small></span></summary><div data-feishu-link>Loading…</div></details>' : ''}<details class="acc-box"><summary><span class="acc-icon">🔐</span><span><strong>Two-factor authentication</strong><small>${user.mfaEnabled ? 'On' : 'Off'} · authenticator app</small></span></summary><form id="mfa-form" class="form-grid">${field('password', 'Current password', 'password', '', 'required autocomplete="current-password"')}<label class="field">Action<select name="action">${user.mfaEnabled ? '<option value="disable">Disable two-factor authentication</option>' : '<option value="begin">Generate setup key</option><option value="confirm">Confirm setup key</option>'}</select></label>${field('code', 'Authenticator code', 'text', '', 'inputmode="numeric" maxlength="6" autocomplete="one-time-code"')}<button class="primary">Update two-factor settings</button></form><div id="mfa-result" class="secret-result"></div></details>${user.role === 'admin' ? `<details class="acc-box"><summary><span class="acc-icon">🔑</span><span><strong>Employee access &amp; recovery</strong><small>${users.length} accounts · reset password, delete</small></span></summary>${requests.length ? `<div class="notice">Recovery requested: ${requests.map(r => esc(r.username)).join(', ')}</div>` : ''}<label class="inline-check reset-mfa"><input id="reset-mfa" type="checkbox"> Also reset the authenticator (only after verifying a lost device)</label><div class="account-table">${table(['Complete name', 'Reset email', 'Access', 'Actions'], users.map(u => [`<strong>${esc(u.name || u.username)}</strong>`, u.resetEmail ? esc(u.resetEmail) : '<small>None — recovery goes to HR</small>', (u.disabled ? '<span class="badge neutral">Disabled</span>' : '<span class="badge">Enabled</span>') + (u.signedIn ? '<small class="signed-in">● Signed in on a device</small>' : ''), `<span class="account-actions"><button class="small" data-user-reset="${esc(u.id)}" title="Issues a one-time code (15 minutes) the person uses to set a new password">Reset password</button>${u.role === 'employee' ? `<button class="small" data-user-phones="${esc(u.id)}" title="Lost phone with no fingerprint on the new one: clears the registered phones; the next phone the person signs in on becomes the registered phone">Reset phones</button>` : ''}${u.id !== user.id ? `<button class="small danger" data-user-delete="${esc(u.id)}" data-username="${esc(u.username)}">Delete account</button>` : ''}</span>`]))}</div><div id="reset-result" class="secret-result" role="status"></div></details>` : ''}</div>`;
    dialog.querySelector('.dialog-body').append(container);
    container.querySelector('#mfa-form').onsubmit = async event => {
      event.preventDefault(); const form = event.target;
      try {
        const result = await api('/mfa', Object.fromEntries(new FormData(form)));
        if (result.secret) { container.querySelector('#mfa-result').innerHTML = `<p>Add this key to your authenticator app. Issuer: GDS CAPITAL INC. Account: ${esc(user.username)}. Use six digits, a 30-second period and SHA-1.</p><code>${esc(result.secret)}</code><p>Choose “Confirm setup key” and enter its current code to finish.</p>`; form.elements.action.value = 'confirm'; }
        else { ctx.onSecurityReset(); toast('Security settings updated. Sign in again.'); }
      } catch (error) { toast(error.message); }
    };
    // Fingerprint sign-in (employees): the first phone is the registered phone; another phone needs the fingerprint.
    const phonesBox = container.querySelector('[data-phones]');
    const loadPhones = async () => {
      if (!phonesBox) return;
      try {
        const d = await api('/me/devices'); screenLockHere.set(d.fingerprints.length > 0); const day = s => (s ? new Date(s).toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' }) : '—');
        phonesBox.innerHTML = `<p class="legend">Your account works on your registered phone. To sign in on another phone (for example a replacement), set up fingerprint sign-in here first. On the new phone you confirm with your fingerprint; if it is not saved there, choose “Use a phone or tablet” and scan the code with this phone. Your fingerprint never leaves the phone.</p>
          <h4>Phones</h4>${d.devices.length ? `<ul class="plain-list">${d.devices.map(x => `<li>${esc(x.label)}${x.primary ? ' · <strong>Registered phone</strong>' : ` · added by ${esc(x.verifiedBy)}`} · last used ${esc(day(x.lastSeen))}</li>`).join('')}</ul>` : '<p class="muted">Nothing to show yet.</p>'}
          <h4>Fingerprint</h4>${d.fingerprints.length ? `<ul class="plain-list">${d.fingerprints.map((k, i) => `<li>Fingerprint ${i + 1} · set up ${esc(day(k.created))}${k.lastUsed ? ` · last used ${esc(day(k.lastUsed))}` : ''} <button type="button" class="small danger" data-remove-key="${esc(k.id)}">Remove</button></li>`).join('')}</ul>` : '<p class="muted">Not set up. Without it, only your registered phone can sign in.</p>'}
          ${passkeySupported() ? `<button type="button" class="${d.fingerprints.length ? '' : 'primary '}small" data-add-key>${d.fingerprints.length ? 'Add another fingerprint' : 'Set up fingerprint sign-in'}</button>` : '<p class="muted">This browser cannot use fingerprint sign-in. Open the app on your phone (https) to set it up.</p>'}`;
      } catch (error) { phonesBox.textContent = error.message; }
    };
    loadPhones();
    // Feishu sign-in (src/feishu-login.mjs): link your own Feishu account while signed in; shown only when HR set it up.
    mountFeishuLink(container.querySelector('[data-feishu-link]'), { api, esc, toast, onVisible: on => { const box = container.querySelector('[data-feishu-box]'); if (box) box.hidden = !on; } });
    container.onclick = async event => {
      const button = event.target.closest('button'); if (!button) return;
      try {
        if (button.hasAttribute('data-add-key')) {
          button.disabled = true;
          try { const options = await api('/me/passkeys/options', {}); await api('/me/passkeys', { credential: await passkeyCreate(options) }); screenLockHere.set(true); toast('Fingerprint sign-in is set up. Next time you open the app, just confirm with your fingerprint or phone PIN.'); }
          catch (error) { if (error.name === 'InvalidStateError') screenLockHere.set(true); toast(error.name === 'NotAllowedError' ? 'Fingerprint setup was cancelled.' : error.name === 'InvalidStateError' ? 'Your fingerprint is already set up on this phone. Nothing more to do.' : error.message); }
          await loadPhones(); return;
        }
        if (button.dataset.removeKey) {
          if (!window.confirm('Remove this fingerprint? Other phones will no longer be able to sign in with it.')) return;
          await api(`/me/passkeys/${button.dataset.removeKey}/remove`, {}); toast('Fingerprint removed.'); await loadPhones(); return;
        }
        if (button.dataset.userPhones) {
          if (!window.confirm("Reset this employee's phones? Their registered phone and fingerprints are cleared; the next phone they sign in on becomes the registered phone.")) return;
          await api(`/users/${button.dataset.userPhones}/reset-devices`, {}); button.textContent = 'Phones reset ✓'; button.disabled = true; return;
        }
        if (button.dataset.userSignout) {
          if (!window.confirm('Sign this account out on all its devices? The person can sign in again with the password.')) return;
          await api(`/users/${button.dataset.userSignout}/sign-out`, {});
          button.textContent = 'Signed out ✓'; button.disabled = true; button.closest('tr')?.querySelector('.signed-in')?.remove();
          return;
        }
        if (button.dataset.userReset) {
          const result = await api(`/users/${button.dataset.userReset}/reset`, { resetMfa: container.querySelector('#reset-mfa').checked });
          const link = `${location.origin}/#reset=${result.token}`, who = button.closest('tr')?.querySelector('td')?.textContent.trim() || 'the employee';
          container.querySelector('#reset-result').innerHTML = `<div class="reset-handover">${result.sentTo ? `<p class="reset-sent">✅ Reset link emailed to <strong>${esc(result.sentTo)}</strong>. ${esc(who)} opens it and chooses a new password.</p><p class="legend">If it does not arrive, send the same link yourself:</p>` : result.emailFailed ? '<p class="reset-failed">The email could not be sent. Send the link yourself:</p>' : ''}<p><strong>Send this link to ${esc(who)}</strong> (privately, e.g. a direct Feishu message). They open it and choose their own password. It works once and expires at ${stamp(result.expires)}.</p><div class="reset-link"><input readonly value="${esc(link)}" aria-label="Reset link"><button type="button" class="primary small" data-copy-reset>Copy link</button></div><details><summary>Or give the code instead</summary><p class="legend">On the sign-in page: Forgot password? → Have a reset code from HR?</p><code>${esc(result.token)}</code></details></div>`;
          const copy = container.querySelector('[data-copy-reset]');
          copy.onclick = async () => { const input = copy.previousElementSibling; try { await navigator.clipboard.writeText(input.value); copy.textContent = 'Copied ✓'; } catch { input.select(); toast('Select the link and copy it.'); } };
        }
        if (button.dataset.userEmail) {
          const email = window.prompt('Email for password reset links (leave blank to use the employee profile email):', button.dataset.current);
          if (email === null) return;
          await api(`/users/${button.dataset.userEmail}/email`, { email: email.trim() }); toast(email.trim() ? 'Reset email saved.' : 'Account email cleared.'); await ctx.reloadAccount();
        }
        if (button.dataset.userDelete) {
          const typed = window.prompt(`Delete the login account "${button.dataset.username}"? This cannot be undone. Employee records and the audit trail are kept.\n\nType the username to confirm:`);
          if (typed === null) return;
          await api(`/users/${button.dataset.userDelete}/delete`, { confirm: typed }); toast('Account deleted.'); await ctx.reloadAccount(); return;
        }
        if (button.dataset.userAccess) { await api(`/users/${button.dataset.userAccess}/access`, { disabled: button.dataset.disabled === 'true' }); await ctx.reloadAccount(); }
      } catch (error) { toast(error.message); }
    };
  }
  return { draw, live, explanationsSection, click, recovery, accountTools, isEditing: () => dirty, reset: () => { clearInterval(clockTimer); clockTimer = null; dirty = false; tab = 'dashboard'; currentPayslip = null; pendingClock = null; historyOverride = null; historyEnd = false; } };
}
