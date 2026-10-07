import { randomBytes } from 'node:crypto';
import { decrypt, encrypt, hashToken, newToken } from './crypto.js';

describe('tokens', () => {
  it('makes long, URL-safe, different tokens', () => {
    const a = newToken();
    const b = newToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('hashes a token the same way every time, and never to the token itself', () => {
    const token = newToken();
    expect(hashToken(token)).toBe(hashToken(token));
    expect(hashToken(token)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(token)).not.toContain(token);
  });
});

describe('encryption', () => {
  const key = randomBytes(32);

  it('round-trips a value', () => {
    const secret = '1//refresh-token-with-ünicode';
    const stored = encrypt(secret, key, 'google-refresh-token');
    expect(stored).not.toContain(secret);
    expect(decrypt(stored, key, 'google-refresh-token')).toBe(secret);
  });

  it('gives a different result each time, so equal values cannot be spotted', () => {
    expect(encrypt('same', key, 'household-invite')).not.toBe(
      encrypt('same', key, 'household-invite'),
    );
  });

  it('will not decrypt with another key', () => {
    const stored = encrypt('secret', key, 'household-invite');
    expect(() => decrypt(stored, randomBytes(32), 'household-invite')).toThrow();
  });

  it('will not decrypt a value as something it was not made for', () => {
    // A refresh token copied into the invite column must not come back out of it.
    const stored = encrypt('refresh-token', key, 'google-refresh-token');
    expect(() => decrypt(stored, key, 'household-invite')).toThrow();
  });

  it('notices a value that was changed', () => {
    const [iv, tag, data] = encrypt('secret', key, 'household-invite').split('.') as [
      string,
      string,
      string,
    ];
    const flipped = Buffer.from(data, 'base64url');
    flipped[0] = (flipped[0] as number) ^ 1;
    expect(() =>
      decrypt([iv, tag, flipped.toString('base64url')].join('.'), key, 'household-invite'),
    ).toThrow();
  });

  it('refuses a shortened check value, which would be easier to forge', () => {
    const [iv, tag, data] = encrypt('secret', key, 'household-invite').split('.') as [
      string,
      string,
      string,
    ];
    const shortTag = Buffer.from(tag, 'base64url').subarray(0, 4).toString('base64url');
    expect(() => decrypt([iv, shortTag, data].join('.'), key, 'household-invite')).toThrow(
      'Malformed encrypted value',
    );
  });

  it('refuses a value that is not in the expected shape', () => {
    expect(() => decrypt('nonsense', key, 'household-invite')).toThrow('Malformed encrypted value');
    expect(() => decrypt('a.b', key, 'household-invite')).toThrow('Malformed encrypted value');
  });
});
