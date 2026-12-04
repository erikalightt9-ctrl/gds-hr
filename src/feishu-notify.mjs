// Richer Feishu notifications. Off until Settings → Feishu integration → Notifications is on.
// HR alerts go to the group as an interactive card (deep link back to TimeHub). Employee alerts
// for memos, notices to explain, payroll and overdue items can also be direct messages.
// Approving inside Feishu is not supported: the card only opens TimeHub.
import { AppError, permit } from './service.mjs';
import { feishuFlags, feishuCredentials, ensureFeishuTables } from './feishu-hub.mjs';
import { feishuSign } from './feishu.mjs';

const HR_RULES = [
  [/leave application|leave request/i, { title: 'Leave request', path: '#/leave' }],
  [/overtime/i, { title: 'Overtime', path: '#/attendance' }],
  [/attendance request|attendance correction|time correction|incomplete attendance/i, { title: 'Attendance correction', path: '#/attendance' }],
  [/explanation/i, { title: 'Late explanation', path: '#/attendance' }],
  [/notice to explain|\bNTE\b|due process/i, { title: 'Notice to Explain', path: '#/discipline' }],
  [/memo|acknowledg/i, { title: 'Memo', path: '#/memos' }],
  [/payslip|payroll|final pay/i, { title: 'Payroll', path: '#/payroll' }],
  [/overdue|escalat|still has no|waiting [0-9]+ hour/i, { title: 'Overdue item', path: '#/attendance' }],
];
const EMPLOYEE_RULES = [
  [/notice to explain|\bNTE\b|due process/i, { title: 'Notice to Explain', path: '#/discipline' }],
  [/memo|acknowledg|daily reminder/i, { title: 'Memo', path: '#/memos' }],
  [/payslip|payroll|final pay/i, { title: 'Payroll', path: '#/payroll' }],
  [/overdue|still has no|records to correct|need(s)? your action/i, { title: 'Action needed', path: '#/attendance' }],
];

export function classifyFeishuNotice(message, audience) {
  const text = String(message || '');
  for (const [pattern, meta] of (audience === 'employee' ? EMPLOYEE_RULES : HR_RULES)) {
    if (pattern.test(text)) return { ...meta, text };
  }
  return audience === 'employee' ? null : { title: 'TimeHub', path: '#/dashboard', text };
}

export function feishuCard({ title, lines, url }) {
  const body = lines.map(line => `• ${String(line).replace(/[<>]/g, '')}`).join('\n').slice(0, 4000);
  return {
    config: { wide_screen_mode: true },
    header: { template: 'red', title: { tag: 'plain_text', content: `TimeHub · ${title}`.slice(0, 80) } },
    elements: [
      { tag: 'div', text: { tag: 'lark_md', content: body || 'TimeHub notification' } },
      ...(url ? [{ tag: 'action', actions: [{ tag: 'button', text: { tag: 'plain_text', content: 'Open in TimeHub' }, type: 'primary', url, multi_url: { url, pc_url: url, android_url: url, ios_url: url } }] }] : []),
    ],
  };
}

function openIdFor(store, employeeId) {
  ensureFeishuTables(store);
  const mapped = store.db.prepare('SELECT open_id, user_id FROM feishu_employees WHERE employee_id=?').get(employeeId);
  if (mapped?.open_id) return { id: mapped.open_id, type: 'open_id' };
  if (mapped?.user_id) return { id: mapped.user_id, type: 'user_id' };
  const user = store.db.prepare('SELECT id FROM users WHERE employee_id=? AND disabled=0 ORDER BY role=\'employee\' DESC').get(employeeId);
  const link = user && store.db.prepare('SELECT open_id FROM feishu_links WHERE user_id=?').get(user.id);
  return link?.open_id ? { id: link.open_id, type: 'open_id' } : null;
}

async function tenantToken(creds, fetchImpl, cache) {
  if (cache.token && cache.until > Date.now()) return cache.token;
  const base = creds.domain === 'lark' ? 'https://open.larksuite.com' : 'https://open.feishu.cn';
  const response = await fetchImpl(`${base}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify({ app_id: creds.appId, app_secret: creds.appSecret }), signal: AbortSignal.timeout(10000),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || body.code !== 0 || !body.tenant_access_token) throw new Error(body.msg || `Feishu refused the app credentials (${response.status}).`);
  cache.token = body.tenant_access_token; cache.base = base; cache.until = Date.now() + Math.max(60, (body.expire || 7200) - 120) * 1000;
  return cache.token;
}

async function postCard(store, { creds, card, receive, fetchImpl, cache }) {
  if (receive) {
    const token = await tenantToken(creds, fetchImpl, cache);
    const response = await fetchImpl(`${cache.base}/open-apis/im/v1/messages?receive_id_type=${receive.type}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json; charset=utf-8', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ receive_id: receive.id, msg_type: 'interactive', content: JSON.stringify(card) }), signal: AbortSignal.timeout(10000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || body.code !== 0) throw new Error(body.msg || `Feishu did not accept the direct message (${response.status}).`);
    return;
  }
  const payload = { msg_type: 'interactive', card };
  if (creds.webhookSecret) {
    const timestamp = String(Math.floor(Date.now() / 1000));
    Object.assign(payload, { timestamp, sign: feishuSign(timestamp, creds.webhookSecret) });
  }
  const response = await fetchImpl(creds.webhookUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(10000) });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || (body.code ?? body.StatusCode ?? 0) !== 0) throw new Error(body.msg || body.StatusMessage || `Feishu replied ${response.status}`);
}

