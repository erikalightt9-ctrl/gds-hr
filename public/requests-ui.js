// Attendance reconsideration requests. Employee: file a request (forgot time in / out, failed office time in / out,
// off-site reconsideration; leave opens the existing leave form), follow its status, answer HR, cancel. HR / Admin:
// a review dashboard with counts, the day's record and clock events, and Review / Ask for information / Remark /
// Reject / Approve. Nothing changes in attendance until HR approves.
export const CATEGORIES = { 'forgot-in': 'Missed time in', 'forgot-out': 'Missed time out', failed: 'Failed or incorrect office time in / out', system: 'System error (app, website or server problem)', offsite: 'Off-site work reconsideration', other: 'Other reason' };
// Like a failed time in / out: transaction, requested times and a description of the problem.
export const PROBLEM_CATEGORIES = ['failed', 'system', 'other'];
const MISSED_POLICY = 'Time correction requests for missed time-in or time-out entries must include a valid reason and are subject to HR verification and approval. Forgetfulness alone, without a justifiable explanation, will not be accepted as sufficient grounds for approval.';
const MISSED_REASONS = ['Urgent work or meeting on arrival / departure', 'Official business or field work without access to Owlynx', 'Phone problem (no battery, broken, no data or signal)', 'Internet or power outage', 'Owlynx / app problem', 'Emergency (health, family or safety)', 'Instructed by the supervisor to start or leave immediately', 'Other justifiable reason'];
const VERIFY_CATEGORIES = ['forgot-in', 'forgot-out', 'other'];
const VERIFY_METHODS = ['Supervisor / manager confirmation', 'CCTV or building / guard logbook', 'Work output, system or email logs', 'Client or site confirmation', 'Supporting document from the employee', 'Other (describe)'];
export const STATUS = { pending: ['Pending HR approval', 'pending'], review: ['Under review', 'pending'], info: ['Additional information required', 'rejected'], approved: ['Approved', ''], rejected: ['Rejected', 'rejected'], cancelled: ['Cancelled by employee', 'neutral'] };
const nice = d => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-PH', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const stamp = iso => (iso ? new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', dateStyle: 'medium', timeStyle: 'short' }) : '');
const manilaToday = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);
const times = r => `${r.timeIn || '—'} – ${r.timeOut || '—'}${r.endNextDay ? ' (next day)' : ''}`;
const ACTIONS = { submitted: 'Submitted', review: 'HR started the review', info: 'HR asked for more information', replied: 'Employee answered', remark: 'HR remark', approved: 'Approved', rejected: 'Rejected', cancelled: 'Cancelled by the employee' };
const historyHtml = (r, esc) => `<ol class="ar-history">${(r.history || []).map(h => `<li><strong>${esc(ACTIONS[h.action] || h.action)}</strong> · ${esc(stamp(h.at))} · ${esc(h.by)}${h.note ? `<br><span class="wrap">${esc(h.note)}</span>` : ''}</li>`).join('')}</ol>`;
const evidenceHtml = (r, esc) => (r.evidence || []).map((id, i) => `<a class="button small" href="/api/documents/${esc(id)}/content" target="_blank" rel="noopener">Evidence ${i + 1}</a>`).join(' ');

async function upload(api, file) {
  if (!file) return null;
  if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Choose a PDF, PNG or JPEG up to 5 MB.');
  const data = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.onerror = () => reject(new Error('Unable to read the file.')); reader.readAsDataURL(file); });
  return (await api('/me/documents', { type: 'Leave Supporting', name: file.name, mime: file.type, data, expiry: '', remarks: 'Attendance request evidence' })).id;
}

