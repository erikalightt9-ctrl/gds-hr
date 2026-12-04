// System mail through Feishu Mail (SMTP, port 465). Off until an administrator turns it on.
// If Feishu refuses the message, the mail already configured with HR_SMTP_* is used instead.
import { AppError, permit } from './service.mjs';
import { createMailer, isEmailAddress } from './mailer.mjs';
import { feishuFlags, feishuCredentials } from './feishu-hub.mjs';

export function buildFeishuMailer(creds) {
  if (!(creds.smtpUser && creds.smtpPass && isEmailAddress(creds.mailFrom))) return null;
  const port = creds.smtpPort || 465;
  return createMailer({ host: creds.smtpHost, port, secure: port === 465 ? 'tls' : 'starttls', user: creds.smtpUser, pass: creds.smtpPass, from: creds.mailFrom });
}

function rememberMailError(store, message) {
  const flags = feishuFlags(store);
  store.db.prepare("INSERT INTO integrations(name, data) VALUES('feishu-hub', ?) ON CONFLICT(name) DO UPDATE SET data=excluded.data")
    .run(JSON.stringify({ ...flags, lastMailError: String(message).slice(0, 300) }));
}

// The mailer the rest of TimeHub should use for this request. Null when nothing is configured,
// and the original mailer (unchanged) when Feishu mail is off.
export function activeMailer(store, fallback = null, env = process.env, injected = undefined) {
  if (!feishuFlags(store).mail) return fallback;
  const feishu = injected !== undefined ? injected : buildFeishuMailer(feishuCredentials(store, env));
  if (!feishu) return fallback;
  return {
    from: feishu.from,
    verify: () => feishu.verify(),
    async send(message) {
      try {
        await feishu.send(message);
        return { via: 'feishu' };
      } catch (error) {
        rememberMailError(store, error.message);
        store.log({ username: 'feishu-mail', role: 'admin', id: 'feishu-mail' }, 'feishu-mail-fallback', 'integrations', 'feishu-mail', null, { error: String(error.message).slice(0, 300) });
        if (!fallback?.send) throw error;
        await fallback.send(message);
        return { via: 'fallback', feishuError: error.message };
      }
    },
  };
}

export async function sendFeishuMailTest(store, actor, { to, fallback = null, env = process.env } = {}) {
  permit(actor, ['admin']);
  if (!isEmailAddress(to)) throw new AppError('Enter the address that should receive the test.', 400);
  const creds = feishuCredentials(store, env);
  const feishu = buildFeishuMailer(creds);
  if (!feishu) throw new AppError('Add the Feishu mailbox address, app password and From address first.', 400);
  const message = { to, subject: 'TimeHub mail test', text: `This is a test from TimeHub (${actor.username}). Feishu mail is ${feishuFlags(store).mail ? 'on' : 'still off'}.` };
  try {
    await feishu.send(message);
    store.log(actor, 'feishu-mail-test', 'integrations', 'feishu-mail', null, { via: 'feishu' });
    return { ok: true, via: 'feishu', enabled: !!feishuFlags(store).mail };
  } catch (error) {
    rememberMailError(store, error.message);
    if (!fallback?.send) throw new AppError(`Feishu mail failed: ${error.message}`, 502);
    try { await fallback.send(message); } catch (fallbackError) { throw new AppError(`Feishu mail failed (${error.message}) and the fallback mail failed (${fallbackError.message}).`, 502); }
    store.log(actor, 'feishu-mail-test', 'integrations', 'feishu-mail', null, { via: 'fallback', feishuError: String(error.message).slice(0, 300) });
    return { ok: true, via: 'fallback', feishuError: error.message, enabled: !!feishuFlags(store).mail };
  }
}
