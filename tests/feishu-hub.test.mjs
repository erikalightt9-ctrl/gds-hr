import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { addUser, login, totpCode } from '../src/auth.mjs';
import { completeState, admin } from './helpers.mjs';
import { saveFeishu } from '../src/feishu.mjs';
import { connectFeishu } from '../src/feishu.mjs';
import { saveFeishuLogin, startFeishu, finishFeishu, completeFeishuTotp } from '../src/feishu-login.mjs';
import { feishuHubStatus, saveFeishuHub, saveFeishuEmployee, feishuCredentials, feishuAllowlist, lookupFeishuEgressIp, explainFeishuFailure } from '../src/feishu-hub.mjs';
import { attachFeishuNotify, classifyFeishuNotice, feishuCard } from '../src/feishu-notify.mjs';
import { syncFeishuAttendance, feishuConflictList, resolveFeishuConflict, manilaStamp } from '../src/feishu-attendance.mjs';
import { activeMailer } from '../src/feishu-mail.mjs';

const HOOK = 'https://open.feishu.cn/open-apis/bot/v2/hook/11111111-2222-3333-4444-555555555555';
const APP = { appId: 'cli_a1b2c3d4e5f6a7b8', appSecret: 'not-a-real-secret-0123456789' };
const KEY = { HR_SETTINGS_KEY: 'test-settings-key-0123456789' };
const ORIGIN = 'https://hr.example.test';

function setup() {
  const store = new Store(':memory:');
  store.write(completeState());
  return store;
}
const stateOf = url => new URL(url).searchParams.get('state');

test('the Feishu IP allowlist lists the server and office addresses and explains a rejected call', async () => {
  const store = setup();
  store.db.exec('CREATE TABLE IF NOT EXISTS office_networks(ip TEXT PRIMARY KEY, label TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL)');
  store.db.prepare('INSERT INTO office_networks VALUES(?,?,?,?)').run('122.54.125.10', 'Office Wi-Fi', 'admin', '2026-12-04T00:00:00.000Z');
  assert.throws(() => feishuAllowlist(store, { username: 'hr', role: 'hr' }, { env: {} }), /permission/);
  const listed = feishuAllowlist(store, admin, { env: { FEISHU_SERVER_IP: '203.0.113.8, 122.54.125.10' } });
  assert.deepEqual(listed.ips, ['203.0.113.8', '122.54.125.10']);
  assert.match(listed.steps.join(' '), /IP allowlist/);
  const looked = await lookupFeishuEgressIp(store, admin, { env: {}, fetchImpl: async () => ({ ok: true, text: async () => 'fl=1\nip=198.51.100.20\n' }) });
  assert.equal(looked.serverIp, '198.51.100.20');
  assert.ok(looked.ips.includes('122.54.125.10'));
  await assert.rejects(lookupFeishuEgressIp(store, admin, { env: {}, fetchImpl: async () => ({ ok: true, text: async () => 'nope' }) }), /public address/);
  assert.match(explainFeishuFailure({ code: 99991672, msg: 'source ip is not in the ip white list' }), /IP allowlist/);
  store.close();
});

test('the four Feishu switches default to off and only an administrator can change them', () => {
  const store = setup();
  const status = feishuHubStatus(store, admin, { origin: ORIGIN, env: {} });
  assert.equal(status.notifications, false);
  assert.equal(status.direct, false);
  assert.equal(status.login, false);
  assert.equal(status.attendance, false);
  assert.equal(status.mail, false);
  assert.equal(status.callbackUrl, `${ORIGIN}/api/login/feishu/callback`);
  assert.throws(() => saveFeishuHub(store, { id: 'h', username: 'hr', role: 'hr' }, { notifications: true }, { env: {} }), /permission/);
  store.close();
});

