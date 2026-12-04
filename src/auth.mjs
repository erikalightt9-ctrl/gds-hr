import { randomBytes, randomUUID, scrypt as scryptCallback, timingSafeEqual, createHash, createHmac } from 'node:crypto';
import { promisify } from 'node:util';
import { userSchema } from './schema.mjs';
import { AppError, permit } from './service.mjs';
import { isEmailAddress } from './mailer.mjs';
import { ensureScopeColumns, scopeOf } from './account-scope.mjs';
const scrypt = promisify(scryptCallback);
const hashToken = token => createHash('sha256').update(token).digest('hex');
export async function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
}
export async function addUser(store, input, actor = null) {
  const value = userSchema.parse(input);
  if (actor) permit(actor, ['admin']);
  const hash = await passwordHash(value.password);
  return store.transaction(() => {
    if (!actor && store.db.prepare('SELECT COUNT(*) AS n FROM users').get().n) throw new AppError('Initial setup is already complete.', 409);
    if (!actor && value.role !== 'admin') throw new AppError('The first user must be an administrator.');
    if (store.db.prepare('SELECT id FROM users WHERE username=?').get(value.username)) throw new AppError('Username already exists.');
    // Registered email for Forgot password (reset links are sent there). Optional for the first administrator.
    const email = (value.email || '').trim();
    if (email && !isEmailAddress(email)) throw new AppError('Enter a valid email address.');
    const employees = store.read().employees;
    if (employees.some(e => e.id.toLowerCase() === value.username.toLowerCase() && e.id !== value.employeeId)) throw new AppError('This username is reserved for an Employee ID.');
    if (['employee', 'dept_manager'].includes(value.role)) {
      const emp = employees.find(e => e.id === value.employeeId);
      if (!emp) throw new AppError('Choose the linked employee.');
      // One employee login per person. A staff login (admin, HR…) linked for the person's name does not count, so a staff
      // member can also have an employee login for their own records.
      const taken = store.db.prepare("SELECT username FROM users WHERE (employee_id=? AND role IN ('employee','dept_manager')) OR username=?").get(value.employeeId, value.employeeId);
      if (taken) throw new AppError(`${emp.name} already has an employee login: ${taken.username}. Each employee can have only one.`);
    }
    const user = { id: randomUUID(), username: value.username, role: value.role, employeeId: value.employeeId || null, email: email || null };
    store.db.prepare('INSERT INTO users(id,username,password_hash,role,employee_id,email) VALUES(?,?,?,?,?,?)').run(user.id, user.username, hash, user.role, user.employeeId, user.email);
    store.log(actor || user, 'create', 'users', user.id, null, user);
    return user;
  });
}
// One click: a login for every registered employee who does not have one yet (existing accounts are never
// touched). Username = Employee number; everyone starts with the default password the administrator types, and
// must choose their own at first sign-in. The password itself is never stored or logged.
export async function createEmployeeAccounts(store, actor, defaultPassword) {
  permit(actor, ['admin']);
  const password = String(defaultPassword || '');
  if (password.length < 9 || password.length > 200) throw new AppError('Use a default password of 9–200 characters.');
  const linked = new Set(store.db.prepare('SELECT employee_id FROM users WHERE employee_id IS NOT NULL').all().map(r => r.employee_id));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const all = store.read().employees.filter(e => !e.archived && !linked.has(e.id));
  // No login for someone who has already left (past their resignation / separation date) or whose record is still a draft.
  const pending = all.filter(e => !e.draft && !(e.endDate && e.endDate < today));
  const created = [], skipped = all.filter(e => !pending.includes(e)).map(e => ({ employeeId: e.id, name: e.name, reason: e.draft ? 'Record is still a draft' : `Left on ${e.endDate}` }));
  for (const e of pending) {
    const username = String(e.employeeNumber || e.id).trim();
    if (!/^[A-Za-z0-9_.@-]{3,80}$/.test(username) || store.db.prepare('SELECT id FROM users WHERE username=? COLLATE NOCASE').get(username)) { skipped.push({ employeeId: e.id, name: e.name, reason: 'Username already taken or invalid' }); continue; }
    const hash = await passwordHash(password);
    store.transaction(() => {
      if (store.db.prepare('SELECT id FROM users WHERE employee_id=? OR username=? COLLATE NOCASE').get(e.id, username)) return;
      const user = { id: randomUUID(), username, role: 'employee', employeeId: e.id };
      store.db.prepare('INSERT INTO users(id,username,password_hash,role,employee_id,must_change_password) VALUES(?,?,?,?,?,1)').run(user.id, user.username, hash, user.role, user.employeeId);
      store.log(actor, 'bulk-create-account', 'users', user.id, null, { ...user, mustChangePassword: true });
      created.push({ username, name: e.name });
    });
  }
  return { created, skipped, alreadyHadAccount: store.read().employees.filter(e => !e.archived).length - all.length };
}
export function checkLimit(store, key, maximum = 10) {
  const now = Date.now();
  store.db.prepare('DELETE FROM login_limits WHERE until_ms < ?').run(now);
  const row = store.db.prepare('SELECT * FROM login_limits WHERE key=?').get(key);
  if (row && row.attempts >= maximum) throw new AppError('Too many sign-in attempts. Try again in 15 minutes.', 429);
  store.db.prepare('INSERT INTO login_limits VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1').run(key, now + 900000);
}
// A session lasts 8 hours from sign-in (no automatic sign-out for inactivity).
const SESSION_MS = 8 * 3600000;
export async function login(store, username, password, key, otp = '', { currentTokenHash = '', gate = null } = {}) {
  checkLimit(store, key, 100);
  const accountKey = `account-login:${username.toLowerCase()}`; checkLimit(store, accountKey);
  let user = store.db.prepare('SELECT * FROM users WHERE username=? OR employee_id=? COLLATE NOCASE').get(username, username);
  const stored = user?.password_hash || `${'0'.repeat(32)}:${'0'.repeat(128)}`;
  const computed = await passwordHash(password, stored.split(':')[0]);
  user = user ? store.db.prepare('SELECT * FROM users WHERE id=?').get(user.id) : null;
  if (!timingSafeEqual(Buffer.from(stored.split(':')[1], 'hex'), Buffer.from(computed.split(':')[1], 'hex')) || !user || user.disabled || user.password_hash !== stored) throw new AppError('Incorrect username or password.', 401);
  if (user.mfa_secret) {
    const step = verifyTotp(user.mfa_secret, otp, user.mfa_last_step);
    store.db.prepare('UPDATE users SET mfa_last_step=? WHERE id=?').run(step, user.id);
  }
  store.db.prepare('DELETE FROM login_limits WHERE key=?').run(accountKey);
  // Employee phones (devices.mjs): a new phone needs fingerprint verification before a session is created.
  const gated = gate ? gate(user) : null;
  if (gated && !gated.allow) return gated;
  return issueSession(store, user, currentTokenHash);
}
export function issueSession(store, user, currentTokenHash = '') {
  store.db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  // Every account may be signed in on several devices at once (Nov 2026); HR can still sign an account out everywhere.
  if (currentTokenHash) store.db.prepare('DELETE FROM sessions WHERE token_hash=?').run(currentTokenHash);   // same device signing in again
  const token = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
  store.db.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(hashToken(token), user.id, csrf, Date.now() + SESSION_MS);
  return { token, csrf, user: { id: user.id, username: user.username, role: user.role === 'service' ? 'viewer' : user.role, ...(user.role === 'service' ? { service: true } : {}), employeeId: user.employee_id, mfaEnabled: !!user.mfa_secret, mfaRequired: process.env.HR_REQUIRE_MFA !== 'off' && ['hr', 'hr_staff', 'payroll', 'viewer'].includes(user.role) && !user.mfa_secret, mustChangePassword: !!user.must_change_password } };
}
export function session(store, cookie = '') {
  const token = cookie.split(';').map(v => v.trim()).find(v => v.startsWith('hr_session='))?.slice(11);
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  ensureScopeColumns(store.db);
  const row = store.db.prepare('SELECT s.csrf, s.expires, u.id, u.username, u.role, u.employee_id, u.disabled, u.mfa_secret, u.must_change_password, u.companies, u.permissions FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?').get(hashToken(token));
  if (!row || row.disabled || row.expires < Date.now()) return null;
  const scope = scopeOf(row);
  return { user: { id: row.id, username: row.username, role: ['service', 'finance'].includes(row.role) ? 'viewer' : row.role, ...(row.role === 'service' ? { service: true } : {}), ...(row.role === 'finance' ? { finance: true } : {}), companies: scope.companies, permissions: scope.permissions, employeeId: row.employee_id, mfaEnabled: !!row.mfa_secret, mfaRequired: process.env.HR_REQUIRE_MFA !== 'off' && ['hr', 'hr_staff', 'payroll', 'viewer'].includes(row.role) && !row.mfa_secret, mustChangePassword: !!row.must_change_password }, csrf: row.csrf, tokenHash: hashToken(token) };
}
export async function changePassword(store, user, currentPassword, newPassword) {
  const row = store.db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id);
  const computed = await passwordHash(currentPassword, row.password_hash.split(':')[0]);
  if (!timingSafeEqual(Buffer.from(row.password_hash), Buffer.from(computed))) throw new AppError('Current password is incorrect.', 401);
  if (newPassword.length < 9 || newPassword.length > 200) throw new AppError('Use a password of 9–200 characters.');
  const hash = await passwordHash(newPassword);
  store.transaction(() => {
    if (store.db.prepare('SELECT password_hash FROM users WHERE id=?').get(user.id)?.password_hash !== row.password_hash) throw new AppError('Account changed during this request. Sign in again.', 409);
    store.db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?').run(hash, user.id);
    store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
    store.db.prepare('DELETE FROM password_resets WHERE user_id=?').run(user.id);
    store.log(user, 'password-change', 'users', user.id, null, null);
  });
}

