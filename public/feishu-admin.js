// Settings → Feishu integration. Four switches, each off until an administrator turns it on.
export function mountFeishuHub(ctx, form) {
  const box = document.createElement('section');
  box.className = 'panel st-panel';
  box.id = 'st-feishu-hub';
  form.before(box);
  const source = (item) => item?.configured ? item.source : 'not set';
  const draw = (d, conflicts, people, allow = { ips: [], serverIp: '', office: [], pinned: [] }, leaveTypes = { owlynxTypes: [], feishuTypes: [] }, leaveReviews = [], message = '', ok = true) => {
    const sw = (name, label) => `<label class="field check"><input type="checkbox" name="${name}" ${d[name] ? 'checked' : ''}> ${label}</label>`;
    box.innerHTML = `<div class="st-head"><h2>Feishu integration</h2><span class="st-chip"><i></i>Off until you turn a part on</span></div><div class="panel-body">
      <p class="legend">TimeHub can use Feishu for notifications, sign-in, attendance and system email. Each part has its own switch and stays off until you turn it on. Secrets belong in the server environment, or are encrypted when HR_SETTINGS_KEY is set. They are never shown again. ${d.encryption ? 'Encryption is on.' : 'Encryption is off: leave the secret boxes blank and set the environment variables, or set HR_SETTINGS_KEY and restart.'} The checklist for the Feishu developer console is <strong>docs/feishu-setup.md</strong> in the HR repository.</p>
      ${message ? `<p class="${ok ? 'legend' : 'form-error'}">${ctx.esc(message)}</p>` : ''}
      <h3 class="st-group">IP allowlist</h3>
      <p class="legend">Feishu refuses app calls unless this server’s public address is on the app’s IP allowlist. In the Feishu developer console open <strong>GDS TimeHub → Security Settings → IP allowlist</strong>, turn it on, and add every address below.</p>
      <ul class="legend">${(allow.ips || []).map(ip => `<li><code>${ctx.esc(ip)}</code>${ip === allow.serverIp ? ' — this server' : ''}${allow.office?.includes(ip) ? ' — office Wi-Fi' : ''}${allow.pinned?.includes(ip) ? ' — set in FEISHU_SERVER_IP' : ''}</li>`).join('') || '<li>No address yet. Look up this server, and add the office Wi-Fi addresses under Settings → Office Wi-Fi.</li>'}</ul>
      <p class="actions"><button type="button" data-fh="ip">Look up this server’s address</button></p>
      <form data-feishu-hub class="form-grid">
        <h3 class="st-group">1. Notifications</h3>
        <p class="legend">Group cards use the custom-bot webhook. Direct messages use the Feishu app and the employee mapping below. Cards open TimeHub; they do not approve anything inside Feishu. Webhook: <strong>${ctx.esc(source(d.secrets.webhookUrl))}</strong>. Signing secret: <strong>${ctx.esc(source(d.secrets.webhookSecret))}</strong>.</p>
        ${sw('notifications', 'On: send TimeHub alerts to Feishu')}
        ${sw('direct', 'Also send direct messages (memos, notices to explain, payroll, overdue items)')}
        <label class="field">Webhook address<input name="webhookUrl" type="password" autocomplete="off" placeholder="Leave blank to keep the saved one"></label>
        <label class="field">Signing secret<input name="webhookSecret" type="password" autocomplete="off" placeholder="Leave blank to keep the saved one"></label>
        <h3 class="st-group">2. Sign in with Feishu</h3>
        <p class="legend">Matches the verified Feishu company email to an existing TimeHub account. Unknown people are not given an account. Password and authenticator sign-in stay. Administrator accounts still use their password and TimeHub authenticator only. Redirect URL to register: <code>${ctx.esc(d.callbackUrl)}</code>. App ID: <strong>${ctx.esc(d.appId || 'not set')}</strong> (${ctx.esc(source(d.secrets.appId))}). App secret: <strong>${ctx.esc(source(d.secrets.appSecret))}</strong>.</p>
        ${sw('login', 'On: allow sign-in with Feishu, matched by verified company email')}
        <label class="field">App ID<input name="appId" autocomplete="off" placeholder="${ctx.esc(d.appId || 'cli_…')}"></label>
        <label class="field">App Secret<input name="appSecret" type="password" autocomplete="off" placeholder="Leave blank to keep the saved one"></label>
        <label class="field">Encrypt Key<input name="encryptKey" type="password" autocomplete="off" placeholder="Only if Feishu showed one. Not used for events yet."></label>
        <label class="field">Verification Token<input name="verificationToken" type="password" autocomplete="off" placeholder="Only if Feishu showed one. Not used for events yet."></label>
        <h3 class="st-group">3. Attendance sync</h3>
        <p class="legend">Imports Feishu clock-in and clock-out for mapped employees. Records are marked Feishu and are not approved. Approved days, TimeHub clocks and corrections are left as they are; differences wait in the review list. Last sync: ${d.lastAttendanceAt ? ctx.esc(d.lastAttendanceAt) : 'never'}. ${d.lastAttendanceError ? `Last error: ${ctx.esc(d.lastAttendanceError)}` : ''}</p>
        ${sw('attendance', 'On: import Feishu attendance on the hourly schedule')}
        <label class="field">Days to look back (attendance and leave)<input name="lookbackDays" type="number" min="1" max="31" value="${d.lookbackDays || 7}"></label>
        <h3 class="st-group">4. Leave sync</h3>
        <p class="legend">Imports leave that is already approved in Feishu Attendance, so an employee who files leave in Feishu does not file it again here. Each leave is matched to an employee and to a TimeHub leave type, then recorded as approved. Anything that cannot be matched or applied (unmapped type, not eligible, not enough credits, overlaps existing leave or posted payroll) waits in the review list below. A leave later withdrawn in Feishu is flagged, never cancelled — approved TimeHub leave is final. Last sync: ${d.lastLeaveAt ? ctx.esc(d.lastLeaveAt) : 'never'}. ${d.lastLeaveError ? `Last error: ${ctx.esc(d.lastLeaveError)}` : ''}</p>
        ${sw('leave', 'On: import approved Feishu leave on the hourly schedule')}
        <h3 class="st-group">5. System email through Feishu Mail</h3>
        <p class="legend">SMTP with the mailbox’s app password (smtp.feishu.cn, port 465). If Feishu refuses a message, TimeHub uses the current HR_SMTP_* mail. Mailbox: <strong>${ctx.esc(source(d.secrets.smtpUser))}</strong>. App password: <strong>${ctx.esc(source(d.secrets.smtpPass))}</strong>. From: <strong>${ctx.esc(source(d.secrets.mailFrom))}</strong>. ${d.lastMailError ? `Last error: ${ctx.esc(d.lastMailError)}` : ''}</p>
        ${sw('mail', 'On: send system email through Feishu Mail')}
        <label class="field">Mailbox address<input name="smtpUser" type="email" autocomplete="off" placeholder="name@company.com"></label>
        <label class="field">App password<input name="smtpPass" type="password" autocomplete="off" placeholder="Leave blank to keep the saved one"></label>
        <label class="field">From address<input name="mailFrom" type="email" autocomplete="off" placeholder="Same mailbox if blank on the server"></label>
        <label class="field">Test email to<input name="testTo" type="email" autocomplete="off" placeholder="you@company.com"></label>
        <div class="actions">
          <button class="primary" type="submit">Save Feishu settings</button>
          <button type="button" data-fh="app">Test app connection</button>
          <button type="button" data-fh="notify">Test notification</button>
          <button type="button" data-fh="attendance">Test attendance connection</button>
          <button type="button" data-fh="sync">Sync attendance now</button>
          <button type="button" data-fh="leave-test">Test leave connection</button>
          <button type="button" data-fh="leave-sync">Sync leave now</button>
          <button type="button" data-fh="mail">Send test email</button>
        </div>
      </form>
      <h3 class="st-group">Employee Feishu accounts</h3>
      <p class="legend">Map each employee to a Feishu user ID (used for attendance), open_id (used for direct messages) or company email. Leave a row blank to clear it.</p>
      <div class="table-scroll"><table class="data"><thead><tr><th>Employee</th><th>Work email</th><th>Feishu email</th><th>Feishu user ID</th><th>Feishu open_id</th><th></th></tr></thead><tbody>
        ${(people || []).map(p => `<tr data-emp="${ctx.esc(p.employeeId)}"><td>${ctx.esc(p.name)}<br><small>${ctx.esc(p.employeeNumber || p.employeeId)}</small></td><td>${ctx.esc(p.workEmail || '')}</td>
          <td><input data-k="email" value="${ctx.esc(p.email || '')}" aria-label="Feishu email for ${ctx.esc(p.name)}"></td>
          <td><input data-k="userId" value="${ctx.esc(p.userId || '')}" aria-label="Feishu user ID for ${ctx.esc(p.name)}"></td>
          <td><input data-k="openId" value="${ctx.esc(p.openId || '')}" aria-label="Feishu open_id for ${ctx.esc(p.name)}"></td>
          <td><button type="button" class="small" data-save-emp="${ctx.esc(p.employeeId)}">Save</button></td></tr>`).join('') || '<tr><td colspan="6">No employees yet.</td></tr>'}
      </tbody></table></div>
      <h3 class="st-group">Attendance to review (${conflicts.length})</h3>
      <div class="table-scroll"><table class="data"><thead><tr><th>Employee</th><th>Date</th><th>TimeHub</th><th>Feishu</th><th>Why it was not imported</th><th></th></tr></thead><tbody>
        ${conflicts.map(c => `<tr><td>${ctx.esc(c.employeeName)}</td><td>${ctx.esc(c.date)}</td><td>${ctx.esc(c.existingIn || '—')}–${ctx.esc(c.existingOut || '—')}</td><td>${ctx.esc(c.feishuIn || '—')}–${ctx.esc(c.feishuOut || '—')}</td><td>${ctx.esc(c.reason)}</td>
          <td><button type="button" class="small" data-keep="${ctx.esc(c.id)}">Keep TimeHub</button> <button type="button" class="small" data-apply="${ctx.esc(c.id)}">Use Feishu times</button></td></tr>`).join('') || '<tr><td colspan="6">Nothing to review.</td></tr>'}
      </tbody></table></div>
      <h3 class="st-group">Leave types</h3>
      <p class="legend">Match each Feishu leave type to a TimeHub leave type. A type appears here once it has been seen in a sync. A new type is guessed by name; set it here if the guess is wrong. Leave the choice blank to send that type to the review list instead.</p>
      <div class="table-scroll"><table class="data"><thead><tr><th>Feishu leave type</th><th>TimeHub leave type</th><th>Last seen</th></tr></thead><tbody>
        ${(leaveTypes.feishuTypes || []).map(t => `<tr><td>${ctx.esc(t.name)}${t.mapped ? '' : ' <small>(auto)</small>'}</td>
          <td><select data-leave-type="${ctx.esc(t.uniqId)}" aria-label="TimeHub leave type for ${ctx.esc(t.name)}"><option value="">— review it —</option>${(leaveTypes.owlynxTypes || []).map(o => `<option value="${ctx.esc(o.id)}" ${o.id === t.mappedTo ? 'selected' : ''}>${ctx.esc(o.name)}</option>`).join('')}</select></td>
          <td><small>${ctx.esc((t.lastSeen || '').slice(0, 10))}</small></td></tr>`).join('') || '<tr><td colspan="3">No Feishu leave type seen yet. Run a leave sync.</td></tr>'}
      </tbody></table></div>
      <h3 class="st-group">Leave to review (${leaveReviews.length})</h3>
      <div class="table-scroll"><table class="data"><thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Why it was not imported</th><th></th></tr></thead><tbody>
        ${leaveReviews.map(r => `<tr><td>${ctx.esc(r.employeeName)}</td><td>${ctx.esc(r.typeName || '—')}</td><td>${ctx.esc(r.dateFrom)}${r.dateTo && r.dateTo !== r.dateFrom ? ` → ${ctx.esc(r.dateTo)}` : ''}</td><td>${ctx.esc(r.reason)}</td>
          <td><button type="button" class="small" data-leave-retry="${ctx.esc(r.id)}">Retry</button> <button type="button" class="small" data-leave-dismiss="${ctx.esc(r.id)}">Dismiss</button></td></tr>`).join('') || '<tr><td colspan="5">Nothing to review.</td></tr>'}
      </tbody></table></div>
    </div>`;
    box._status = d;
  };
  const load = async (message = '', ok = true) => {
    const [d, conflicts, people, allow, leaveTypes, leaveReviews] = await Promise.all([
      ctx.api('/integrations/feishu-hub'), ctx.api('/integrations/feishu-hub/attendance/conflicts'), ctx.api('/integrations/feishu-hub/employees'),
      ctx.api('/integrations/feishu-hub/allowlist'), ctx.api('/integrations/feishu-hub/leave/types'), ctx.api('/integrations/feishu-hub/leave/reviews'),
    ]);
    draw(d, conflicts, people, allow, leaveTypes, leaveReviews, message, ok);
  };
  box.addEventListener('submit', async event => {
    const f = event.target.closest('[data-feishu-hub]'); if (!f) return;
    event.preventDefault();
    const body = {
      notifications: f.elements.notifications.checked, direct: f.elements.direct.checked, login: f.elements.login.checked,
      attendance: f.elements.attendance.checked, leave: f.elements.leave.checked, mail: f.elements.mail.checked, lookbackDays: Number(f.elements.lookbackDays.value),
      secrets: Object.fromEntries(['webhookUrl', 'webhookSecret', 'appId', 'appSecret', 'encryptKey', 'verificationToken', 'smtpUser', 'smtpPass', 'mailFrom'].map(name => [name, f.elements[name].value])),
    };
    try { await load(); await ctx.api('/integrations/feishu-hub', body); await load('Saved.'); } catch (error) { try { await load(error.message, false); } catch { /* keep the form */ ctx.toast(error.message); } }
  });
  box.addEventListener('click', async event => {
    const b = event.target.closest('button'); if (!b || b.type === 'submit') return;
    try {
      if (b.dataset.fh === 'ip') { const r = await ctx.api('/integrations/feishu-hub/allowlist', {}); await load(`This server’s address is ${r.serverIp}. Add it to the Feishu IP allowlist.`); }
      if (b.dataset.fh === 'app') { const r = await ctx.api('/integrations/feishu-hub/app/test', {}); await load(`App connection ok (${r.appId}).`); }
      if (b.dataset.fh === 'notify') { const r = await ctx.api('/integrations/feishu-hub/notify/test', {}); await load(`Test sent: ${r.sent.join(', ')}.`); }
      if (b.dataset.fh === 'attendance') { const r = await ctx.api('/integrations/feishu-hub/attendance/test', {}); await load(r.message); }
      if (b.dataset.fh === 'sync') { const r = await ctx.api('/integrations/feishu-hub/attendance/sync', {}); await load(`Sync finished. Imported ${r.imported}, updated ${r.updated}, unchanged ${r.unchanged}, to review ${r.conflicts}.`); }
      if (b.dataset.fh === 'leave-test') { const r = await ctx.api('/integrations/feishu-hub/leave/test', {}); await load(r.message); }
      if (b.dataset.fh === 'leave-sync') { const r = await ctx.api('/integrations/feishu-hub/leave/sync', {}); await load(`Leave sync finished. Approved ${r.imported}, pending ${r.pending}, unchanged ${r.unchanged}, to review ${r.conflicts}.`); }
      if (b.dataset.fh === 'mail') {
        const to = box.querySelector('[name="testTo"]').value.trim();
        const r = await ctx.api('/integrations/feishu-hub/mail/test', { to });
        await load(r.via === 'feishu' ? 'Test email sent through Feishu.' : `Feishu mail failed (${r.feishuError}). The test went out through the current mail instead.`);
      }
      if (b.dataset.saveEmp) {
        const row = b.closest('tr');
        const value = key => row.querySelector(`[data-k="${key}"]`).value.trim();
        await ctx.api('/integrations/feishu-hub/employees', { employeeId: b.dataset.saveEmp, email: value('email'), userId: value('userId'), openId: value('openId') });
        await load('Feishu account saved.');
      }
      if (b.dataset.keep) { await ctx.api(`/integrations/feishu-hub/attendance/conflicts/${b.dataset.keep}`, { action: 'keep' }); await load('TimeHub record kept.'); }
      if (b.dataset.apply) {
        const note = window.prompt('Reason for using the Feishu clock times (required):');
        if (!note) return;
        await ctx.api(`/integrations/feishu-hub/attendance/conflicts/${b.dataset.apply}`, { action: 'apply', note });
        await load('Feishu times saved. The day still needs HR approval unless it was already approved.');
      }
      if (b.dataset.leaveRetry) { const r = await ctx.api(`/integrations/feishu-hub/leave/reviews/${b.dataset.leaveRetry}`, { action: 'retry' }); await load(r.approved ? 'Leave imported and approved.' : 'Leave imported; it is waiting for an approver in TimeHub.'); }
      if (b.dataset.leaveDismiss) {
        const note = window.prompt('Reason for dismissing this leave (optional):') ?? '';
        await ctx.api(`/integrations/feishu-hub/leave/reviews/${b.dataset.leaveDismiss}`, { action: 'dismiss', note });
        await load('Leave review item dismissed.');
      }
    } catch (error) { try { await load(error.message, false); } catch { ctx.toast(error.message); } }
  });
  box.addEventListener('change', async event => {
    const sel = event.target.closest('[data-leave-type]'); if (!sel) return;
    try { await ctx.api('/integrations/feishu-hub/leave/types', { uniqId: sel.dataset.leaveType, typeId: sel.value }); await load('Leave type mapping saved.'); }
    catch (error) { try { await load(error.message, false); } catch { ctx.toast(error.message); } }
  });
  load().catch(error => { box.innerHTML = `<div class="panel-body"><p class="muted">Feishu integration settings are available after the HR server restarts. (${ctx.esc(error.message)})</p></div>`; });
}
