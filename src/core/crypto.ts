// Code handling and encryption (Web Crypto API only).
//
// From the normalised code, PBKDF2-SHA-256 with 600,000 iterations derives 44 bytes: a 32-byte AES-256-GCM
// key and a 12-byte IV. Deriving the IV is only safe because every record gets a fresh random salt, so a
// key/IV pair is never used twice. Never reuse a salt.

import { utf8 } from './bytes';

export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 12;
export const PBKDF2_ITERATIONS = 600_000;
export const SALT_BYTES = 16;
export const TAG_BYTES = 16;

export class WrongCodeError extends Error {
  constructor() {
    super('wrong code');
    this.name = 'WrongCodeError';
  }
}

export class CodeFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CodeFormatError';
  }
}

function subtle(): SubtleCrypto {
  const s = globalThis.crypto?.subtle;
  if (!s) throw new Error('Web Crypto API not available');
  return s;
}

/** Random code of 12 characters from the alphabet (32 symbols: each random byte & 31 is unbiased). */
export function generateCode(): string {
  const b = new Uint8Array(CODE_LENGTH);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => CODE_ALPHABET[x & 31]).join('');
}

/** Case, spaces and hyphens do not matter; O becomes 0, I and L become 1. */
export function normalizeCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[\s\u00a0\u2010-\u2015\u2212-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

/** Normalises and validates; throws CodeFormatError with a German message. */
export function parseCode(input: string): string {
  const c = normalizeCode(input);
  if (c.length !== CODE_LENGTH) throw new CodeFormatError(`Der Code hat ${CODE_LENGTH} Zeichen. Eingegeben: ${c.length}.`);
  for (const ch of c) {
    if (!CODE_ALPHABET.includes(ch)) throw new CodeFormatError('Der Code enthält ein Zeichen, das auf Anhängern nicht vorkommt.');
  }
  return c;
}

/** "ABCDEFGHJKMN" → "ABCD-EFGH-JKMN" */
export function formatCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? code;
}

export function randomSalt(): Uint8Array {
  const s = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(s);
  return s;
}

async function deriveKeyIv(code: string, salt: Uint8Array): Promise<{ key: CryptoKey; iv: Uint8Array }> {
  const base = await subtle().importKey('raw', utf8(code) as BufferSource, 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await subtle().deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: PBKDF2_ITERATIONS }, base, 44 * 8),
  );
  const key = await subtle().importKey('raw', bits.slice(0, 32) as BufferSource, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']);
  return { key, iv: bits.slice(32, 44) };
}

/** Encrypts with a code that has already been normalised and validated. Returns ciphertext + 16-byte tag. */
export async function encrypt(code: string, salt: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Promise<Uint8Array> {
  const { key, iv } = await deriveKeyIv(code, salt);
  const ct = await subtle().encrypt(
    { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: TAG_BYTES * 8 },
    key,
    plaintext as BufferSource,
  );
  return new Uint8Array(ct);
}

/** Decrypts; throws WrongCodeError if the code is wrong or anything authenticated was changed. */
export async function decrypt(code: string, salt: Uint8Array, ciphertext: Uint8Array, aad: Uint8Array): Promise<Uint8Array> {
  const { key, iv } = await deriveKeyIv(code, salt);
  try {
    const pt = await subtle().decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource, additionalData: aad as BufferSource, tagLength: TAG_BYTES * 8 },
      key,
      ciphertext as BufferSource,
    );
    return new Uint8Array(pt);
  } catch {
    throw new WrongCodeError();
  }
}
