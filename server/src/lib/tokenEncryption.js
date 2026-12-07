import crypto from 'node:crypto';
import { env } from '../config/env.js';

const PREFIX = 'enc:v1:';
const key = () => {
  if (!/^[0-9a-f]{64}$/i.test(env.TOKEN_ENCRYPTION_KEY)) throw new Error('Token encryption is not configured.');
  return Buffer.from(env.TOKEN_ENCRYPTION_KEY, 'hex');
};
export const encryptToken = (value) => {
  if (!value) return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
};
export const decryptToken = (value) => {
  if (!value) return null;
  // Legacy plaintext tokens are read temporarily for migration; never write new plaintext.
  if (!value.startsWith(PREFIX)) return value;
  try {
    const bytes = Buffer.from(value.slice(PREFIX.length), 'base64url');
    if (bytes.length < 29) throw new Error('invalid');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
  } catch { throw new Error('Could not decrypt stored OAuth token. Check the token encryption key.'); }
};
export const isEncryptedToken = (value) => Boolean(value?.startsWith(PREFIX));
