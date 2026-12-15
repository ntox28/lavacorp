import crypto from 'crypto';

const CIPHER_ALGORITHM = 'aes-256-gcm';
const CIPHER_VERSION = 'v1';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const MASTER_KEY_BYTES = 32;

export class SecretCryptoConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretCryptoConfigError';
  }
}

export class SecretCryptoDecryptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecretCryptoDecryptError';
  }
}

/**
 * Parses ADDON_CREDENTIALS_MASTER_KEY from environment (or explicit override for unit tests).
 * Accepts:
 * - 64-character hex string (32 raw bytes)
 * - Standard/URL-safe base64 string decoding to exactly 32 raw bytes
 * Never falls back to a hardcoded or derived weak key.
 */
export function resolveMasterKeyBytes(rawKeyOverride?: string): Buffer {
  const raw = (rawKeyOverride !== undefined ? rawKeyOverride : process.env.ADDON_CREDENTIALS_MASTER_KEY || '').trim();
  if (!raw) {
    throw new SecretCryptoConfigError(
      'ADDON_CREDENTIALS_MASTER_KEY belum dikonfigurasi di environment server.'
    );
  }

  // Case 1: 64-char hex (32 bytes)
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    const buf = Buffer.from(raw, 'hex');
    if (buf.length === MASTER_KEY_BYTES) return buf;
  }

  // Case 2: Base64 / Base64URL encoding 32 bytes
  try {
    const normalizedB64 = raw.replace(/-/g, '+').replace(/_/g, '/');
    const buf = Buffer.from(normalizedB64, 'base64');
    if (buf.length === MASTER_KEY_BYTES) {
      return buf;
    }
  } catch {
    // Fall through to validation error
  }

  throw new SecretCryptoConfigError(
    'Format ADDON_CREDENTIALS_MASTER_KEY tidak valid. Gunakan kunci acak tepat 32 byte (64 karakter hex atau 44 karakter base64).'
  );
}

export function isMasterKeyConfigured(rawKeyOverride?: string): boolean {
  try {
    resolveMasterKeyBytes(rawKeyOverride);
    return true;
  } catch {
    return false;
  }
}

/**
 * Encrypts a plaintext secret using AES-256-GCM with per-encryption random 96-bit IV
 * and optional AAD context binding (e.g. `tenant_id:midtrans:server_key`) to prevent
 * cross-tenant ciphertext transplant attacks.
 *
 * Output format: `v1:<iv_base64>:<authTag_base64>:<ciphertext_base64>`
 */
export function encryptAddonSecret(params: {
  plaintext: string;
  aadContext: string;
  masterKeyOverride?: string;
}): string {
  const plaintext = String(params.plaintext ?? '');
  if (!plaintext) {
    throw new Error('Secret plaintext tidak boleh kosong.');
  }
  const aadContext = String(params.aadContext || '').trim();
  if (!aadContext) {
    throw new Error('Konteks AAD enkripsi wajib diisi.');
  }

  const key = resolveMasterKeyBytes(params.masterKeyOverride);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv(CIPHER_ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  cipher.setAAD(Buffer.from(aadContext, 'utf8'));

  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return [
    CIPHER_VERSION,
    iv.toString('base64'),
    authTag.toString('base64'),
    encrypted.toString('base64'),
  ].join(':');
}

/**
 * Decrypts a ciphertext payload encrypted by `encryptAddonSecret`.
 * Strictly verifies authentication tag AND AAD context binding.
 */
export function decryptAddonSecret(params: {
  encryptedPayload: string;
  aadContext: string;
  masterKeyOverride?: string;
}): string {
  const payload = String(params.encryptedPayload || '').trim();
  const aadContext = String(params.aadContext || '').trim();
  if (!payload || !aadContext) {
    throw new SecretCryptoDecryptError('Payload enkripsi atau konteks AAD tidak valid.');
  }

  const parts = payload.split(':');
  if (parts.length !== 4 || parts[0] !== CIPHER_VERSION) {
    throw new SecretCryptoDecryptError('Format payload enkripsi tidak dikenali.');
  }

  const [, ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64');
  const authTag = Buffer.from(tagB64, 'base64');
  const ciphertext = Buffer.from(cipherB64, 'base64');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES || ciphertext.length === 0) {
    throw new SecretCryptoDecryptError('Struktur IV, auth tag, atau ciphertext rusak.');
  }

  const key = resolveMasterKeyBytes(params.masterKeyOverride);
  try {
    const decipher = crypto.createDecipheriv(CIPHER_ALGORITHM, key, iv, {
      authTagLength: AUTH_TAG_LENGTH_BYTES,
    });
    decipher.setAAD(Buffer.from(aadContext, 'utf8'));
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    throw new SecretCryptoDecryptError(
      'Gagal mendekripsi kredensial. Kunci enkripsi server mungkin berubah atau konteks tenant tidak cocok.'
    );
  }
}

/**
 * Produces a non-sensitive masked preview of a secret key for UI display & audit metadata.
 * Reveals at most the non-secret prefix (`SB-Mid-server-` / `Mid-server-`) and last 4 characters.
 */
export function maskGatewaySecretKey(rawKey: string | null | undefined): string {
  const clean = String(rawKey || '').trim();
  if (!clean) return '';
  if (clean.length <= 6) {
    return '••••••';
  }
  const suffix = clean.slice(-4);
  if (clean.startsWith('SB-Mid-server-')) {
    return `SB-Mid-server-••••${suffix}`;
  }
  if (clean.startsWith('Mid-server-')) {
    return `Mid-server-••••${suffix}`;
  }
  return `••••••••${suffix}`;
}
