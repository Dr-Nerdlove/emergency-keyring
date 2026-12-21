// Printed tags must stay readable forever. These links were made once with format version 1 and are never
// changed. If this test fails, version 1 is no longer readable: fix the code, never the links.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseCode } from '../../src/core/crypto';
import { ITEM_KEYS } from '../../src/core/model';
import { fragmentOf, openSecret, parseLinkFragment } from '../../src/core/record';
import { loadForEditing } from '../../src/editor/load';

const fixtures = JSON.parse(readFileSync(new URL('../fixtures/v1-links.json', import.meta.url), 'utf8'));

describe('fixed test links of format version 1', () => {
  for (const c of fixtures.cases) {
    it(`${c.name}: NFC link`, async () => {
      const rec = parseLinkFragment(fragmentOf(c.nfc))!;
      expect(rec.kind).toBe('nfc');
      expect(rec.stand).toBe(c.stand);
      expect(Object.keys(rec.open).sort()).toEqual([...c.open].sort());
      const secret = await openSecret(rec, parseCode(fixtures.code));
      expect({ ...rec.open, ...secret.items }).toEqual(c.values);
      expect(secret.settings!.print).toEqual(c.print);
      const { profile } = await loadForEditing(c.nfc, fixtures.code);
      expect(profile.values).toEqual(c.values);
    });
    it(`${c.name}: QR link`, async () => {
      expect(fragmentOf(c.qr)).toMatch(/^#Q[0-9A-Z]+$/);
      const rec = parseLinkFragment(fragmentOf(c.qr))!;
      expect(rec.kind).toBe('qr');
      const secret = await openSecret(rec, parseCode(fixtures.code));
      const all = { ...rec.open, ...secret.items };
      expect(Object.keys(all).sort()).toEqual([...c.qrKeys].sort());
      for (const k of ITEM_KEYS) if (k in all) expect(all[k]).toEqual(c.values[k]);
      expect(rec.incomplete).toBe(Object.keys(c.values).length > c.qrKeys.length);
    });
  }
});
