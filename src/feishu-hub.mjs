// Feishu integration switches. Each part is off until an administrator turns it on.
// Secrets are read from environment variables first, then from encrypted app_secrets
// (HR_SETTINGS_KEY). The older Feishu alerts / sign-in rows are a last resort so a
// connection that was already saved keeps working. Secret values are never returned.
import { z } from 'zod';
import { AppError, permit } from './service.mjs';
import { sealSecret, revealSecret, settingsKey } from './secret-box.mjs';
import { isEmailAddress } from './mailer.mjs';
import { officeNetworks } from './office-network.mjs';

export const SECRET_FIELDS = ['webhookUrl', 'webhookSecret', 'appId', 'appSecret', 'encryptKey', 'verificationToken', 'smtpUser', 'smtpPass', 'mailFrom'];
const ENV_NAME = {
  webhookUrl: 'FEISHU_WEBHOOK_URL', webhookSecret: 'FEISHU_WEBHOOK_SECRET', appId: 'FEISHU_APP_ID', appSecret: 'FEISHU_APP_SECRET',
  encryptKey: 'FEISHU_ENCRYPT_KEY', verificationToken: 'FEISHU_VERIFICATION_TOKEN', smtpUser: 'FEISHU_SMTP_USER', smtpPass: 'FEISHU_SMTP_PASS', mailFrom: 'FEISHU_MAIL_FROM',
};
const DEFAULTS = { notifications: false, direct: false, login: false, attendance: false, leave: false, mail: false, lookbackDays: 7 };
const ready = new WeakSet();

export function ensureFeishuTables(store) {
  if (ready.has(store)) return;
  store.db.exec(`
    CREATE TABLE IF NOT EXISTS integrations (name TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS app_secrets (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS feishu_links (user_id TEXT PRIMARY KEY, open_id TEXT NOT NULL UNIQUE, union_id TEXT, tenant_key TEXT, name TEXT, linked_at TEXT NOT NULL, last_used TEXT);
    CREATE TABLE IF NOT EXISTS feishu_employees (
      employee_id TEXT PRIMARY KEY, open_id TEXT, user_id TEXT, email TEXT, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS feishu_attendance_conflicts (
      id TEXT PRIMARY KEY, employee_id TEXT NOT NULL, date TEXT NOT NULL, attendance_id TEXT, feishu_in TEXT, feishu_out TEXT,
      existing_in TEXT, existing_out TEXT, reason TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, detail TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS feishu_conflict_open ON feishu_attendance_conflicts(employee_id, date) WHERE status = 'pending';`);
  ready.add(store);
}

function readJson(store, name) {
  ensureFeishuTables(store);
  return JSON.parse(store.db.prepare('SELECT data FROM integrations WHERE name=?').get(name)?.data || '{}');
}
export function feishuFlags(store) {
  return { ...DEFAULTS, ...readJson(store, 'feishu-hub') };
}
function writeFlags(store, value) {
  ensureFeishuTables(store);
  store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data").run(JSON.stringify(value));
}

function sealed(store, name) {
  return store.db.prepare('SELECT value FROM app_secrets WHERE key=?').get(`feishu:${name}`)?.value || '';
}
// One place every Feishu feature reads credentials from. `env` is injectable for tests.
export function feishuCredentials(store, env = process.env) {
  const login = readJson(store, 'feishu-login');
  const hook = readJson(store, 'feishu');
  const pick = name => {
    const fromEnv = env[ENV_NAME[name]];
    if (typeof fromEnv === 'string' && fromEnv.trim()) return { value: fromEnv.trim(), source: 'environment' };
    const stored = sealed(store, name);
    if (stored) return { value: revealSecret(stored, env), source: 'encrypted' };
    if (name === 'appId' && login.appId) return { value: String(login.appId), source: 'sign-in settings' };
    if (name === 'appSecret' && login.appSecret) return { value: revealSecret(login.appSecret, env), source: 'sign-in settings' };
    if (name === 'webhookUrl' && hook.webhook) return { value: revealSecret(hook.webhook, env), source: 'Feishu alerts' };
    if (name === 'webhookSecret' && hook.secret) return { value: revealSecret(hook.secret, env), source: 'Feishu alerts' };
    return { value: '', source: '' };
  };
  const got = Object.fromEntries(SECRET_FIELDS.map(name => [name, pick(name)]));
  const domain = env.FEISHU_DOMAIN === 'lark' || login.domain === 'lark' ? 'lark' : 'feishu';
  const smtpHost = (env.FEISHU_SMTP_HOST || '').trim() || (domain === 'lark' ? 'smtp.larksuite.com' : 'smtp.feishu.cn');
  const smtpPort = Number(env.FEISHU_SMTP_PORT || 465);
  return {
    domain, smtpHost, smtpPort: Number.isInteger(smtpPort) ? smtpPort : 465,
    ...Object.fromEntries(SECRET_FIELDS.map(name => [name, got[name].value])),
    sources: Object.fromEntries(SECRET_FIELDS.map(name => [name, got[name].source])),
  };
}

