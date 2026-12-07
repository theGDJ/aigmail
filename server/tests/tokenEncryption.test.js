import { describe, it, expect, vi } from 'vitest';
vi.mock('../src/config/env.js', () => ({ env: { TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) } }));
import { encryptToken, decryptToken, isEncryptedToken } from '../src/lib/tokenEncryption.js';
describe('OAuth token encryption', () => {
  it('uses randomized authenticated encryption and reads legacy tokens', () => {
    const a = encryptToken('secret');
    const b = encryptToken('secret');
    expect(a).not.toContain('secret');
    expect(a).not.toEqual(b);
    expect(isEncryptedToken(a)).toBe(true);
    expect(decryptToken(a)).toBe('secret');
    expect(decryptToken('legacy')).toBe('legacy');
    const bytes = Buffer.from(a.slice(7), 'base64url');
    bytes[bytes.length - 1] ^= 1;
    expect(() => decryptToken('enc:v1:' + bytes.toString('base64url'))).toThrow();
  });
});