function noteError(store, error) {
  try {
    const flags = feishuFlags(store);
    store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data")
      .run(JSON.stringify({ ...flags, lastNotifyError: String(error).slice(0, 300), lastNotifyErrorAt: new Date().toISOString() }));
  } catch { /* an alert must never break the HR action */ }
}

// Queues cards for a few seconds so a busy minute is one group card, same idea as the plain-text alerts.
export function attachFeishuNotify(store) {
  const queue = [];
  let timer = null;
  const cache = {};
  const flush = () => {
    clearTimeout(timer); timer = null;
    const batch = queue.splice(0);
    if (!batch.length) return store.feishuNotifyPending || Promise.resolve();
    const run = (store.feishuNotifyPending || Promise.resolve()).then(async () => {
      const flags = feishuFlags(store);
      if (!flags.notifications) return;
      let creds;
      try { creds = feishuCredentials(store); } catch (error) { noteError(store, error.message); return; }
      const fetchImpl = store.feishuFetch || globalThis.fetch;
      const origin = store.feishuOrigin || '';
      const hr = batch.filter(item => item.employeeId == null);
      if (hr.length && creds.webhookUrl) {
        const first = classifyFeishuNotice(hr[0].line, 'hr');
        const card = feishuCard({ title: hr.length === 1 ? first.title : 'Notifications', lines: hr.map(item => item.line), url: origin ? `${origin}/${first.path}` : '' });
        try { await postCard(store, { creds, card, fetchImpl, cache }); } catch (error) { noteError(store, error.message); }
      }
      if (!flags.direct || !(creds.appId && creds.appSecret)) return;
      for (const item of batch) {
        if (item.employeeId == null) continue;
        const meta = classifyFeishuNotice(item.line, 'employee');
        if (!meta) continue;
        const receive = openIdFor(store, item.employeeId);
        if (!receive) { noteError(store, `No Feishu account is mapped for ${item.employeeId}.`); continue; }
        const card = feishuCard({ title: meta.title, lines: [item.line], url: origin ? `${origin}/${meta.path}` : '' });
        try { await postCard(store, { creds, card, receive, fetchImpl, cache }); } catch (error) { noteError(store, error.message); }
      }
    }).catch(error => noteError(store, error.message));
    store.feishuNotifyPending = run;
    return run;
  };
  store.feishuNotify = (line, employeeId = null) => {
    try {
      const flags = feishuFlags(store);
      if (!flags.notifications) return false;
      const text = String(line || '').slice(0, 500);
      if (employeeId != null) {
        if (!flags.direct || !classifyFeishuNotice(text, 'employee')) return false;
        queue.push({ line: text, employeeId });
      } else queue.push({ line: text, employeeId: null });
      if (!timer) { timer = setTimeout(flush, store.feishuDelay ?? 3000); timer.unref?.(); }
      return employeeId == null && !!feishuCredentials(store).webhookUrl;
    } catch { return false; }
  };
  store.feishuNotifyFlush = flush;
  return { flush };
}

export async function sendFeishuNotifyTest(store, actor, { employeeId = '', env = process.env } = {}) {
  permit(actor, ['admin']);
  const creds = feishuCredentials(store, env);
  const fetchImpl = store.feishuFetch || globalThis.fetch;
  const origin = store.feishuOrigin || '';
  const card = feishuCard({ title: 'Test', lines: [`Test message from TimeHub (${actor.username}). This is not a live approval.`], url: origin ? `${origin}/#/dashboard` : '' });
  const sent = [];
  if (creds.webhookUrl) {
    try { await postCard(store, { creds, card, fetchImpl, cache: {} }); sent.push('group'); } catch (error) { throw new AppError(error.message, 502); }
  }
  if (employeeId) {
    if (!(creds.appId && creds.appSecret)) throw new AppError('Direct messages need the Feishu app App ID and App Secret.', 400);
    const receive = openIdFor(store, employeeId);
    if (!receive) throw new AppError('Map that employee to a Feishu account first.', 400);
    try { await postCard(store, { creds, card, receive, fetchImpl, cache: {} }); sent.push('direct'); } catch (error) { throw new AppError(error.message, 502); }
  }
  if (!sent.length) throw new AppError('Add a group webhook or choose an employee to test a direct message.', 400);
  return { ok: true, sent };
}

export async function testFeishuApp(store, actor, { env = process.env } = {}) {
  permit(actor, ['admin']);
  const creds = feishuCredentials(store, env);
  if (!(creds.appId && creds.appSecret)) throw new AppError('Add the Feishu App ID and App Secret first.', 400);
  try {
    await tenantToken(creds, store.feishuFetch || globalThis.fetch, {});
    return { ok: true, appId: creds.appId, domain: creds.domain };
  } catch (error) { throw new AppError(error.message, 502); }
}
