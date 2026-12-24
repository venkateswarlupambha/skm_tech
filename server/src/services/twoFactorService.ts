import crypto from 'node:crypto';

/**
 * TOTP two-factor authentication (RFC 6238, HMAC-SHA1, 30s step, 6 digits)
 * implemented with Node crypto only — no extra dependencies. Works with
 * Google Authenticator, Microsoft Authenticator, 1Password, etc. via a
 * manually entered setup key (base32 secret) or otpauth:// URI.
 *
 * Secret storage: when APP_SECRET is set in the server environment, secrets
 * are encrypted at rest with AES-256-GCM (key = SHA-256(APP_SECRET)).
 * Without APP_SECRET they are stored with a `plain:` prefix so the format is
 * explicit — set APP_SECRET in production (see README). Never log secrets,
 * codes, or backup codes.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** 160-bit secret, base32 (32 chars) — the standard authenticator size. */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function totpCode(secretBase32: string, timeMs: number = Date.now(), digits = 6): string {
  const counter = Math.floor(timeMs / 30000);
  return hotpCode(secretBase32, counter, digits);
}

export function hotpCode(secretBase32: string, counter: number, digits = 6): string {
  const key = base32Decode(secretBase32);
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(msg).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 10 ** digits).padStart(digits, '0');
}

/**
 * Verify a 6-digit code with a ±1 step window (clock drift).
 * Returns the matched time-step counter (for replay prevention) or null.
 */
export function verifyTotp(
  secretBase32: string,
  code: string,
  timeMs: number = Date.now(),
  window = 1
): number | null {
  const clean = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(clean)) return null;
  const counter = Math.floor(timeMs / 30000);
  for (let drift = -window; drift <= window; drift++) {
    const expected = hotpCode(secretBase32, counter + drift);
    if (crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(clean))) {
      return counter + drift;
    }
  }
  return null;
}

export function otpauthUri(secretBase32: string, accountLabel: string, issuer = 'Teamware'): string {
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

/** Group a setup key in 4s for easy manual typing: ABCD EFGH … */
export function formatSetupKey(secretBase32: string): string {
  return secretBase32.replace(/(.{4})/g, '$1 ').trim();
}

// --- Secret encryption at rest (AES-256-GCM keyed by APP_SECRET) ---

function encryptionKey(appSecret: string): Buffer {
  return crypto.createHash('sha256').update(appSecret).digest();
}

export function encryptSecret(secretBase32: string, appSecret?: string): string {
  if (!appSecret) return `plain:${secretBase32}`;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(appSecret), iv);
  const ciphertext = Buffer.concat([cipher.update(secretBase32, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ['enc:v1', iv.toString('base64url'), tag.toString('base64url'), ciphertext.toString('base64url')].join(':');
}

export function decryptSecret(stored: string, appSecret?: string): string | null {
  try {
    if (stored.startsWith('plain:')) return stored.slice('plain:'.length);
    const parts = stored.split(':');
    if (parts.length !== 5 || parts[0] !== 'enc' || parts[1] !== 'v1' || !appSecret) return null;
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      encryptionKey(appSecret),
      Buffer.from(parts[2], 'base64url')
    );
    decipher.setAuthTag(Buffer.from(parts[3], 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(parts[4], 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

// --- Backup / recovery codes: 8 single-use, stored hashed, shown once ---

export const BACKUP_CODE_COUNT = 8;

export function generateBackupCodes(count = BACKUP_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    // 10 chars from an unambiguous alphabet, shown as XXXXX-XXXXX.
    const raw = base32Encode(crypto.randomBytes(7)).replace(/[01]/g, '2').slice(0, 10);
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

export function normalizeBackupCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z2-7]/g, '');
}

export function hashBackupCode(code: string): string {
  return crypto.createHash('sha256').update(normalizeBackupCode(code)).digest('hex');
}

export function looksLikeBackupCode(code: string): boolean {
  return normalizeBackupCode(code).length === 10 && !/^\d{6}$/.test(code.replace(/\s/g, ''));
}