test('secrets pasted in Settings are encrypted and never returned', () => {
  const store = setup();
  assert.throws(() => saveFeishuHub(store, admin, { secrets: { appSecret: 'super-secret-value' } }, { env: {} }), /HR_SETTINGS_KEY/);
  saveFeishuHub(store, admin, { secrets: { appId: APP.appId, appSecret: 'super-secret-value', webhookUrl: HOOK } }, { env: KEY });
  const raw = store.db.prepare("SELECT value FROM app_secrets WHERE key='feishu:appSecret'").get().value;
  assert.match(raw, /^enc1:/);
  assert.equal(raw.includes('super-secret-value'), false);
  const status = feishuHubStatus(store, admin, { env: KEY });
  assert.equal(JSON.stringify(status).includes('super-secret-value'), false);
  assert.equal(status.appId, APP.appId);
  assert.equal(status.secrets.appSecret.source, 'encrypted');
  assert.equal(feishuCredentials(store, { ...KEY, FEISHU_APP_SECRET: 'from-the-environment' }).appSecret, 'from-the-environment');
  const audit = JSON.stringify(store.db.prepare("SELECT after_json FROM audit WHERE record_id='feishu-hub'").all());
  assert.equal(audit.includes('super-secret-value'), false);
  store.close();
});

test('notification cards go to the group, direct messages go to a mapped employee, and both stay quiet while off', async () => {
  const store = setup();
  const sent = [];
  const fetchImpl = async (url, init = {}) => {
    sent.push({ url, body: init.body ? JSON.parse(init.body) : null });
    if (String(url).includes('tenant_access_token')) return { ok: true, json: async () => ({ code: 0, tenant_access_token: 'tenant-token', expire: 7200 }) };
    return { ok: true, json: async () => ({ code: 0, msg: 'success' }) };
  };
  saveFeishu(store, admin, { webhook: HOOK, secret: 'abc123secret', enabled: true });
  saveFeishuLogin(store, admin, { ...APP, enabled: false });
  const feishu = connectFeishu(store, { fetchImpl, delayMs: 0, origin: ORIGIN });
  attachFeishuNotify(store);
  store.notify(null, 'EMP-001: new leave application LV-2026-0009.');
  store.notify('EMP-001', 'Reminder from HR: please read and acknowledge memo MEMO-2026-0008.');
  await feishu.flush();
  assert.equal(sent.filter(call => call.url === HOOK && call.body.msg_type === 'text').length, 1, 'the existing plain-text alert still runs while the new switch is off');
  assert.equal(sent.some(call => call.url.includes('/im/')), false);

  sent.length = 0;
  saveFeishuHub(store, admin, { notifications: true, direct: true }, { env: {} });
  saveFeishuEmployee(store, admin, { employeeId: 'EMP-001', openId: 'ou_employee1', userId: 'fsuser1', email: 'alex@gds.example' });
  store.notify(null, 'EMP-001: new attendance request AR-2026-0004.');
  store.notify('EMP-001', 'Your payslip for 2026-12-01 to 2026-12-15 is available.');
  store.notify('EMP-001', 'Your leave was approved.');
  await feishu.flush();
  const card = sent.find(call => call.url === HOOK);
  assert.equal(card.body.msg_type, 'interactive');
  assert.match(JSON.stringify(card.body.card), /AR-2026-0004/);
  assert.match(JSON.stringify(card.body.card), /Open in TimeHub/);
  assert.match(JSON.stringify(card.body.card), /#\/attendance/);
  assert.ok(card.body.sign, 'group card is signed');
  const direct = sent.find(call => String(call.url).includes('/im/v1/messages'));
  assert.equal(direct.body.receive_id, 'ou_employee1');
  assert.match(direct.body.content, /payslip/);
  assert.equal(sent.some(call => JSON.stringify(call.body).includes('leave was approved')), false, 'ordinary employee notices are not direct messages');
  assert.equal(classifyFeishuNotice('nothing in particular', 'employee'), null);
  assert.equal(feishuCard({ title: 'Test', lines: ['Hello'], url: `${ORIGIN}/#/dashboard` }).header.title.content, 'TimeHub · Test');
  store.close();
});

test('sign-in matches a verified company email, refuses strangers and administrators, and still asks for the authenticator', async () => {
  const store = setup();
  const before = store.db.prepare('SELECT COUNT(*) AS n FROM users').get().n;
  await addUser(store, { username: 'emp1', password: 'employee-pass-123', role: 'employee', employeeId: 'EMP-001', email: 'Alex@Gds.example' }, admin);
  saveFeishuLogin(store, admin, { ...APP, enabled: true });
  saveFeishuHub(store, admin, { login: true }, { env: {} });
  const identity = (openId, extra = {}) => async (url) => {
    if (url.endsWith('/oauth/token')) return { ok: true, json: async () => ({ code: 0, access_token: 'u-token' }) };
    if (url.endsWith('/user_info')) return { ok: true, json: async () => ({ code: 0, data: { open_id: openId, union_id: 'on_1', name: 'Alex', user_id: 'fsuser1', email: 'personal@example.com', ...extra } }) };
    throw new Error(url);
  };
  const sign = (fetchImpl) => finishFeishu(store, { code: 'c', state: stateOf(startFeishu(store, { kind: 'login' }, { origin: ORIGIN })) }, { origin: ORIGIN, fetchImpl });
  await assert.rejects(sign(identity('ou_stranger', { email: 'personal@example.com' })), /verified company email|No TimeHub account/i);
  assert.equal(store.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, before + 1, 'no account is created');
  const matched = await sign(identity('ou_alex', { enterprise_email: 'alex@gds.example' }));
  assert.equal(matched.kind, 'login');
  assert.equal(matched.user.username, 'emp1');
  assert.equal(store.db.prepare('SELECT open_id FROM feishu_employees WHERE employee_id=?').get('EMP-001').open_id, 'ou_alex');

  const other = await addUser(store, { username: 'emp2', password: 'employee-pass-123', role: 'hr', email: 'alex@gds.example' }, admin);
  await assert.rejects(sign(identity('ou_other', { enterprise_email: 'alex@gds.example' })), /more than one/i);
  store.db.prepare('DELETE FROM users WHERE id=?').run(other.id);

  await addUser(store, { username: 'gds.admin', password: 'initial-password-123', role: 'admin', email: 'boss@gds.example' }, admin);
  await assert.rejects(sign(identity('ou_boss', { enterprise_email: 'boss@gds.example' })), /administrator/i);

  store.db.prepare('UPDATE users SET mfa_secret=? WHERE username=?').run('JBSWY3DPEHPK3PXP', 'emp1');
  const pending = await sign(identity('ou_alex', { enterprise_email: 'alex@gds.example' }));
  assert.equal(pending.kind, 'totp');
  assert.throws(() => completeFeishuTotp(store, pending.pendingToken, '000000'), /authenticator/i);
  const user = completeFeishuTotp(store, pending.pendingToken, totpCode('JBSWY3DPEHPK3PXP'));
  assert.equal(user.username, 'emp1');
  const nextCode = totpCode('JBSWY3DPEHPK3PXP', (Math.floor(Date.now() / 30000) + 1) * 30000);
  assert.ok(await login(store, 'emp1', 'employee-pass-123', 'test', nextCode));
  store.close();
});

test('attendance import is marked Feishu, is not duplicated, and does not overwrite approved or corrected days', async () => {
  const store = setup();
  saveFeishuLogin(store, admin, { ...APP, enabled: false });
  saveFeishuHub(store, admin, { attendance: true, lookbackDays: 3 }, { env: {} });
  saveFeishuEmployee(store, admin, { employeeId: 'EMP-001', openId: 'ou_employee1', userId: 'fsuser1', email: '' });
  const day = manilaStamp(Date.now() / 1000).date;
  const at = hhmm => Math.floor(Date.parse(`${day}T${hhmm}:00+08:00`) / 1000);
  const clock = { inn: at('09:05'), out: at('18:02') };
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('tenant_access_token')) return { ok: true, json: async () => ({ code: 0, tenant_access_token: 't', expire: 7200 }) };
    if (String(url).includes('user_tasks/query')) {
      return { ok: true, json: async () => ({ code: 0, data: { user_task_results: [{ user_id: 'fsuser1', day: Number(day.replaceAll('-', '')), records: [{ check_in_record_id: 'in1', check_out_record_id: 'out1', check_in_record: { check_time: String(clock.inn), location_name: 'GDS Office' }, check_out_record: { check_time: String(clock.out), location_name: 'GDS Office' } }] }] } }) };
    }
    throw new Error(`unexpected ${url} ${init.method || ''}`);
  };
  const quiet = setup();
  assert.equal((await syncFeishuAttendance(quiet, { fetchImpl })).skipped, true);
  quiet.close();

  const first = await syncFeishuAttendance(store, { fetchImpl, manual: true });
  assert.equal(first.imported, 1);
  const record = store.read().attendance.find(a => a.employeeId === 'EMP-001' && a.date === day);
  assert.equal(record.timeIn, '09:05');
  assert.equal(record.timeOut, '18:02');
  assert.equal(record.approved, false);
  assert.match(record.explanation, /Imported from Feishu/);
  assert.match(record.location, /^Feishu:/);
  assert.equal(record.id.startsWith('feishu-'), true);
  const again = await syncFeishuAttendance(store, { fetchImpl, manual: true });
  assert.equal(again.unchanged, 1);
  assert.equal(store.read().attendance.filter(a => a.employeeId === 'EMP-001' && a.date === day).length, 1);

  clock.out = at('18:30');
  const updated = await syncFeishuAttendance(store, { fetchImpl, manual: true });
  assert.equal(updated.updated, 1);
  assert.equal(store.read().attendance.find(a => a.id === record.id).timeOut, '18:30');

  store.db.prepare('INSERT INTO attendance_corrections VALUES(?,?,?,?)').run('corr-1', 'EMP-001', record.id, JSON.stringify({ correctedBy: 'admin', reason: 'HR fixed the time out' }));
  clock.out = at('19:00');
  const held = await syncFeishuAttendance(store, { fetchImpl, manual: true });
  assert.equal(held.conflicts, 1);
  assert.equal(store.read().attendance.find(a => a.id === record.id).timeOut, '18:30', 'a person\'s correction is not overwritten');
  const review = feishuConflictList(store, admin);
  assert.equal(review.length, 1);
  assert.match(review[0].reason, /corrected/);
  resolveFeishuConflict(store, admin, review[0].id, { action: 'keep' });
  assert.equal(feishuConflictList(store, admin).length, 0);
  assert.ok(store.db.prepare("SELECT 1 FROM audit WHERE action='feishu-attendance-import'").get());
  assert.ok(store.db.prepare("SELECT 1 FROM audit WHERE action='feishu-attendance-sync'").get());
  assert.equal(JSON.stringify(store.db.prepare("SELECT after_json FROM audit WHERE action LIKE 'feishu-attendance%'").all()).includes(APP.appSecret), false);
  store.close();
});

