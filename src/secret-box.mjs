// Encrypts secrets saved from Settings. The key is HR_SETTINGS_KEY (never stored).
// Ciphertext looks like enc1:<iv>:<tag>:<data>, all base64. Older plaintext values still read.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

export function settingsKey(env = process.env) {
  const raw = env.HR_SETTINGS_KEY;
  if (typeof raw !== 'string' || raw.trim().length < 16) return null;
  return createHash('sha256').update(raw.trim()).digest();
}

export function sealSecret(plain, env = process.env) {
  const key = settingsKey(env);
  if (!key) throw new Error('Set HR_SETTINGS_KEY (at least 16 characters) in the server environment before saving a secret in Settings, or set that secret as its own environment variable and leave the box blank.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  return `enc1:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${data.toString('base64')}`;
}

// Plaintext (legacy rows) is returned unchanged. Encrypted values need HR_SETTINGS_KEY.
export function revealSecret(stored, env = process.env) {
  const value = stored == null ? '' : String(stored);
  if (!value.startsWith('enc1:')) return value;
  const key = settingsKey(env);
  if (!key) throw new Error('HR_SETTINGS_KEY is not set, so an encrypted setting cannot be read.');
  const parts = value.split(':');
  if (parts.length !== 4) throw new Error('An encrypted setting is damaged.');
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(parts[1], 'base64'));
  decipher.setAuthTag(Buffer.from(parts[2], 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(parts[3], 'base64')), decipher.final()]).toString('utf8');
}