export const EMAIL_RESET_MINUTES = 30;
const EMAIL_RESEND_MINUTES = 2;
const RECOVERY_MESSAGE = `If the account exists, a password reset link has been sent to its registered email. The link expires in ${EMAIL_RESET_MINUTES} minutes. If no email arrives, contact HR to verify your identity and receive a reset code.`;
const profileEmails = (store, employeeId) => {
  if (!employeeId) return [];
  const rows = store.db.prepare("SELECT section,data FROM employee_profiles WHERE employee_id=? AND section IN ('employment','personal')").all(employeeId);
  const data = Object.fromEntries(rows.map(r => [r.section, JSON.parse(r.data)]));
  return [data.employment?.businessEmail, data.personal?.personalEmail].map(v => (v || '').trim()).filter(isEmailAddress);
};
// The registered email: set on the account by an administrator, otherwise the employee profile's business, then personal email.
export function registeredEmail(store, user) {
  return isEmailAddress(user.email) ? user.email : profileEmails(store, user.employee_id)[0] || null;
}
function findRecoveryAccounts(store, identifier) {
  // Username first, then the employee login of an Employee ID, then every login registered to that email (an email may
  // serve several logins of the same person, e.g. an employee login and a staff login), then the profile's email.
  const byUsername = store.db.prepare('SELECT * FROM users WHERE username=? COLLATE NOCASE').get(identifier);
  if (byUsername) return [byUsername];
  const byEmployee = store.db.prepare("SELECT * FROM users WHERE employee_id=? COLLATE NOCASE ORDER BY role IN ('employee','dept_manager') DESC").get(identifier);
  if (byEmployee) return [byEmployee];
  if (!isEmailAddress(identifier)) return [];
  const wanted = identifier.toLowerCase();
  return store.db.prepare('SELECT * FROM users ORDER BY username').all().filter(u => (registeredEmail(store, u) || '').toLowerCase() === wanted);
}
// Forgot password: emails a one-time reset link to the registered address, or queues an HR request when no email can be sent.
// Logins sharing one address get one message with a link for each (labelled by username). The reply is identical
// either way so it never reveals whether an account or address exists. `delivery` lets callers (tests) wait for the
// email; the HTTP route does not, so timing reveals nothing either.
export function requestRecovery(store, identifier, { mailer = null, origin = '' } = {}) {
  const groups = new Map();
  for (const user of findRecoveryAccounts(store, identifier.trim()).filter(u => !u.disabled)) {
    const email = mailer ? registeredEmail(store, user) : null;
    if (!email) { queueHrRecovery(store, user, ''); continue; }
    const recent = store.db.prepare('SELECT expires FROM password_resets WHERE user_id=?').get(user.id);
    if (recent && recent.expires >= Date.now() + (EMAIL_RESET_MINUTES - EMAIL_RESEND_MINUTES) * 60000) continue;   // just sent
    const token = randomBytes(32).toString('hex'), expires = Date.now() + EMAIL_RESET_MINUTES * 60000;
    store.transaction(() => {
      store.db.prepare('DELETE FROM password_resets WHERE user_id=?').run(user.id);
      store.db.prepare('INSERT INTO password_resets VALUES(?,?,?)').run(hashToken(token), user.id, expires);
      store.log({ username: 'recovery-request' }, 'email-reset-link', 'users', user.id, null, { sentTo: maskEmail(email), expires });
    });
    const key = email.toLowerCase();
    if (!groups.has(key)) groups.set(key, { to: email, links: [] });
    groups.get(key).links.push({ user, link: `${origin}/#reset=${token}` });
  }
  const sends = [...groups.values()].map(g => mailer.send({ to: g.to, subject: 'GDS HR password reset', text: g.links.length === 1 ? resetEmail(g.links[0].user.username, g.links[0].link) : resetEmailMany(g.links) })
    .then(() => true, error => {
      console.error('Password reset email failed:', error.message);
      for (const { user } of g.links) { try { queueHrRecovery(store, user, `the reset email could not be sent: ${error.message.replace(/\.$/, '')}`); } catch (e) { console.error('Recovery fallback failed:', e.message); } }
      return false;
    }));
  return { message: RECOVERY_MESSAGE, delivery: sends.length ? Promise.all(sends).then(r => r.every(Boolean)) : Promise.resolve(false) };
}
const resetEmailMany = links => `Hello,

We received a request to reset a password for the GDS CAPITAL INC. HR accounts registered to this email.

Open the link of the account you want to change. Each link works once and expires in ${EMAIL_RESET_MINUTES} minutes:
${links.map(l => `\n• ${l.user.username}:\n${l.link}`).join('\n')}

If you did not ask for this, ignore this email; your passwords stay the same. For help, contact HR.

GDS CAPITAL INC. Human Resources`;
// HR-assisted recovery: one open request per account; when an email failed, HR is told why and the unused link is removed.
function queueHrRecovery(store, user, reason) {
  store.transaction(() => {
    if (reason) store.db.prepare('DELETE FROM password_resets WHERE user_id=?').run(user.id);
    if (store.db.prepare('SELECT id FROM recovery_requests WHERE user_id=? AND resolved=0').get(user.id)) return;
    store.db.prepare('INSERT INTO recovery_requests(id,user_id,created_at) VALUES(?,?,?)').run(randomUUID(), user.id, new Date().toISOString());
    store.log({ username: 'recovery-request' }, 'request-recovery', 'users', user.id, null, reason ? { reason } : null);
    if (reason) store.notify(null, `Password reset for ${user.username}: ${reason}. Verify the person, then Account & access → Reset password → Copy link and send it to them.`);
  });
}
export const maskEmail = email => email.replace(/^(.)(.*)(@.*)$/, (_, first, rest, domain) => `${first}${'*'.repeat(Math.min(rest.length, 6))}${domain}`);
const resetEmail = (username, link, minutes = EMAIL_RESET_MINUTES) => `Hello,

We received a request to reset the password for your GDS CAPITAL INC. HR account (${username}).

Open this link to choose a new password. It works once and expires in ${minutes} minutes:
${link}

If you did not ask for this, ignore this email; your password stays the same. For help, contact HR.

GDS CAPITAL INC. Human Resources`;
// Administrators record the email each account's reset links go to (blank clears it and falls back to the employee profile).
export function setUserEmail(store, actor, userId, email) {
  permit(actor, ['admin']);
  const value = (email || '').trim();
  if (value && !isEmailAddress(value)) throw new AppError('Enter a valid email address.');
  const user = store.db.prepare('SELECT id,email FROM users WHERE id=?').get(userId);
  if (!user) throw new AppError('User not found.', 404);
  store.transaction(() => {
    store.db.prepare('UPDATE users SET email=? WHERE id=?').run(value || null, userId);
    store.log(actor, 'set-account-email', 'users', userId, { email: user.email || null }, { email: value || null });
  });
  return { email: value || null };
}
export function issuePasswordReset(store, actor, userId, resetMfa = false, { mailer = null, origin = '' } = {}) {
  permit(actor, ['admin']);
  const user = store.db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!user) throw new AppError('User not found.', 404);
  const token = randomBytes(32).toString('hex'), expires = Date.now() + 15 * 60000;
  store.transaction(() => {
    store.db.prepare('DELETE FROM password_resets WHERE user_id=?').run(userId);
    store.db.prepare('INSERT INTO password_resets VALUES(?,?,?)').run(hashToken(token), userId, expires);
    store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId);
    store.db.prepare('UPDATE recovery_requests SET resolved=1 WHERE user_id=?').run(userId);
    if (resetMfa) store.db.prepare('UPDATE users SET mfa_secret=NULL,mfa_pending=NULL,mfa_last_step=NULL WHERE id=?').run(userId);
    store.log(actor, 'issue-password-reset', 'users', userId, null, { expires, resetMfa });
  });
  const email = mailer && origin ? registeredEmail(store, user) : null;
  const delivery = email
    ? mailer.send({ to: email, subject: 'GDS HR password reset', text: resetEmail(user.username, `${origin}/#reset=${token}`, 15) }).then(() => {
      store.log(actor, 'email-reset-link', 'users', userId, null, { sentTo: maskEmail(email), expires, by: 'hr' }); return true;
    }, error => { console.error('HR reset email failed:', error.message); return false; })
    : Promise.resolve(false);
  return { token, expires, sentTo: email ? maskEmail(email) : null, delivery, message: 'Give this one-time code directly to the employee after verifying their identity. It expires in 15 minutes.' };
}
export async function redeemPasswordReset(store, token, password) {
  if (!/^[a-f0-9]{64}$/.test(token) || password.length < 9 || password.length > 200) throw new AppError('Invalid reset code or password.');
  const hash = await passwordHash(password);
  return store.transaction(() => {
    const reset = store.db.prepare('SELECT * FROM password_resets WHERE token_hash=?').get(hashToken(token));
    if (!reset || reset.expires < Date.now()) throw new AppError('Reset code is invalid or expired.');
    store.db.prepare('UPDATE users SET password_hash=?, must_change_password=0 WHERE id=?').run(hash, reset.user_id);
    store.db.prepare('DELETE FROM password_resets WHERE user_id=?').run(reset.user_id);
    store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(reset.user_id);
    store.log({ username: 'password-recovery' }, 'password-reset', 'users', reset.user_id, null, null);
    return { ok: true };
  });
}
export function setDisabled(store, actor, id, disabled) {
  permit(actor, ['admin']);
  if (id === actor.id) throw new AppError('You cannot disable your own account.');
  const user = store.db.prepare('SELECT id, role FROM users WHERE id=?').get(id);
  if (!user) throw new AppError('User not found.', 404);
  if (disabled && user.role === 'admin' && store.db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND (disabled IS NULL OR disabled=0) AND id<>?").get(id).n === 0) throw new AppError('This is the last active System Administrator account and cannot be disabled.');
  store.transaction(() => {
    store.db.prepare('UPDATE users SET disabled=? WHERE id=?').run(disabled ? 1 : 0, id);
    store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
    store.log(actor, disabled ? 'disable-account' : 'enable-account', 'users', id, null, { disabled });
  });
}
// Remove a login account (e.g. a demo or duplicate account). Employee records and the audit trail are untouched;
// the deletion itself is audited. Admins cannot delete themselves or the last enabled administrator.
export function deleteUser(store, actor, id, confirmUsername) {
  permit(actor, ['admin']);
  if (id === actor.id) throw new AppError('You cannot delete your own account.');
  const user = store.db.prepare('SELECT * FROM users WHERE id=?').get(id);
  if (!user) throw new AppError('User not found.', 404);
  if (String(confirmUsername || '').toLowerCase() !== user.username.toLowerCase()) throw new AppError('Type the account username to confirm the deletion.');
  if (user.role === 'admin' && !user.disabled && store.db.prepare("SELECT COUNT(*) n FROM users WHERE role='admin' AND disabled=0 AND id<>?").get(id).n === 0) throw new AppError('This is the last enabled administrator account.');
  store.transaction(() => {
    for (const table of ['sessions', 'password_resets', 'recovery_requests']) store.db.prepare(`DELETE FROM ${table} WHERE user_id=?`).run(id);
    store.db.prepare('DELETE FROM users WHERE id=?').run(id);
    store.log(actor, 'delete-account', 'users', id, { username: user.username, role: user.role, employeeId: user.employee_id || null }, null);
  });
  return { ok: true };
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(bytes) { let bits = ''; for (const byte of bytes) bits += byte.toString(2).padStart(8, '0'); return bits.match(/.{1,5}/g).map(b => alphabet[parseInt(b.padEnd(5, '0'), 2)]).join(''); }
export function totpCode(secret, now = Date.now()) {
  const bits = [...secret].map(c => alphabet.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const hash = createHmac('sha1', key).update(counter).digest(), offset = hash.at(-1) & 15;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1000000).padStart(6, '0');
}
export function confirmUserTotp(store, userId, code) {
  const user = store.db.prepare('SELECT * FROM users WHERE id=?').get(userId);
  if (!user?.mfa_secret) throw new AppError('Two-factor authentication is not enabled.', 401);
  const step = verifyTotp(user.mfa_secret, code, user.mfa_last_step);
  store.db.prepare('UPDATE users SET mfa_last_step=? WHERE id=?').run(step, user.id);
  return user;
}
function verifyTotp(secret, code, lastStep = null) {
  if (!/^\d{6}$/.test(code)) throw new AppError('Enter your six-digit authenticator code.', 401);
  const current = Math.floor(Date.now() / 30000);
  for (const step of [current, current - 1, current + 1]) if ((lastStep === null || step > lastStep) && timingSafeEqual(Buffer.from(totpCode(secret, step * 30000)), Buffer.from(code))) return step;
  throw new AppError('Authenticator code is invalid or already used. Wait for the next code.', 401);
}
export async function configureMfa(store, user, input) {
  const row = store.db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  const hash = await passwordHash(input.password || '', row.password_hash.split(':')[0]);
  if (!timingSafeEqual(Buffer.from(hash), Buffer.from(row.password_hash))) throw new AppError('Current password is incorrect.', 401);
  return store.transaction(() => {
  const current = store.db.prepare('SELECT * FROM users WHERE id=?').get(user.id);
  if (current.disabled || current.password_hash !== row.password_hash || current.mfa_secret !== row.mfa_secret || current.mfa_pending !== row.mfa_pending) throw new AppError('Account changed during this request. Sign in again.', 409);
  if (input.action === 'begin') {
    if (row.mfa_secret) throw new AppError('Two-factor authentication is already enabled.');
    const secret = base32(randomBytes(20)); store.db.prepare('UPDATE users SET mfa_pending=? WHERE id=?').run(secret, user.id);
    return { secret, issuer: 'GDS CAPITAL INC.', account: user.username };
  }
  if (input.action === 'confirm') {
    if (!row.mfa_pending) throw new AppError('Start two-factor setup first.');
    const step = verifyTotp(row.mfa_pending, input.code);
    store.db.prepare('UPDATE users SET mfa_secret=mfa_pending,mfa_pending=NULL,mfa_last_step=? WHERE id=?').run(step, user.id);
  } else if (input.action === 'disable') {
    if (!row.mfa_secret) throw new AppError('Two-factor authentication is not enabled.');
    verifyTotp(row.mfa_secret, input.code);
    store.db.prepare('UPDATE users SET mfa_secret=NULL,mfa_pending=NULL,mfa_last_step=NULL WHERE id=?').run(user.id);
  } else throw new AppError('Unknown two-factor action.');
  store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(user.id);
  store.log(user, `mfa-${input.action}`, 'users', user.id, null, null);
  return { ok: true, signInAgain: true };
  });
}
// HR / Admin: end every session of an account on all its devices (e.g. a lost phone).
export function signOutEverywhere(store, actor, userId) {
  if (!actor || !['admin', 'hr'].includes(actor.role)) throw new AppError('You do not have permission for this action.', 403);
  const user = store.db.prepare('SELECT id, username FROM users WHERE id=?').get(userId);
  if (!user) throw new AppError('Account not found.', 404);
  const n = store.db.prepare('DELETE FROM sessions WHERE user_id=?').run(userId).changes;
  store.log(actor, 'sign-out-devices', 'users', userId, null, { username: user.username, sessions: n });
  return { signedOut: n };
}
export const activeSessionUsers = store => new Set(store.db.prepare('SELECT DISTINCT user_id FROM sessions WHERE expires > ?').all(Date.now()).map(r => r.user_id));
// My account (staff): who is signed in and which employee record (201 file) the account belongs to.
export function myAccount(store, actor, employees) {
  const row = store.db.prepare('SELECT username, role, employee_id, email FROM users WHERE id=?').get(actor.id);
  if (!row) throw new AppError('Account not found.', 404);
  const e = row.employee_id ? employees.find(x => x.id === row.employee_id) : null;
  return { username: row.username, role: row.role, employeeId: row.employee_id || '', employeeName: e?.name || '', email: row.email || '' };
}
// A staff account (admin, HR, payroll…) can be linked to its own employee record so it has a profile too.
// The person's name on a staff login that is not linked to an employee record (e.g. the System Administrator login of
// someone whose Company Admin login holds the link): shown in the account list and every 'by' line. Admin only, audited.
export function setDisplayName(store, actor, userId, name) {
  permit(actor, ['admin']);
  const value = String(name || '').trim().replace(/\s+/g, ' ');
  if (value && (value.length < 3 || value.length > 120)) throw new AppError('Enter the person\'s full name (3-120 characters).');
  const user = store.db.prepare('SELECT id, role, display_name FROM users WHERE id=?').get(userId);
  if (!user) throw new AppError('User not found.', 404);
  if (user.role === 'employee') throw new AppError('Employee logins show the name from their 201 file.');
  store.transaction(() => {
    store.db.prepare('UPDATE users SET display_name=? WHERE id=?').run(value || null, userId);
    store.log(actor, 'set-display-name', 'users', userId, { displayName: user.display_name || null }, { displayName: value || null });
  });
  return { displayName: value || null };
}
export function linkMyAccount(store, actor, employeeId, employees) {
  if (!actor || actor.role === 'employee') throw new AppError('Employee accounts are already linked to their record.', 403);
  const id = String(employeeId || '').trim();
  if (id && !employees.some(e => e.id === id)) throw new AppError('Employee not found.', 404);
  if (id) { const other = store.db.prepare("SELECT username FROM users WHERE employee_id=? AND id<>? AND role NOT IN ('employee','dept_manager')").get(id, actor.id); if (other) throw new AppError(`That employee record already belongs to the account ${other.username}.`); }
  store.db.prepare('UPDATE users SET employee_id=? WHERE id=?').run(id || null, actor.id);
  store.log(actor, 'link-own-record', 'users', actor.id, null, { employeeId: id || null });
  return myAccount(store, actor, employees);
}
