// Government Contributions page (Payroll & Attendance): the month's SSS, PhilHealth and Pag-IBIG per employee
// (employee and employer shares), the remittance to the agencies and the employer share paid by GDS.
// Employee government ID numbers are not shown here or in the downloads.
// ratesPanel: the contribution rates, brackets and salary calculator (moved here from Rules & Rates).
export function createContributionsPage({ api, esc, money, table, toast, shell, heading, today, ratesPanel, editContribution, employees, canAdd, canReopen = () => false, rules = () => [], openDialog, dialog, context = () => null }) {
  // Per employee filters: Company (department) and employment status. The remittance and employer summaries stay for everyone.
  let fCompany = '', fStatus = '';
  const empOf = id => (employees() || []).find(e => e.id === id);
  // A draft profile in this report is a remittance-only person (e.g. the CEO): remitted every month, so counted as active.
  const isActive = e => !!e && !e.archived && (e.active !== false || !!e.draft);
  const companyList = () => [...new Set([...(context()?.departments || []), ...(employees() || []).filter(e => !e.archived && e.department).map(e => e.department)])].sort();
  const keep = p => { const e = empOf(p.employeeId); return (!fCompany || (p.company ?? e?.department ?? '') === fCompany) && (!fStatus || (fStatus === 'active') === isActive(e)); };
  // Title only: no breadcrumb or subtitle on this page.
  const plainHeading = title => heading(title, '').replace(/<div class="eyebrow">[\s\S]*?<\/div>/, '');
  // Payroll is processed (and contributions remitted) in the month after the payroll period: the picker is the
  // processing month and the figures are the preceding month's payroll deductions as recorded per employee
  // (posted runs, else the draft with each employee's own contribution settings and overrides).
  const shiftMonth = (m, by) => new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 7);
  const monthLabel = m => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).toUpperCase();
  let processed = today().slice(0, 7), month = shiftMonth(processed, -1);
  // Summary lists (Nov 25, 2026 design): an icon per agency, the total in a coloured bar (red remittance, gold employer share).
  const si = d => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
  const SUM_ICON = [[/sss|social/i, 'blue', si('<circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2.3"/><circle cx="19" cy="10" r="2.3"/><path d="M7.5 20c0-2.8 2-4.8 4.5-4.8s4.5 2 4.5 4.8M1.5 19c0-2.2 1.5-3.8 3.5-3.8M22.5 19c0-2.2-1.5-3.8-3.5-3.8"/>')], [/philhealth/i, 'green', si('<circle cx="12" cy="12" r="9"/><path d="M12 7.5v9M7.5 12h9"/>')], [/pag-?ibig|hdmf/i, 'amber', si('<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>')], [/tax/i, 'violet', si('<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>')], [/loan/i, 'rose', si('<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="8" width="16" height="11" rx="2"/><path d="M16 13.5h.01"/>')], [/./, 'grey', si('<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M8 10h8M8 14h5"/>')]];
  const sumIcon = label => { const [, tone, icon] = SUM_ICON.find(([re]) => re.test(label)); return `<i class="sum-ico sum-${tone}">${icon}</i>`; };
  const lines = (rows, totalLabel, total, tone = 'red') => `<dl class="contrib-summary sum-list">${rows.map(([label, amount]) => `<div>${sumIcon(label)}<dt>${esc(label)}</dt><dd>${money(amount)}</dd></div>`).join('')}<div class="total sum-total sum-total-${tone}"><i class="sum-ico">${si('<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>')}</i><dt>${esc(totalLabel)}</dt><dd>${money(total)}</dd></div></dl>`;

  // Confirmed (Dec 3, 2026): HR / Admin confirm each company's month once checked (GDS Capital and PDMN apart); its
  // figures are then kept as confirmed and its Edit buttons go away. Only the System Administrator reopens a confirmed
  // company (reason required).
  const when = iso => new Date(iso).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  const coLabel = c => c || 'No company';
  const confOf = (d, c) => d.confirmation?.companies?.[c] || { confirmed: null, history: [] };
  function confirmBar(d) {
    if (d.recorded) return '';
    const all = [...new Set([...d.people.map(p => p.company ?? ''), ...Object.keys(d.confirmation?.companies || {})])].sort((a, b) => coLabel(a).localeCompare(coLabel(b)));
    const rows = all.filter(c => !fCompany || c === fCompany).map(c => {
      const info = confOf(d, c), conf = info.confirmed, n = d.people.filter(p => (p.company ?? '') === c).length;
      const past = (info.history || []).map(h => `<li>Confirmed ${esc(when(h.at))} by ${esc(h.by)} · reopened ${esc(when(h.reopenedAt))} by ${esc(h.reopenedBy)}: ${esc(h.reason)}</li>`).join('');
      const hist = past ? `<details class="gc-conf-hist"><summary>Earlier confirmations</summary><ul>${past}</ul></details>` : '';
      const co = `<span class="gc-conf-co">${esc(coLabel(c))}<small>${n} employee${n === 1 ? '' : 's'}</small></span>`;
      if (conf) return `<div class="gc-confirm-bar is-confirmed">${co}<span class="gc-confirmed-pill">✓ CONFIRMED</span><span>by ${esc(conf.by)} · ${esc(when(conf.at))}${conf.wasDraft ? ' · confirmed before the payroll period was fully finalized' : ''}</span>${canReopen() ? `<button class="gc-reopen" data-contrib-reopen="${esc(c)}">Reopen</button>` : ''}${hist}</div>`;
      return `<div class="gc-confirm-bar">${co}${hist}${canAdd() && n ? `<button class="gc-confirm" data-contrib-confirm="${esc(c)}">✓ CONFIRMED</button>` : ''}</div>`;
    });
    return rows.join('');
  }
  function confirmDialog(d, company, refresh) {
    const people = d.people.filter(p => (p.company ?? '') === company), sum = keys => people.reduce((s, p) => s + keys.reduce((t, k) => t + (p[k] || 0), 0), 0);
    openDialog(`Confirm ${coLabel(company)} · ${d.monthName}`, `<div class="dialog-body"><p>Confirm the government contributions of <strong>${esc(coLabel(company))}</strong> for the <strong>${esc(d.monthName)}</strong> payroll period (processed ${esc(monthLabel(processed))}): ${people.length} employee${people.length === 1 ? '' : 's'}?</p><p>Employee share ${money(sum(['sssEE', 'phEE', 'piEE']))} · Employer share ${money(sum(['sssER', 'phER', 'piER']))}.</p>${d.draft ? '<p class="gc-conf-warn">Part of this payroll period is not finalized yet. Confirming keeps these figures as they are now; later payroll changes will not change them.</p>' : ''}<p class="sub">Other companies are not affected. The amounts of this company can no longer be edited after confirming; only the System Administrator can reopen it.</p></div>`, '<div class="dialog-foot"><button data-close>Cancel</button><button class="primary" data-conf-go>Confirm</button></div>');
    dialog.querySelector('[data-conf-go]').onclick = async () => {
      try { await api('/contributions/confirm', { month: d.month, company }); dialog.close?.(); toast(`${coLabel(company)} confirmed for ${d.monthName}.`); refresh(); } catch (error) { toast(error.message); }
    };
  }
  function reopenDialog(d, company, refresh) {
    openDialog(`Reopen ${coLabel(company)} · ${d.monthName}`, '<form class="dialog-body" id="gc-reopen-form"><p>Reopening shows the current payroll figures again and allows edits. The earlier confirmation stays in the history; other companies stay as they are.</p><label class="field">Reason<textarea name="reason" minlength="5" maxlength="500" required></textarea></label></form>', '<div class="dialog-foot"><button data-close>Cancel</button><button class="primary" form="gc-reopen-form">Reopen</button></div>');
    dialog.querySelector('#gc-reopen-form').onsubmit = async e => {
      e.preventDefault();
      try { await api('/contributions/reopen', { month: d.month, company, reason: e.target.reason.value }); dialog.close?.(); toast(`${coLabel(company)} reopened for ${d.monthName}.`); refresh(); } catch (error) { toast(error.message); }
    };
  }
  async function render() {
    shell(plainHeading('Government contributions') + '<div class="loading">Loading contributions…</div>');
    const d = await api(`/contributions?month=${month}`), t = d.totals, s = d.summary;
    const people = d.people.filter(keep), filtered = people.length !== d.people.length;
    const tot = k => people.reduce((sum, p) => sum + (p[k] || 0), 0);
    const employeeShare = people.reduce((sum, p) => sum + p.sssEE + p.phEE + p.piEE, 0);
    const filters = `<div class="bal-filters contrib-filters"><label class="field">Company<select data-contrib-company><option value="">All companies</option>${companyList().map(c => `<option ${c === fCompany ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label><label class="field">Status<select data-contrib-status>${[['', 'All'], ['active', 'Active'], ['inactive', 'Not active']].map(([v, l]) => `<option value="${v}" ${v === fStatus ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>`;
    const gi = p => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${p}</svg>`;
    const GI = { wallet: gi('<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="8" width="16" height="11" rx="2"/><path d="M16 13.5h.01"/>'), people: gi('<circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2.3"/><circle cx="19" cy="10" r="2.3"/><path d="M7.5 20c0-2.8 2-4.8 4.5-4.8s4.5 2 4.5 4.8M1.5 19c0-2.2 1.5-3.8 3.5-3.8M22.5 19c0-2.2-1.5-3.8-3.5-3.8"/>'), db: gi('<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>'), dl: gi('<path d="M12 4v11M7 10l5 5 5-5M4 20h16"/>'), refresh: gi('<path d="M20 11a8 8 0 0 0-14.9-3.9L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M4 13a8 8 0 0 0 14.9 3.9l1.1-1.4"/><path d="M20 20v-4.5h-4.5"/>'), plus: gi('<path d="M12 5v14M5 12h14"/>'), pen: gi('<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>') };
    const gcCard = (tone, icon, label, value, foot) => `<div class="gc-card gc-${tone}"><span>${icon}</span><div><b>${label}</b><strong>${value}</strong><small>${foot}</small></div></div>`;
    const gcIni = n => { const [last, first] = String(n).split(',').map(x => x.trim()); return `${(first || last || '?')[0]}${first ? (last || '')[0] : ''}`.toUpperCase(); };
    const gcTone = n => ['green', 'amber', 'blue', 'violet', 'rose'][[...String(n)].reduce((a, c) => a + c.charCodeAt(0), 0) % 5];
    shell(`<section class="dp-hero gc-hero"><span class="gc-hero-art" aria-hidden="true"><svg viewBox="0 0 110 100"><path d="M10 34 50 10l40 24Z" fill="#1f4fc8"/><rect x="14" y="34" width="72" height="8" rx="2" fill="#14306e"/><g fill="#2f6df0"><rect x="20" y="44" width="9" height="34" rx="2"/><rect x="36" y="44" width="9" height="34" rx="2"/><rect x="52" y="44" width="9" height="34" rx="2"/><rect x="68" y="44" width="9" height="34" rx="2"/></g><rect x="10" y="78" width="80" height="10" rx="3" fill="#14306e"/><circle cx="50" cy="26" r="5" fill="#fff"/><g fill="#f2b33d" stroke="#c98a12" stroke-width="2"><ellipse cx="90" cy="90" rx="16" ry="6"/><ellipse cx="90" cy="82" rx="16" ry="6"/><ellipse cx="90" cy="74" rx="16" ry="6"/></g></svg></span><div class="dp-hello"><span>Payroll &amp; Attendance</span><h1>Government Contributions</h1><p>Track SSS, PhilHealth, Pag-IBIG and other government remittances.</p></div></section>`
      + `<div class="gc-tools gc-tools-files"><span class="gc-files">${['xlsx', 'pdf'].map(f => `<a class="gc-file" href="/api/reports/gov-contributions.${f}?month=${month}" download>${GI.dl}${f === 'xlsx' ? 'Excel' : 'PDF'}</a>`).join('')}</span></div>`
      + `<div class="gc-cards">${gcCard('blue', GI.wallet, 'Employee Share', money(employeeShare), filtered ? 'Filtered employees' : 'Deducted from salaries')}${gcCard('green', GI.people, 'Employer Share', money(d.employer.total), 'Paid by GDS (SSS incl. EC)')}${gcCard('red', GI.db, 'Total Remittance', money(s.total), `${esc(d.monthName)} – incl. loans and eGov fee`)}${gcCard('amber', GI.people, 'Employees', people.length, filtered ? `Filtered · ${d.people.length} in this month` : 'In this month')}</div>`
      + `<section class="panel gc-panel"><div class="panel-head gc-head-plain"><div class="gc-tools gc-head-tools"><label class="gc-proc">Processed in<input type="month" id="contrib-month" value="${esc(processed)}" aria-label="Processed in (month)"></label><label class="gc-proc">Period<input type="month" id="contrib-period" value="${esc(month)}" aria-label="Payroll period (month)"></label>${canAdd() ? `<button class="gc-add" data-contrib-add>${GI.plus}Add Employee</button>` : ''}<button class="gc-back" data-nav="payroll">← Payroll</button><button class="gc-generate" data-contrib-generate title="Reload the contributions for these months and filters">${GI.refresh}Generate</button></div>${d.recorded ? '<span class="badge">Recorded from the remittance sheet</span>' : ''}${filters}</div><div class="table-wrap">${table(['Employee', 'Monthly<br>compensation', 'SSS EE', 'SSS ER', 'PhilHealth<br>declared salary', 'PhilHealth EE', 'PhilHealth ER', 'Pag-IBIG EE', 'Pag-IBIG ER', 'Loans', 'Employee<br>deductions', 'Action'],
        [...people.map(p => [`<span class="gc-emp"><i class="gc-av gc-av-${gcTone(p.name)}">${esc(gcIni(p.name))}</i>${esc(p.name)}</span>`, money(p.sssBasis), money(p.sssEE), money(p.sssER), money(p.phBasis), money(p.phEE), money(p.phER), money(p.piEE), money(p.piER), money(p.sssLoan + p.piLoan + (p.cashLoan || 0)), `<strong>${money(p.deductions)}</strong>`, p.employeeId && !d.recorded && !confOf(d, p.company ?? '').confirmed ? `<button class="gc-edit" data-contrib-edit="${esc(p.employeeId)}" title="Edit ${esc(p.name)}'s amounts for this month" aria-label="Edit ${esc(p.name)}">${GI.pen}</button>` : '']),
          [`<strong>${filtered ? 'Total (filtered)' : 'Total'}</strong>`, money(filtered ? tot('sssBasis') : t.basis), ...['sssEE', 'sssER', 'phBasis', 'phEE', 'phER', 'piEE', 'piER'].map(k => `<strong>${money(tot(k))}</strong>`), `<strong>${money(filtered ? tot('sssLoan') + tot('piLoan') + tot('cashLoan') : t.sssLoan + t.piLoan + (t.cashLoan || 0))}</strong>`, `<strong>${money(filtered ? tot('deductions') : t.deductions)}</strong>`, '']], 'No contributions for this month.')}</div>${(d.excluded || []).length ? `<p class="contrib-excluded"><strong>Not included this month</strong> (started with fewer than 15 workdays; remitted from next month): ${d.excluded.map(x => `${esc(x.name)} · started ${esc(x.startDate)} · ${x.workdays} workday${x.workdays === 1 ? '' : 's'}`).join('; ')}</p>` : ''}${confirmBar(d)}</section>`
      + `<div class="grid2 sum-grid"><section class="panel sum-panel"><div class="panel-head"><h2 class="sum-title"><i class="sum-head sum-head-red">${si('<path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="8" width="16" height="11" rx="2"/><path d="M16 13.5h.01"/>')}</i>Remittance</h2><span class="sum-meta">${esc(d.monthName)} | Paid to SSS, PhilHealth and Pag-IBIG</span></div><div class="panel-body">${lines(s.remittance, 'Total Remittance', s.total, 'red')}</div></section>`
      + `<section class="panel sum-panel"><div class="panel-head"><h2 class="sum-title"><i class="sum-head sum-head-red">${si('<circle cx="12" cy="7" r="3"/><circle cx="5" cy="10" r="2.3"/><circle cx="19" cy="10" r="2.3"/><path d="M7.5 20c0-2.8 2-4.8 4.5-4.8s4.5 2 4.5 4.8M1.5 19c0-2.2 1.5-3.8 3.5-3.8M22.5 19c0-2.2-1.5-3.8-3.5-3.8"/>')}</i>Employer Share</h2><span class="sum-meta">${esc(d.monthName)} | Paid by GDS, not deducted from pay</span></div><div class="panel-body">${lines(s.employer, 'Total Employer Share', s.employerTotal, 'gold')}</div></section></div>`
      + ratesPanel());
    // Edit: the employee's contribution basis and fixed premiums (applied from the chosen cutoff, with a reason and history).
    const refresh = () => render().catch(err => toast(err.message));
    document.querySelector('.content').onclick = e => {
      const b = e.target.closest('[data-contrib-edit]'); if (b) monthDialog(d.people.find(p => p.employeeId === b.dataset.contribEdit), d, refresh);
      if (e.target.closest('[data-contrib-generate]')) render().then(() => toast(`Contributions updated for ${monthLabel(month)}.`)).catch(err => toast(err.message));
      const cf = e.target.closest('[data-contrib-confirm]'); if (cf) confirmDialog(d, cf.dataset.contribConfirm, refresh);
      const ro = e.target.closest('[data-contrib-reopen]'); if (ro) reopenDialog(d, ro.dataset.contribReopen, refresh);
      if (e.target.closest('[data-contrib-add]')) addDialog(d.people.map(p => p.employeeId), refresh);
    };
    document.querySelector('.content').onchange = e => {
      if (e.target.matches('[data-contrib-company]')) { fCompany = e.target.value; refresh(); }
      else if (e.target.matches('[data-contrib-status]')) { fStatus = e.target.value; refresh(); }
    };
    document.querySelector('#contrib-period').onchange = e => { if (e.target.value) { month = e.target.value; processed = shiftMonth(month, 1); render().catch(err => toast(err.message)); } };
    document.querySelector('#contrib-month').onchange = e => { if (e.target.value) { processed = e.target.value; month = shiftMonth(processed, -1); render().catch(err => toast(err.message)); } };
  }
  // Edit: every amount of the employee's row for the month shown (employee and employer shares included).
  // Blank = the computed amount. Payroll and payslips do not change; the cutoff-based basis editor stays one click away.
  // The approved Rules & rates version in force at the end of the month (the tables payroll uses).
  const ruleFor = month => { const end = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10); const list = (rules() || []).filter(r => r.effectiveDate <= end).sort((a, b) => b.effectiveDate.localeCompare(a.effectiveDate)); const filled = r => (r.contributions?.SSS || []).some(b => b.employerFixed || b.employerRate); return list.find(r => r.approvedBy && filled(r)) || list.find(filled) || list[0] || null; };
  const peso2 = v => `₱${Number(v).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  // Dec 3, 2026 (HR): a typed employee share sets the employer share that goes with it. SSS: the bracket of the
  // contribution table whose employee share is the typed amount (employer share + EC of that bracket); PhilHealth:
  // equal shares. The employer box can still be changed by hand afterwards.
  function erFollowsEe(form, month) {
    const rule = ruleFor(month), note = form.querySelector('[data-cm-er-note]');
    const say = text => { note.textContent = text; note.hidden = !text; };
    form.elements.sssEE.addEventListener('input', () => {
      const ee = Number(form.elements.sssEE.value);
      if (form.elements.sssEE.value === '' || !Number.isFinite(ee)) return say('');
      const b = (rule?.contributions?.SSS || []).find(x => !x.rate && Math.abs((x.fixed || 0) - ee) < 0.005);
      if (!b) return say(`No SSS bracket has an employee share of ${peso2(ee)}. Type the employer share.`);
      const er = (b.employerFixed || 0) + (b.ec || 0);
      form.elements.sssER.value = er.toFixed(2);
      say(`SSS bracket ${peso2(b.from)}${b.to === null ? ' and over' : ` – ${peso2(b.to)}`}: employer ${peso2(b.employerFixed || 0)} + EC ${peso2(b.ec || 0)} = ${peso2(er)}.`);
    });
    form.elements.phEE.addEventListener('input', () => {
      const ee = Number(form.elements.phEE.value);
      if (form.elements.phEE.value !== '' && Number.isFinite(ee)) form.elements.phER.value = ee.toFixed(2);
    });
  }
  function monthDialog(p, d, refresh) {
    if (!p) return;
    const box = (k, label) => `<label class="field">${label}<span class="share-input"><span class="peso">₱</span><input type="number" min="0" step="0.01" name="${k}" value="${(p[k] ?? 0).toFixed(2)}" data-computed="${p.computed?.[k] ?? p[k] ?? 0}"></span>${p.computed && k in p.computed ? `<small class="share-state manual">Typed · computed ${money(p.computed[k])}</small>` : ''}</label>`;
    openDialog(`${d.monthName} · ${p.name}`, `<form class="dialog-body form-grid" id="cm-form">
      <p class="full sub">Amounts for ${esc(d.monthName)} only, as remitted. Payroll and payslips are not changed. Clear a box to use the computed amount.</p>
      <h3 class="full">SSS</h3>${box('sssBasis', 'Monthly compensation')}${box('sssEE', 'Employee share')}${box('sssER', 'Employer share (incl. EC)')}<p class="full cm-er-note" data-cm-er-note hidden></p>
      <h3 class="full">PhilHealth</h3>${box('phBasis', 'Declared salary')}${box('phEE', 'Employee share')}${box('phER', 'Employer share (follows the employee share)')}
      <h3 class="full">Pag-IBIG</h3>${box('piEE', 'Employee share')}${box('piER', 'Employer share')}
      <label class="field full">Reason (optional)<input name="reason" maxlength="500" value="${esc(p.edited?.reason || '')}"></label>
      <p class="full cb-saved" data-cm-msg hidden></p>
      <div class="full actions"><button class="primary">Save</button>${p.edited ? '<button type="button" data-cm-reset>Use computed amounts</button>' : ''}<button type="button" data-cm-basis>Change contribution basis from a cutoff…</button></div>
    </form>`, '<div class="dialog-foot"><button data-close>Close</button></div>');
    const form = dialog.querySelector('#cm-form');
    erFollowsEe(form, d.month);
    const send = async values => {
      try { await api('/contributions/month-edit', { employeeId: p.employeeId, month: d.month, values, reason: form.reason.value }); dialog.close?.(); toast(`Saved ${p.name} for ${d.monthName}.`); refresh(); }
      catch (error) { toast(error.message); }
    };
    form.addEventListener('submit', e => {
      e.preventDefault();
      // Only boxes that differ from the computed amount are stored; the rest keep following payroll.
      const values = {};
      for (const input of form.querySelectorAll('input[type=number]')) {
        if (input.value === '') continue;
        const v = Math.round(Number(input.value) * 100) / 100;
        if (Math.abs(v - Number(input.dataset.computed)) >= 0.005) values[input.name] = v;
      }
      send(values);
    });
    form.querySelector('[data-cm-reset]')?.addEventListener('click', () => send({}));
    form.querySelector('[data-cm-basis]').addEventListener('click', () => { dialog.close?.(); editContribution(p.employeeId, refresh); });
  }
  // Add employee for manual encoding: a registered employee who is not in payroll, or a new person.
  function addDialog(listed, refresh) {
    const choices = employees().filter(e => e.draft && !e.archived && !listed.includes(e.id)).sort((a, b) => a.name.localeCompare(b.name));
    openDialog('Add employee for manual encoding', `<form class="dialog-body form-grid" id="contrib-add-form">
      <label class="field full">Employee<select name="employeeId"><option value="">New person (not registered)</option>${choices.map(e => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select><small>Only people who are not paid through payroll are listed. They are added as “Remittance only”.</small></label>
      <label class="field" data-new>Last name<input name="lastName" maxlength="120"></label>
      <label class="field" data-new>First name<input name="firstName" maxlength="120"></label>
      <label class="field" data-new>Middle name<input name="middleName" maxlength="120"></label>
      <label class="field" data-new>Employee ID (optional)<input name="employeeNumber" maxlength="40" placeholder="e.g. 2016-0101"></label>
      <label class="field">Declared monthly compensation<input name="monthlySalary" type="number" min="1" step="0.01" required></label>
      <label class="field">Contributions start<input name="startMonth" type="month" value="${esc(month)}" required></label>
      <p class="legend full">After adding, the contribution form opens so the premiums can be typed if they differ from the tables.</p>
      <p class="form-error full hidden" role="alert" data-add-error></p>
      <div class="full"><button class="primary">Add employee</button></div></form>`);
    const form = dialog.querySelector('#contrib-add-form');
    const toggle = () => form.querySelectorAll('[data-new]').forEach(el => el.classList.toggle('hidden', !!form.elements.employeeId.value));
    form.elements.employeeId.onchange = toggle; toggle();
    form.onsubmit = async event => {
      event.preventDefault();
      const f = Object.fromEntries(new FormData(form));
      try {
        const added = await api('/contributions/employees', { ...f, monthlySalary: Number(f.monthlySalary) });
        dialog.close(); await render(); editContribution(added.id, refresh);
      } catch (error) { const box = form.querySelector('[data-add-error]'); box.textContent = error.message; box.classList.remove('hidden'); }
    };
  }
  return { render, setMonth: m => { if (/^\d{4}-\d{2}$/.test(m)) { month = m; processed = shiftMonth(m, 1); } } };
}