function secretStatus(store, env) {
  const creds = feishuCredentials(store, env);
  return Object.fromEntries(SECRET_FIELDS.map(name => [name, { configured: !!creds[name], source: creds.sources[name] || '' }]));
}

export function feishuHubStatus(store, actor, { origin = '', env = process.env } = {}) {
  permit(actor, ['admin']);
  const flags = feishuFlags(store);
  const creds = feishuCredentials(store, env);
  const { lastAttendanceAt, lastAttendanceError, lastAttendanceSummary, lastLeaveAt, lastLeaveError, lastLeaveSummary, lastMailError, ...switches } = flags;
  let pendingLeaveReviews = 0;
  try { pendingLeaveReviews = store.db.prepare("SELECT COUNT(*) AS n FROM feishu_leave_conflicts WHERE status='pending'").get().n; } catch { /* table not created until the first leave sync */ }
  return {
    ...switches,
    appId: creds.appId || '',
    domain: creds.domain,
    encryption: !!settingsKey(env),
    callbackUrl: `${origin}/api/login/feishu/callback`,
    secrets: secretStatus(store, env),
    lastAttendanceAt: lastAttendanceAt || '',
    lastAttendanceError: lastAttendanceError || '',
    lastAttendanceSummary: lastAttendanceSummary || null,
    lastLeaveAt: lastLeaveAt || '',
    lastLeaveError: lastLeaveError || '',
    lastLeaveSummary: lastLeaveSummary || null,
    lastMailError: lastMailError || '',
    pendingConflicts: store.db.prepare("SELECT COUNT(*) AS n FROM feishu_attendance_conflicts WHERE status='pending'").get().n,
    pendingLeaveReviews,
  };
}

const saveSchema = z.object({
  notifications: z.boolean().optional(), direct: z.boolean().optional(), login: z.boolean().optional(),
  attendance: z.boolean().optional(), leave: z.boolean().optional(), mail: z.boolean().optional(),
  lookbackDays: z.number().int().min(1).max(31).optional(),
  secrets: z.object(Object.fromEntries(SECRET_FIELDS.map(name => [name, z.string().max(300).optional()]))).strict().optional(),
  clearSecret: z.enum(SECRET_FIELDS).optional(),
}).strict();

