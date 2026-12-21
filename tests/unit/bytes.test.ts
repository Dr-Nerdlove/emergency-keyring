import { describe, expect, it } from 'vitest';
import { FormatError, Reader, Writer, dateToDays, daysToDate, formatDateDe, fromBase36, fromBase64url, toBase36, toBase64url } from '../../src/core/bytes';

function rnd(n: number): Uint8Array {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

describe('base64url', () => {
  it('round-trips all lengths without padding', () => {
    for (let n = 0; n < 40; n++) {
      const b = rnd(n);
      const s = toBase64url(b);
      expect(s).toMatch(/^[A-Za-z0-9_-]*$/);
      expect(fromBase64url(s)).toEqual(b);
    }
  });
  it('rejects bad input', () => {
    expect(() => fromBase64url('ab+c')).toThrow(FormatError);
    expect(() => fromBase64url('a')).toThrow(FormatError);
    expect(() => fromBase64url('AB')).toThrow(FormatError); // non-canonical trailing bits
  });
});

describe('base36', () => {
  it('round-trips and keeps leading zero bytes', () => {
    for (const b of [new Uint8Array([0, 0, 0, 1]), new Uint8Array([0]), new Uint8Array(0), rnd(300), Uint8Array.of(0, ...rnd(50))]) {
      const s = toBase36(b);
      expect(s).toMatch(/^[0-9A-Z]+$/);
      expect(fromBase36(s)).toEqual(b);
      expect(fromBase36(s.toLowerCase())).toEqual(b);
    }
  });
  it('rejects bad input', () => {
    expect(() => fromBase36('')).toThrow(FormatError);
    expect(() => fromBase36('AB-C')).toThrow(FormatError);
    expect(() => fromBase36('ZZZZ')).toThrow(FormatError); // no 0x01 marker
    expect(() => fromBase36('0' + toBase36(Uint8Array.of(5)))).toThrow(FormatError); // leading zero
  });
});

describe('varuint and dates', () => {
  it('round-trips varuint', () => {
    for (const v of [0, 1, 127, 128, 16383, 16384, 2 ** 31]) {
      expect(new Reader(new Writer().varuint(v).finish()).varuint()).toBe(v);
    }
  });
  it('rejects non-minimal varuint', () => {
    expect(() => new Reader(Uint8Array.of(0x80, 0x00)).varuint()).toThrow(FormatError);
  });
  it('round-trips dates', () => {
    for (const d of ['1900-01-01', '1948-02-29', '2026-12-21', '2399-12-31']) expect(daysToDate(dateToDays(d))).toBe(d);
    expect(() => dateToDays('2026-02-30')).toThrow();
    expect(formatDateDe('2026-03-04')).toBe('04.03.2026');
  });
});
