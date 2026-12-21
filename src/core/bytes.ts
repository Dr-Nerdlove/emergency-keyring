// Low-level byte helpers: a writer/reader for the compact binary format, base64url and base36.

export class FormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FormatError';
  }
}

const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export function utf8(s: string): Uint8Array {
  return enc.encode(s);
}

export function fromUtf8(b: Uint8Array): string {
  try {
    return dec.decode(b);
  } catch {
    throw new FormatError('invalid utf-8');
  }
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

export class Writer {
  private buf: number[] = [];

  byte(v: number): this {
    if (!Number.isInteger(v) || v < 0 || v > 255) throw new RangeError('byte out of range');
    this.buf.push(v);
    return this;
  }

  /** Unsigned LEB128 variable-length integer. */
  varuint(v: number): this {
    if (!Number.isSafeInteger(v) || v < 0) throw new RangeError('varuint out of range');
    do {
      let b = v % 128;
      v = Math.floor(v / 128);
      if (v > 0) b |= 0x80;
      this.buf.push(b);
    } while (v > 0);
    return this;
  }

  bytes(b: Uint8Array): this {
    for (const x of b) this.buf.push(x);
    return this;
  }

  /** Length-prefixed UTF-8 string. */
  str(s: string): this {
    const b = utf8(s);
    this.varuint(b.length);
    return this.bytes(b);
  }

  get length(): number {
    return this.buf.length;
  }

  finish(): Uint8Array {
    return Uint8Array.from(this.buf);
  }
}

export class Reader {
  private pos = 0;
  constructor(private readonly b: Uint8Array) {}

  byte(): number {
    if (this.pos >= this.b.length) throw new FormatError('unexpected end');
    return this.b[this.pos++];
  }

  varuint(): number {
    let result = 0;
    let mul = 1;
    for (let i = 0; i < 5; i++) {
      const b = this.byte();
      result += (b & 0x7f) * mul;
      if ((b & 0x80) === 0) {
        // Reject non-minimal encodings so every value has exactly one byte form.
        if (i > 0 && b === 0) throw new FormatError('non-minimal varuint');
        return result;
      }
      mul *= 128;
    }
    throw new FormatError('varuint too long');
  }

  bytes(n: number): Uint8Array {
    if (n < 0 || this.pos + n > this.b.length) throw new FormatError('unexpected end');
    const out = this.b.subarray(this.pos, this.pos + n);
    this.pos += n;
    return out;
  }

  str(maxBytes: number): string {
    const n = this.varuint();
    if (n > maxBytes) throw new FormatError('string too long');
    return fromUtf8(this.bytes(n));
  }

  get done(): boolean {
    return this.pos === this.b.length;
  }

  expectEnd(): void {
    if (!this.done) throw new FormatError('trailing bytes');
  }
}

// ---- base64url (RFC 4648 §5, without padding) ----

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const B64_INDEX = new Map([...B64].map((c, i) => [c, i]));

export function toBase64url(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    const chars = i + 2 < b.length ? 4 : i + 1 < b.length ? 3 : 2;
    for (let j = 0; j < chars; j++) out += B64[(n >> (18 - 6 * j)) & 63];
  }
  return out;
}

export function fromBase64url(s: string): Uint8Array {
  if (s.length % 4 === 1) throw new FormatError('bad base64url length');
  const out: number[] = [];
  let acc = 0;
  let bits = 0;
  for (const c of s) {
    const v = B64_INDEX.get(c);
    if (v === undefined) throw new FormatError('bad base64url character');
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  // Leftover bits must be zero (canonical encoding).
  if (bits > 0 && (acc & ((1 << bits) - 1)) !== 0) throw new FormatError('non-canonical base64url');
  return Uint8Array.from(out);
}

// ---- base36 (digits 0-9 and upper-case A-Z) ----
// A leading 0x01 byte is added before conversion so that leading zero bytes survive.

const B36 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function toBase36(b: Uint8Array): string {
  let hex = '01';
  for (const x of b) hex += x.toString(16).padStart(2, '0');
  return BigInt('0x' + hex).toString(36).toUpperCase();
}

export function fromBase36(s: string): Uint8Array {
  if (s.length === 0) throw new FormatError('empty base36');
  let n = 0n;
  for (const c of s.toUpperCase()) {
    const v = B36.indexOf(c);
    if (v < 0) throw new FormatError('bad base36 character');
    n = n * 36n + BigInt(v);
  }
  let hex = n.toString(16);
  if (hex.length % 2) hex = '0' + hex;
  if (!hex.startsWith('01')) throw new FormatError('missing base36 marker');
  const out = new Uint8Array(hex.length / 2 - 1);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 + 2 * i, 4 + 2 * i), 16);
  // The encoding must be canonical: re-encoding gives the same text (no leading zeros etc.).
  if (toBase36(out) !== s.toUpperCase()) throw new FormatError('non-canonical base36');
  return out;
}

// ---- dates ----
// Dates are stored as days since 1900-01-01 (UTC calendar days).

const EPOCH_1900 = Date.UTC(1900, 0, 1);
const DAY = 86400000;

/** Parses "YYYY-MM-DD"; returns null if it is not a real calendar date between 1900 and 2399. */
export function parseIsoDate(s: string): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = +m[1];
  const mo = +m[2];
  const d = +m[3];
  if (y < 1900 || y > 2399) return null;
  const t = new Date(Date.UTC(y, mo - 1, d));
  if (t.getUTCFullYear() !== y || t.getUTCMonth() !== mo - 1 || t.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

export function dateToDays(iso: string): number {
  const p = parseIsoDate(iso);
  if (!p) throw new RangeError('invalid date');
  return Math.round((Date.UTC(p.y, p.m - 1, p.d) - EPOCH_1900) / DAY);
}

export function daysToDate(days: number): string {
  const t = new Date(EPOCH_1900 + days * DAY);
  const iso = t.toISOString().slice(0, 10);
  if (!parseIsoDate(iso)) throw new FormatError('date out of range');
  return iso;
}

/** "YYYY-MM-DD" → "TT.MM.JJJJ". */
export function formatDateDe(iso: string): string {
  const p = parseIsoDate(iso);
  if (!p) return iso;
  return `${String(p.d).padStart(2, '0')}.${String(p.m).padStart(2, '0')}.${p.y}`;
}

/** Today's local date as "YYYY-MM-DD". */
export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