test('Feishu mail is used when it is on, and the current mailer is the fallback', async () => {
  const store = setup();
  const fallback = { sent: [], async send(message) { this.sent.push(message); } };
  assert.equal(activeMailer(store, fallback, {}), fallback, 'off: the current mailer is used as it is');
  saveFeishuHub(store, admin, { mail: true, secrets: { smtpUser: 'hr@gds.example', smtpPass: 'app-password', mailFrom: 'hr@gds.example' } }, { env: KEY });
  const failed = { async send() { throw new Error('Feishu refused the message'); } };
  const routed = activeMailer(store, fallback, KEY, failed);
  const result = await routed.send({ to: 'alex@gds.example', subject: 'TimeHub mail test', text: 'hello' });
  assert.equal(result.via, 'fallback');
  assert.equal(fallback.sent.length, 1);
  assert.equal(fallback.sent[0].to, 'alex@gds.example');
  const ok = { sent: [], async send(message) { this.sent.push(message); } };
  const direct = await activeMailer(store, fallback, KEY, ok).send({ to: 'alex@gds.example', subject: 'TimeHub mail test', text: 'hello' });
  assert.equal(direct.via, 'feishu');
  assert.equal(ok.sent.length, 1);
  assert.equal(fallback.sent.length, 1, 'the fallback is not used when Feishu accepts the message');
  assert.equal(JSON.stringify(store.db.prepare("SELECT after_json FROM audit WHERE action='feishu-mail-fallback'").all()).includes('app-password'), false);
  store.close();
});