export function saveFeishuHub(store, actor, input, { env = process.env, origin = '' } = {}) {
  permit(actor, ['admin']);
  const v = saveSchema.parse(input);
  const before = feishuFlags(store);
  const next = { ...before };
  for (const key of ['notifications', 'direct', 'login', 'attendance', 'leave', 'mail', 'lookbackDays']) if (v[key] !== undefined) next[key] = v[key];
  if (v.clearSecret) {
    store.db.prepare('DELETE FROM app_secrets WHERE key=?').run(`feishu:${v.clearSecret}`);
  }
  if (v.secrets) {
    for (const [name, raw] of Object.entries(v.secrets)) {
      const value = (raw || '').trim();
      if (!value) continue;
      if (name === 'webhookUrl' && !/^https:\/\/open\.(feishu\.cn|larksuite\.com)\/open-apis\/bot\/v2\/hook\/[A-Za-z0-9-]{8,80}$/.test(value)) throw new AppError('Paste the Feishu custom bot webhook address (https://open.feishu.cn/open-apis/bot/v2/hook/…).', 400);
      if (name === 'appId' && !/^cli_[A-Za-z0-9]{8,40}$/.test(value)) throw new AppError('Enter the App ID from the Feishu app (it starts with cli_).', 400);
      if ((name === 'mailFrom' || name === 'smtpUser') && !isEmailAddress(value)) throw new AppError('Enter the full Feishu mailbox address.', 400);
      let sealed;
      try { sealed = sealSecret(value, env); } catch (error) { throw new AppError(error.message, 400); }
      store.db.prepare('INSERT INTO app_secrets(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(`feishu:${name}`, sealed);
    }
  }
  const creds = feishuCredentials(store, env);
  if (next.notifications && !creds.webhookUrl && !next.direct) throw new AppError('Add the Feishu group webhook, or also turn on direct messages, before turning notifications on.', 400);
  if (next.direct && !(creds.appId && creds.appSecret)) throw new AppError('Direct messages need the Feishu app App ID and App Secret.', 400);
  if (next.login && !(creds.appId && creds.appSecret)) throw new AppError('Feishu sign-in needs the Feishu app App ID and App Secret.', 400);
  if (next.attendance && !(creds.appId && creds.appSecret)) throw new AppError('Attendance sync needs the Feishu app App ID and App Secret.', 400);
  if (next.leave && !(creds.appId && creds.appSecret)) throw new AppError('Leave sync needs the Feishu app App ID and App Secret.', 400);
  if (next.mail && !(creds.smtpUser && creds.smtpPass && creds.mailFrom)) throw new AppError('Feishu mail needs the mailbox address, app password and From address (FEISHU_SMTP_USER, FEISHU_SMTP_PASS, FEISHU_MAIL_FROM).', 400);
  writeFlags(store, next);
  store.log(actor, 'save', 'integrations', 'feishu-hub', {
    notifications: !!before.notifications, direct: !!before.direct, login: !!before.login, attendance: !!before.attendance, leave: !!before.leave, mail: !!before.mail,
  }, {
    notifications: !!next.notifications, direct: !!next.direct, login: !!next.login, attendance: !!next.attendance, leave: !!next.leave, mail: !!next.mail,
    secretsChanged: Object.keys(v.secrets || {}).filter(name => (v.secrets[name] || '').trim()),
    cleared: v.clearSecret || '',
  });
  return feishuHubStatus(store, actor, { origin, env });
}

export function emailMatchEnabled(store) { return !!feishuFlags(store).login; }

const mapSchema = z.object({
  employeeId: z.string().trim().regex(/^[A-Za-z0-9_-]{1,80}$/),
  openId: z.string().trim().max(80).default(''),
  userId: z.string().trim().max(80).default(''),
  email: z.string().trim().max(254).default(''),
}).strict();

export function feishuEmployeeMap(store, actor) {
  permit(actor, ['admin']);
  ensureFeishuTables(store);
  const state = store.read();
  const rows = store.db.prepare('SELECT * FROM feishu_employees').all();
  const byId = Object.fromEntries(rows.map(r => [r.employee_id, r]));
  return state.employees.filter(e => !e.archived).map(e => {
    const row = byId[e.id] || {};
    const job = state.employeeProfiles?.find(p => p.employeeId === e.id && p.section === 'employment') || {};
    return {
      employeeId: e.id, name: e.name, employeeNumber: e.employeeNumber || e.id, workEmail: job.businessEmail || '',
      openId: row.open_id || '', userId: row.user_id || '', email: row.email || '', updatedAt: row.updated_at || '',
    };
  });
}

export function saveFeishuEmployee(store, actor, input) {
  permit(actor, ['admin']);
  const v = mapSchema.parse(input);
  ensureFeishuTables(store);
  if (!store.read().employees.some(e => e.id === v.employeeId)) throw new AppError('Employee ID does not exist.', 404);
  if (v.openId && !/^ou_[A-Za-z0-9_-]{4,64}$/.test(v.openId)) throw new AppError('A Feishu open_id starts with ou_.', 400);
  if (v.userId && !/^[A-Za-z0-9_-]{1,64}$/.test(v.userId)) throw new AppError('Enter the Feishu user ID (the employee ID shown in Feishu Admin).', 400);
  if (v.email && !isEmailAddress(v.email)) throw new AppError('Enter a valid Feishu email address.', 400);
  if (v.openId) {
    const taken = store.db.prepare('SELECT employee_id FROM feishu_employees WHERE open_id=? AND employee_id<>?').get(v.openId, v.employeeId);
    if (taken) throw new AppError('That Feishu account is already mapped to another employee.', 409);
  }
  const before = store.db.prepare('SELECT open_id, user_id, email FROM feishu_employees WHERE employee_id=?').get(v.employeeId) || null;
  if (!v.openId && !v.userId && !v.email) store.db.prepare('DELETE FROM feishu_employees WHERE employee_id=?').run(v.employeeId);
  else store.db.prepare(`INSERT INTO feishu_employees(employee_id, open_id, user_id, email, updated_at, updated_by) VALUES(?,?,?,?,?,?)
    ON CONFLICT(employee_id) DO UPDATE SET open_id=excluded.open_id, user_id=excluded.user_id, email=excluded.email, updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
    .run(v.employeeId, v.openId || null, v.userId || null, v.email || null, new Date().toISOString(), actor.username);
  store.log(actor, 'feishu-map', 'employees', v.employeeId, before, { openId: v.openId, userId: v.userId, email: v.email });
  return feishuEmployeeMap(store, actor).find(e => e.employeeId === v.employeeId);
}

const IP4 = /^(?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const parseIps = value => [...new Set(String(value || '').split(/[\s,;]+/).map(s => s.trim()).filter(s => IP4.test(s)))];

// Addresses Feishu must allow before the app can call the attendance, message, or sign-in APIs.
// Feishu's own IP allowlist is set in the developer console; TimeHub only lists the addresses to add.
export function feishuAllowlist(store, actor, { env = process.env } = {}) {
  permit(actor, ['admin']);
  const flags = feishuFlags(store);
  let office;
  try { office = officeNetworks(store).map(n => n.ip).filter(ip => IP4.test(ip)); } catch { office = []; }
  const pinned = parseIps(env.FEISHU_SERVER_IP);
  const serverIp = IP4.test(flags.egressIp || '') ? flags.egressIp : '';
  const ips = [...new Set([...pinned, ...(serverIp ? [serverIp] : []), ...office])];
  return {
    ips, pinned, office, serverIp, serverIpAt: flags.egressIpAt || '',
    steps: ['Open Feishu Open Platform and the GDS TimeHub app.', 'Security Settings → IP allowlist.', 'Turn the allowlist on.', 'Add every address listed here, then save.'],
  };
}

export async function lookupFeishuEgressIp(store, actor, { fetchImpl = globalThis.fetch, env = process.env } = {}) {
  permit(actor, ['admin']);
  const pinned = parseIps(env.FEISHU_SERVER_IP);
  let ip = pinned[0] || '', source = pinned.length ? 'environment' : '';
  if (!ip) {
    let text;
    try {
      const response = await fetchImpl('https://cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`lookup failed (${response.status})`);
      text = await response.text();
    } catch (error) { throw new AppError(`The public address of this server could not be read. ${error.message}`, 502); }
    ip = (/^ip=(\d{1,3}(?:\.\d{1,3}){3})$/m.exec(text) || [])[1] || '';
    if (!IP4.test(ip)) throw new AppError('The public address of this server could not be read.', 502);
    source = 'this server';
  }
  const flags = feishuFlags(store);
  writeFlags(store, { ...flags, egressIp: ip, egressIpAt: new Date().toISOString() });
  store.log(actor, 'feishu-allowlist', 'integrations', 'feishu-hub', null, { ip, source });
  return { ...feishuAllowlist(store, actor, { env }), source };
}

// Feishu error 99991672 (and the same wording) means this server's IP is not on the app allowlist.
export function explainFeishuFailure(body, status = 0) {
  const msg = String(body?.msg || body?.message || body?.StatusMessage || '');
  if (body?.code === 99991672 || /white\s*list|whitelist|allow\s*list|allowlist|ip .*not (?:in|allowed)/i.test(msg)) {
    return `Feishu rejected this server's address (${msg || 'IP not on the allowlist'}). Settings → Feishu lists the addresses to add under Security Settings → IP allowlist.`;
  }
  return msg || (status ? `Feishu replied ${status}` : 'Feishu did not accept the request.');
}

export function rememberFeishuEmployee(store, employeeId, { openId = '', userId = '', email = '', by = 'feishu-sync' } = {}) {
  if (!employeeId) return;
  ensureFeishuTables(store);
  const current = store.db.prepare('SELECT * FROM feishu_employees WHERE employee_id=?').get(employeeId);
  store.db.prepare(`INSERT INTO feishu_employees(employee_id, open_id, user_id, email, updated_at, updated_by) VALUES(?,?,?,?,?,?)
    ON CONFLICT(employee_id) DO UPDATE SET open_id=COALESCE(excluded.open_id, feishu_employees.open_id), user_id=COALESCE(excluded.user_id, feishu_employees.user_id), email=COALESCE(excluded.email, feishu_employees.email), updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
    .run(employeeId, openId || current?.open_id || null, userId || current?.user_id || null, email || current?.email || null, new Date().toISOString(), by);
}