// ---------- Employee ----------
const POLICY = 'All attendance corrections must be completed within three (3) days from the date the correction is requested. If the record remains uncorrected after this period and no valid reason is provided, the employee will be marked absent for the affected date.';
export function createEmployeeRequests({ api, esc, openDialog, dialog, toast, confirmBox, onLeave }) {
  let list = [];
  const badge = s => { const [label, tone] = STATUS[s] || [s, 'neutral']; return `<span class="badge ${tone}">${esc(label)}</span>`; };
  function render(box) {
    box.innerHTML = `<div data-my-cases></div><section class="panel"><div class="panel-head"><div><h2>My attendance requests</h2><p class="legend">Missed a time in or out, a failed time in, a system error or another reason? File a request; HR approves it before your record changes.</p><p class="ar-policy">${esc(POLICY)}</p></div><button class="primary" data-ar-new>New request</button></div>
      ${list.length ? `<div class="ar-list">${list.map(r => `<article class="ar-item"><header><strong>${esc(r.reference)}</strong>${badge(r.status)}</header>
        <p><b>${esc(CATEGORIES[r.category])}</b> · ${esc(nice(r.date))} · requested ${esc(times(r))}</p>
        ${r.decision?.approved && r.status === 'approved' ? `<p>Approved: ${esc(times(r.decision.approved))}</p>` : ''}
        ${r.status === 'info' ? `<p class="oof-warn">HR asks: ${esc([...(r.history || [])].reverse().find(h => h.action === 'info')?.note || '')}</p>` : ''}
        ${r.decision?.remarks ? `<p class="legend">HR remarks: ${esc(r.decision.remarks)}</p>` : ''}
        <details><summary>History</summary>${historyHtml(r, esc)}</details>
        <div class="row-actions">${r.status === 'info' ? `<button class="small primary" data-ar-reply="${esc(r.id)}">Answer HR</button>` : ''}${['pending', 'review', 'info'].includes(r.status) ? `<button class="small" data-ar-cancel="${esc(r.id)}">Cancel request</button>` : ''}</div></article>`).join('')}</div>` : '<p class="muted">Nothing to show yet.</p>'}</section>`;
  }
  async function fill(box) {
    try { list = await api('/me/attendance-requests'); render(box); } catch (error) { box.innerHTML = `<p class="muted">${esc(error.message)}</p>`; }
    // Records to correct (incomplete attendance), loaded on demand so this screen works even before a server restart.
    import('./attendance-cases-ui.js').then(m => m.mountMyCases(box.querySelector('[data-my-cases]'), { api, esc, openForm: (category, done, date) => openForm(category, () => { done(); fill(box); }, date) })).catch(() => {});
    box.onclick = async event => {
      const b = event.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-ar-new')) openForm('', () => fill(box));
      if (b.dataset.arCancel && window.confirm('Cancel this request?')) { try { await api(`/me/attendance-requests/${b.dataset.arCancel}/cancel`, {}); toast('Request cancelled.'); fill(box); } catch (error) { toast(error.message); } }
      if (b.dataset.arReply) replyForm(b.dataset.arReply, () => fill(box));
    };
  }
  function replyForm(id, done) {
    openDialog('Answer HR', `<form class="dialog-body form-grid" id="ar-reply"><label class="field full">Your answer<textarea name="note" required minlength="3" maxlength="2000"></textarea></label><label class="field full">Add evidence (optional)<input type="file" name="file" accept="application/pdf,image/png,image/jpeg"></label><p class="full oof-error" data-ar-error hidden></p><button class="primary full" type="submit">Send to HR</button></form>`);
    const form = dialog.querySelector('#ar-reply');
    form.onsubmit = async event => {
      event.preventDefault();
      const f = new FormData(form), err = form.querySelector('[data-ar-error]'), submit = form.querySelector('[type=submit]'); submit.disabled = true;
      try { const doc = await upload(api, form.elements.file.files[0]); await api(`/me/attendance-requests/${id}/reply`, { note: String(f.get('note') || ''), evidence: doc ? [doc] : [] }); dialog.close(); confirmBox('Answer sent', 'HR has your answer and will continue the review.'); done(); } catch (error) { err.textContent = error.message; err.hidden = false; submit.disabled = false; }
    };
  }
  // The request form; the fields follow the chosen category.
  function openForm(category = '', done = () => {}, date = '') {
    openDialog('New attendance request', `<form class="dialog-body form-grid" id="ar-form">
      <label class="field full">Request<select name="category" required><option value="">Choose…</option>${Object.entries(CATEGORIES).map(([k, v]) => `<option value="${k}" ${k === category ? 'selected' : ''}>${esc(v)}</option>`).join('')}<option value="leave">Leave application</option></select></label>
      <label class="field">Date to correct<input type="date" name="date" required max="${manilaToday()}" value="${date || manilaToday()}"></label>
      <label class="field" data-show="failed system other">Transaction<select name="transaction"><option value="in">Time in</option><option value="out">Time out</option><option value="both">Time in and time out</option></select></label>
      <label class="field" data-show="forgot-in failed system other offsite">Requested time in<input type="time" name="timeIn"></label>
      <label class="field" data-show="forgot-out failed system other offsite forgot-in">Requested time out<input type="time" name="timeOut"></label>
      <label class="field full ar-check" data-show="forgot-out failed system other offsite forgot-in"><input type="checkbox" name="endNextDay"> The time out is on the next day (overnight work)</label>
      <label class="field" data-show="forgot-in forgot-out">Attendance type<select name="attendanceType"><option value="office">Office</option><option value="offsite">Off-site work</option></select></label>
      <label class="field full" data-show="forgot-in forgot-out offsite">Exact work location and address<input name="location" maxlength="300" placeholder="Unit / floor, building, street, barangay, city"></label>
      <label class="field full" data-show="offsite">Purpose of the official assignment<input name="purpose" maxlength="300"></label>
      <label class="field full" data-show="failed system other">Description of the problem<textarea name="problem" maxlength="2000" placeholder="e.g. The office Wi-Fi was down; the app said I was not on the office network"></textarea></label>
      <p class="full ar-policy" data-show="forgot-in forgot-out">${esc(MISSED_POLICY)}</p>
      <label class="field full" data-show="forgot-in forgot-out">Why could the time in / out not be recorded?<select name="reasonType"><option value="">Choose…</option>${MISSED_REASONS.map(x => `<option>${esc(x)}</option>`).join('')}</select></label>
      <label class="field full" data-show="forgot-in forgot-out failed system other offsite">Reason (explain what happened)<textarea name="reason" minlength="5" maxlength="2000" placeholder="What prevented you from timing in / out, and who can confirm the time you worked. 'I forgot' alone is not accepted."></textarea></label>
      <label class="field full" data-show="forgot-in forgot-out failed system other offsite">Supporting evidence (optional: screenshot, photo, PDF up to 5 MB)<input type="file" name="file" accept="application/pdf,image/png,image/jpeg"></label>
      <p class="full legend" data-show="forgot-in">If the whole day was not recorded, enter both the time in and the time out.</p>
      <p class="full ar-policy">${esc(POLICY)}</p>
      <p class="full oof-error" data-ar-error hidden></p>
      <button class="primary full" type="submit">Submit to HR</button></form>`);
    const form = dialog.querySelector('#ar-form'), err = form.querySelector('[data-ar-error]');
    const sync = () => {
      const c = form.elements.category.value;
      form.querySelectorAll('[data-show]').forEach(el => { el.hidden = !c || !el.dataset.show.split(' ').includes(c); });
      if (c === 'offsite') form.elements.attendanceType.value = 'offsite';
    };
    form.addEventListener('change', event => { if (event.target.name === 'category' && event.target.value === 'leave') { dialog.close(); onLeave(); return; } sync(); });
    sync();
    form.onsubmit = async event => {
      event.preventDefault(); err.hidden = true;
      const f = new FormData(form), submit = form.querySelector('[type=submit]'), c = String(f.get('category'));
      const tx = PROBLEM_CATEGORIES.includes(c) ? String(f.get('transaction')) : '';
      const body = { category: c, date: String(f.get('date')), timeIn: tx === 'out' || c === 'forgot-out' ? '' : String(f.get('timeIn') || ''), timeOut: tx === 'in' ? '' : String(f.get('timeOut') || ''), endNextDay: !!f.get('endNextDay'),
        attendanceType: c === 'offsite' ? 'offsite' : String(f.get('attendanceType') || 'office'), transaction: tx, location: String(f.get('location') || ''), purpose: String(f.get('purpose') || ''), reason: String(f.get('reason') || ''), ...(['forgot-in', 'forgot-out'].includes(c) && f.get('reasonType') ? { reasonType: String(f.get('reasonType')) } : {}), problem: String(f.get('problem') || ''), evidence: [] };
      submit.disabled = true; submit.textContent = 'Submitting…';
      try {
        const doc = await upload(api, form.elements.file.files[0]); if (doc) body.evidence = [doc];
        const saved = await api('/me/attendance-requests', body);
        dialog.close(); confirmBox('Request submitted', `Your request <strong>${esc(saved.reference)}</strong> was sent to HR. Your attendance changes only if HR approves it.`); done();
      } catch (error) { err.textContent = error.message; err.hidden = false; submit.disabled = false; submit.textContent = 'Submit to HR'; }
    };
  }
  return { fill, openForm };
}

