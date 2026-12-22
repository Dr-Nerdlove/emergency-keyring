import { describe, expect, it } from 'vitest';
import { isOlderThan12Months, telHref } from '../../src/ui/render';

describe('phone links', () => {
  it('keeps only digits and a leading plus', () => {
    expect(telHref('030 23125-101')).toBe('tel:03023125101');
    expect(telHref('+49 (0)30 / 23125 101')).toBe('tel:+4903023125101');
    expect(telHref('030+23125 101')).toBe('tel:03023125101');
    expect(telHref('030 23125;ext=1?x=<b>')).toBe('tel:030231251');
  });
  it('makes no link from something that is not a phone number', () => {
    for (const s of ['', 'keine', '12', 'javascript:alert(1)', '1'.repeat(21)]) expect(telHref(s), s).toBeNull();
  });
});

describe('warning for old data', () => {
  it('starts after 12 months, not before', () => {
    expect(isOlderThan12Months('2025-12-22', new Date(2026, 11, 22))).toBe(false);
    expect(isOlderThan12Months('2025-12-22', new Date(2026, 11, 23))).toBe(true);
    expect(isOlderThan12Months('2026-06-01', new Date(2026, 11, 22))).toBe(false);
  });
});
