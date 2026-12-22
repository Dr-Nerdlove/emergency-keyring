import { describe, expect, it } from 'vitest';
import { CODE_ALPHABET, CodeFormatError, formatCode, generateCode, normalizeCode, parseCode } from '../../src/core/crypto';

describe('code', () => {
  it('normalises case, spaces, hyphens, O, I and L', () => {
    expect(normalizeCode('abcd-efgh-jkmn')).toBe('ABCDEFGHJKMN');
    expect(normalizeCode(' o0Oo il1L ')).toBe('00001111');
    expect(normalizeCode('k7q2 – m9xv\u00a04hrt')).toBe('K7Q2M9XV4HRT');
    expect(parseCode('k7q2-m9xv-4hrt')).toBe('K7Q2M9XV4HRT');
    expect(parseCode('abcd efgh jkmO')).toBe('ABCDEFGHJKM0');
    expect(parseCode('ABCD-EFGH-JKML')).toBe('ABCDEFGHJKM1');
  });
  it('rejects wrong length and characters that never appear', () => {
    expect(() => parseCode('ABC')).toThrow(CodeFormatError);
    expect(() => parseCode('ABCDEFGHJKMU')).toThrow(CodeFormatError);
  });
  it('generates 12 characters from the alphabet, formatted as XXXX-XXXX-XXXX', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      const c = generateCode();
      expect(c).toHaveLength(12);
      for (const ch of c) expect(CODE_ALPHABET).toContain(ch);
      expect(formatCode(c)).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
      expect(parseCode(formatCode(c))).toBe(c);
      seen.add(c);
    }
    expect(seen.size).toBe(200);
    // Every character of the alphabet is used (2400 random characters), so no strength is lost.
    expect(new Set([...seen].join('')).size).toBe(32);
    expect(CODE_ALPHABET).toHaveLength(32);
  });
});