// ---------- HR / Admin ----------
const AIC = (() => { const g = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`; return {
  cal: g('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>'), calCheck: g('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M9 15l2 2 4-4"/>'), calAlert: g('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17M12 12.5v3M12 17.8v.01"/>'),
  person: g('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'), people: g('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.5c1.9.8 3 2.9 3 5.5"/>'),
  clock: g('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'), in: g('<path d="M10 17l5-5-5-5M15 12H3M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/>'), out: g('<path d="M14 17l-5-5 5-5M9 12h12M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/>'),
  bars: g('<path d="M5 20v-6M10 20V9M15 20v-8M20 20V5"/>'), hour: g('<path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9"/>'), shield: g('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>'),
  warn: g('<path d="M12 3 2 20h20Z"/><path d="M12 10v4M12 17v.01"/>'), check: g('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 3 3 5-6"/>'), layers: g('<path d="m12 3 9 5-9 5-9-5Z"/><path d="m3 13 9 5 9-5"/>'), gear: g('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-2.9 1.2V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 7 19.4l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1A1.7 1.7 0 0 0 3 13.7H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 7l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1A1.7 1.7 0 0 0 10.3 3V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 2.9 1.2l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0 1.2 2.9H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>'),
  coins: g('<ellipse cx="9" cy="7" rx="6" ry="2.5"/><path d="M3 7v4c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7M3 11v4c0 1.4 2.7 2.5 6 2.5"/><ellipse cx="15" cy="15" rx="6" ry="2.5"/><path d="M9 15v3c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5v-3"/>'), list: g('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>'),
  clip: g('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 3h6v3H9zM9 13l2 2 4-4"/>'), clipAlert: g('<rect x="4" y="4" width="13" height="17" rx="2"/><path d="M8 3h5v3H8zM8 11h5M8 15h3"/><circle cx="18" cy="17" r="4"/><path d="M18 15v2M18 19v.01"/>'), calClock: g('<rect x="3" y="5" width="14" height="14" rx="2.5"/><path d="M7 3v4M13 3v4M3 10h14"/><circle cx="17.5" cy="17" r="4"/><path d="M17.5 15v2l1.4 1"/>'),
  bookmark: g('<path d="M6 3h12v18l-6-4-6 4Z"/>'), doc: g('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>'), badge: g('<path d="M12 3l2.5 2H18v3.5l2 2.5-2 2.5V17h-3.5L12 19l-2.5-2H6v-3.5L4 11l2-2.5V5h3.5Z"/><path d="m10 11 1.5 1.5L14 10"/>'), send: g('<path d="M21 3 3 10.5l7 2.5 2.5 7Z"/><path d="m10 13 4-4"/>'),
  docClock: g('<path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h4"/><path d="M13 3v5h5v2"/><circle cx="16.5" cy="16.5" r="4.5"/><path d="M16.5 14.5v2l1.4 1"/>'), doorIn: g('<path d="M4 4h8v16H4zM14 12h7M18 9l3 3-3 3"/>'), undo: g('<path d="M4 4v6h6"/><path d="M5 10a8 8 0 1 1 1.6 6.4"/>'), clockX: g('<path d="M20.5 13A8.5 8.5 0 1 1 12 3.5"/><path d="M12 7v5l3 2M17 3l4 4M21 3l-4 4"/>'),
  monitor: g('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4M12 7.5l2.5 4.5h-5Z"/>'), info: g('<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.01"/>'), case: g('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M9 7V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2M3 12h18"/>'), chat: g('<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1 1 21 12Z"/><path d="M8.5 12h.01M12 12h.01M15.5 12h.01"/>'), xCircle: g('<circle cx="12" cy="12" r="9"/><path d="m9 9 6 6M15 9l-6 6"/>'), ban: g('<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>'),
}; })();
const ahd = (icon, title, sub, count = '') => `<header class="ahd"><span class="ahd-ico">${icon}</span><div class="ahd-text"><h2>${title}</h2><p>${sub}</p></div>${count}</header>`;
const th = (icon, label) => `<th><span class="th-i">${icon}${label}</span></th>`;
export function createHrRequests({ api, esc, badge, openDialog, dialog, toast, onLeave }) {
  let data = { requests: [], leave: { pending: 0, needsInfo: 0 } }, filter = 'open', who = '', cases = null;
  const statusBadge = s => { const [label, tone] = STATUS[s] || [s, 'neutral']; return badge(label, tone); };
  const open = r => ['pending', 'review', 'info'].includes(r.status);
  const shown = () => data.requests.filter(r => (!who || r.employeeId === who) && (filter === 'open' ? ['pending', 'review'].includes(r.status) : filter === 'all' ? true : CATEGORIES[filter] ? r.category === filter && open(r) : r.status === filter));
  function render(box) {
    const n = f => data.requests.filter(f).length, waiting = r => ['pending', 'review'].includes(r.status);
    const TI = { open: 'docClock', 'forgot-in': 'doorIn', 'forgot-out': 'undo', failed: 'clockX', system: 'monitor', other: 'info', offsite: 'case', info: 'chat', approved: 'check', rejected: 'xCircle', cancelled: 'ban', all: 'people' };
    const tile = (key, count, label) => `<button data-ar-filter="${key}" class="arq-tile arq-${key}${filter === key ? ' active' : ''}"><i>${AIC[TI[key]]}</i><span><strong>${count}</strong>${label}</span></button>`;
    const people = [...new Map(data.requests.map(r => [r.employeeId, r.employeeName])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
    box.innerHTML = `<div data-cases-box></div><section class="arq">${ahd(AIC.calClock, 'Attendance Requests', 'Nothing changes in attendance until you approve.')}<p class="arq-note">Approved requests become HR-approved adjustments; the original record stays in the correction history.</p><p class="ar-policy">${esc(POLICY)}</p>
      <div class="arq-tiles">${tile('open', n(waiting), 'Pending requests')}${tile('forgot-in', n(r => r.category === 'forgot-in' && open(r)), 'Missed time in')}${tile('forgot-out', n(r => r.category === 'forgot-out' && open(r)), 'Missed time out')}${tile('failed', n(r => r.category === 'failed' && open(r)), 'Failed time in / out')}${tile('system', n(r => r.category === 'system' && open(r)), 'System error')}${tile('other', n(r => r.category === 'other' && open(r)), 'Other reason')}${tile('offsite', n(r => r.category === 'offsite' && open(r)), 'Off-site reconsideration')}<button data-ar-leave class="arq-tile"><i>${AIC.calCheck}</i><span><strong>${data.leave.pending}</strong>Leave applications</span></button>${tile('info', n(r => r.status === 'info') + data.leave.needsInfo, 'Awaiting more information')}${tile('approved', n(r => r.status === 'approved'), 'Approved')}${tile('rejected', n(r => r.status === 'rejected'), 'Rejected')}${tile('cancelled', n(r => r.status === 'cancelled'), 'Cancelled')}</div><div class="arq-row">${tile('all', data.requests.length, 'All requests')}<label class="field arq-who">Employee<select data-ar-who><option value="">All employees</option>${people.map(([id, name]) => `<option value="${esc(id)}" ${id === who ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label></div>
      <div class="table-wrap rtable"><table><thead><tr>${th(AIC.bookmark, 'Reference')}${th(AIC.person, 'Employee')}${th(AIC.doc, 'Request')}${th(AIC.cal, 'Date')}${th(AIC.clock, 'Requested')}${th(AIC.badge, 'Status')}${th(AIC.send, 'Submitted')}<th></th></tr></thead><tbody>
      ${shown().map(r => `<tr><td><strong>${esc(r.reference)}</strong></td><td>${esc(r.employeeName)}</td><td>${esc(CATEGORIES[r.category])}</td><td>${esc(nice(r.date))}</td><td>${esc(times(r))}</td><td>${statusBadge(r.status)}</td><td>${esc(stamp(r.submittedAt))}</td><td><button class="small" data-ar-open="${esc(r.id)}">Open</button></td></tr>`).join('') || `<tr><td colspan="8" class="empty arq-empty"><span class="arq-empty-art">${AIC.clip}</span>${filter === 'open' ? `<strong>No attendance requests are waiting.</strong><span>${data.leave.pending ? `${data.leave.pending} leave application${data.leave.pending === 1 ? ' is' : 's are'} waiting: use the Leave applications box. ` : ''}Choose <button class="arq-link" data-ar-filter="all">All requests</button> to see earlier ones.</span>` : '<strong>Nothing to show yet.</strong>'}</td></tr>`}
      </tbody></table></div></section>`;
    // Incomplete attendance cases above the requests (loaded on demand).
    import('./attendance-cases-ui.js').then(m => (cases ||= m.createHrCases({ api, esc, badge, openDialog, dialog, toast })).mount(box.querySelector('[data-cases-box]'))).catch(() => {});
  }
  function detail(r, box) {
    const cur = r.current, clock = (r.clock || []).map(e => `${e.kind === 'in' ? 'Time in' : 'Time out'} ${esc(e.time)} · ${e.type === 'offsite' ? 'Off-site' : 'Office'}${e.hrApproved ? ' · HR-approved' : ''}${e.address ? ` · ${esc(e.address)}` : ''}`).join('<br>') || 'No time in / out recorded';
    const rows = [['Reference', esc(r.reference)], ['Employee', esc(r.employeeName)], ['Request', esc(CATEGORIES[r.category])], ['Status', statusBadge(r.status)], ['Date', esc(nice(r.date))], ['Requested time', esc(times(r))],
      ...(r.transaction ? [['Transaction', esc({ in: 'Time in', out: 'Time out', both: 'Time in and time out' }[r.transaction])]] : []), ['Attendance type', r.attendanceType === 'offsite' ? 'Off-site work' : 'Office'], ...(r.location ? [['Location', esc(r.location)]] : []), ...(r.purpose ? [['Purpose', esc(r.purpose)]] : []),
      ...(r.problem ? [['Problem', `<span class="wrap">${esc(r.problem)}</span>`]] : []), ['Reason', `${r.reasonType ? `<strong>${esc(r.reasonType)}</strong><br>` : ''}<span class="wrap">${esc(r.reason)}</span>`], ['Evidence', evidenceHtml(r, esc) || 'None attached'],
      ['Record for that day', cur ? `${esc(cur.timeIn || '—')} – ${esc(cur.timeOut || '—')} · ${esc(cur.status)}${cur.approved ? ' · approved' : ' · not approved'}` : 'No attendance record'], ['Time in / out events', clock],
      ...(r.decision ? [['Decision', `${esc(r.status === 'approved' ? 'Approved' : 'Rejected')} by ${esc(r.decision.by)} · ${esc(stamp(r.decision.at))}${r.decision.approved ? `<br>Approved time: ${esc(times(r.decision.approved))}` : ''}${r.decision.original ? `<br>Original: ${esc(times(r.decision.original))}` : ''}${r.decision.remarks ? `<br>Remarks: ${esc(r.decision.remarks)}` : ''}`]] : [])];
    const actions = open(r) ? `<form class="form-grid ar-decide" id="ar-decide"><label class="field">Approved time in<input type="time" name="timeIn" value="${esc(r.timeIn)}"></label><label class="field">Approved time out<input type="time" name="timeOut" value="${esc(r.timeOut)}"></label><label class="field full ar-check"><input type="checkbox" name="endNextDay" ${r.endNextDay ? 'checked' : ''}> Time out on the next day</label>${VERIFY_CATEGORIES.includes(r.category) ? `<p class="full ar-policy">${esc(MISSED_POLICY)}</p><label class="field">HR verification (required to approve)<select name="verifiedBy"><option value="">Choose…</option>${VERIFY_METHODS.map(x => `<option>${esc(x)}</option>`).join('')}</select></label><label class="field">Verification details<input name="verification" maxlength="1000" placeholder="Who confirmed / what record was checked"></label>` : ''}<label class="field full">HR remarks / reason (required to reject, ask for information, or approve a different time)<textarea name="note" maxlength="2000"></textarea></label><p class="full oof-error" data-ar-error hidden></p></form>` : '';
    const foot = open(r) ? `<div class="dialog-foot">${r.status === 'pending' ? '<button data-ar-act="review">Start review</button>' : ''}<button data-ar-act="remark">Add remark</button><button data-ar-act="info">Ask for information</button><button data-ar-act="reject">Reject</button><button class="primary" data-ar-act="approve">Approve</button></div>` : '<div class="dialog-foot"><button data-close>Close</button></div>';
    // Each detail shown in its own boxed field card (the app's field-box style), full width for the long ones.
    const WIDE = new Set(['Problem', 'Reason', 'Evidence', 'Record for that day', 'Time in / out events', 'Decision']);
    const facts = `<div class="field-boxes ar-detail">${rows.map(([k, v]) => { const empty = v === '' || v === undefined || v === null; return `<div class="field-box-item${WIDE.has(k) ? ' wide' : ''}"><span class="field-box-label">${esc(k)}</span><div class="field-box${empty ? ' empty' : ''}">${empty ? 'Not provided' : v}</div></div>`; }).join('')}</div>`;
    openDialog(`${r.reference} · ${CATEGORIES[r.category]}`, `<div class="dialog-body">${facts}<h3>History</h3>${historyHtml(r, esc)}${actions}</div>`, foot);
    dialog.querySelectorAll('[data-ar-act]').forEach(b => { b.onclick = async () => {
      const form = dialog.querySelector('#ar-decide'), f = new FormData(form), note = String(f.get('note') || '').trim(), err = form.querySelector('[data-ar-error]'), act = b.dataset.arAct;
      const body = { review: undefined, remark: { note }, info: { note }, reject: { remarks: note }, approve: { timeIn: String(f.get('timeIn') || ''), timeOut: String(f.get('timeOut') || ''), endNextDay: !!f.get('endNextDay'), remarks: note, ...(VERIFY_CATEGORIES.includes(r.category) ? { verifiedBy: String(f.get('verifiedBy') || ''), verification: String(f.get('verification') || '') } : {}) } }[act];
      // Remark, Ask for information and Reject send the HR remarks text to the employee: ask for it in plain words and
      // point at the box instead of showing the server's field message ("note: …").
      const needsNote = { remark: 'Type the remark in the HR remarks box first.', info: 'Type in the HR remarks box what information or document you need from the employee, then click Ask for information again.', reject: 'Type the reason for rejecting in the HR remarks box first.' }[act];
      if (needsNote && note.length < 3) { const box = form.elements.note; err.textContent = needsNote; err.hidden = false; box?.focus(); box?.scrollIntoView({ block: 'center', behavior: 'smooth' }); toast(needsNote); return; }
      try { const res = await api(`/attendance-requests/${r.id}/${act}`, body || {}); dialog.close(); if (res?.decision?.applyAtTimeOut) { toast(`Approved: the time in will read ${res.decision.approved.timeIn} once the day's time out is recorded.`); load(box); return; } toast({ review: 'Review started; the employee was notified.', remark: 'Remark added.', info: 'The employee was asked for more information.', reject: 'Request rejected; the record is unchanged.', approve: 'Approved; the attendance record was updated.' }[act]); load(box); } catch (error) { err.textContent = error.message; err.hidden = false; err.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); toast(error.message); }
    }; });
  }
  async function load(box, openRef = '') {
    try { data = await api('/attendance-requests'); render(box); } catch (error) { box.innerHTML = `<p class="muted">${esc(error.message)}</p>`; return; }
    // Opened from the bell: show that request's details at once.
    const r = openRef && data.requests.find(x => x.reference === openRef);
    if (r) detail(r, box); else if (openRef) toast(`${openRef} is no longer waiting for approval.`);
  }
  function fill(box, openRef = '') {
    box.onclick = event => {
      const b = event.target.closest('button'); if (!b) return;
      if (b.hasAttribute('data-ar-filter')) { filter = b.dataset.arFilter; render(box); }
      if (b.hasAttribute('data-ar-leave')) onLeave();
      if (b.dataset.arOpen) { const r = data.requests.find(x => x.id === b.dataset.arOpen); if (r) detail(r, box); }
    };
    box.onchange = event => { if (event.target.matches('[data-ar-who]')) { who = event.target.value; render(box); } };
    load(box, openRef);
  }
  return { fill };
}
