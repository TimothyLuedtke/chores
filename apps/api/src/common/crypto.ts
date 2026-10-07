import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/** A URL-safe random token carrying 32 bytes of entropy. */
export function newToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Tokens are stored only as this hash, never in the clear. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const IV_BYTES = 12;
const TAG_BYTES = 16;

/** What an encrypted value is for. A value made for one purpose will not decrypt as another. */
export type EncryptionPurpose = 'household-invite' | 'google-refresh-token';

/**
 * AES-256-GCM. The output is `iv.tag.ciphertext`, each part base64url, so a
 * value carries everything needed to decrypt it except the key. The purpose
 * is authenticated with the value, so a ciphertext copied from one column to
 * another fails to decrypt instead of revealing its contents there.
 */
export function encrypt(plaintext: string, key: Buffer, purpose: EncryptionPurpose): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(purpose, 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, ciphertext].map((part) => part.toString('base64url')).join('.');
}

export function decrypt(payload: string, key: Buffer, purpose: EncryptionPurpose): string {
  const [ivPart, tagPart, dataPart] = payload.split('.');
  if (!ivPart || !tagPart || dataPart === undefined) {
    throw new Error('Malformed encrypted value');
  }
  const iv = Buffer.from(ivPart, 'base64url');
  const tag = Buffer.from(tagPart, 'base64url');
  // A shortened tag would be easier to forge, so only the full length is accepted.
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) {
    throw new Error('Malformed encrypted value');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(Buffer.from(purpose, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(Buffer.from(dataPart, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
