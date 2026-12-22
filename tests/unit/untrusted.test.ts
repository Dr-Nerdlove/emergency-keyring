// Links are untrusted input: anybody can build one. Every check when reading a link is tested on its own, by
// its message, so that a missing check cannot hide behind another one that happens to fail later.
import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { concat, fromBase36, toBase64url } from '../../src/core/bytes';
import { decodePayload, encodePayload } from '../../src/core/codec';
import { LIMITS } from '../../src/core/model';
import { buildRecord, openSecret, parseLinkFragment, parseRecord, recordInput } from '../../src/core/record';
import { CODE, sampleProfile } from '../helpers';

const openOnly = () => buildRecord({ kind: 'qr', incomplete: false, stand: '2026-12-01', open: { name: 'A' }, secret: null }, CODE);

describe('checks when reading a link', () => {
  it('unknown format version', async () => {
    const b = await openOnly();
    b[0] = 2;
    expect(() => parseRecord(b)).toThrow('unknown version');
  });
  it('length of the open part beyond the data', async () => {
    const b = await openOnly();
    b[1] = 0xff;
    expect(() => parseRecord(b)).toThrow('bad open length');
  });
  it('unknown header flags', async () => {
    for (const flag of [0x20, 0x40, 0x80]) {
      const b = await openOnly();
      b[3] |= flag;
      expect(() => parseRecord(b)).toThrow('unknown flags');
    }
  });
  it('protected part too short to be real', async () => {
    const b = await openOnly();
    expect(() => parseRecord(concat(b, new Uint8Array(32)))).toThrow('protected part too short');
  });
  it('link longer than allowed', () => {
    expect(() => parseLinkFragment('#N' + 'A'.repeat(LIMITS.fragment))).toThrow('link too long');
  });
  it('link type that does not match the record', async () => {
    expect(() => parseLinkFragment('#N' + toBase64url(new Uint8Array(0)))).toThrow();
    const qr = await openOnly();
    expect(() => parseLinkFragment('#N' + toBase64url(qr))).toThrow('link type does not match');
  });
  it('compressed data that unpacks to too much', () => {
    const open = Uint8Array.of(1, ...deflateSync(new Uint8Array(200000)));
    expect(() => parseRecord(Uint8Array.of(1, open.length >> 8, open.length & 255, ...open))).toThrow('payload too large');
  });
  it('trailing bytes after the entries', () => {
    expect(() => decodePayload(concat(encodePayload({ items: { name: 'A' } }), Uint8Array.of(0)))).toThrow('trailing bytes');
  });
  it('texts longer than the editor can produce', () => {
    expect(() => decodePayload(encodePayload({ items: { name: 'A'.repeat(LIMITS.shortText * 3 + 1) } }))).toThrow('string too long');
  });
  it('base36 without the marker byte', () => {
    expect(() => fromBase36('ZZZZ')).toThrow('missing base36 marker');
  });
  it('an entry in both the open and the protected part', async () => {
    const b = await buildRecord({ kind: 'qr', incomplete: false, stand: '2026-12-01', open: { name: 'A' }, secret: { items: { name: 'B' } } }, CODE);
    await expect(openSecret(parseRecord(b), CODE)).rejects.toThrow('entry in both parts');
  });
});

describe('length limits', () => {
  it('texts of the longest length the form allows can be read again, also with umlauts and other scripts', async () => {
    for (const ch of ['ü', '中']) {
      const p = sampleProfile();
      p.values.name = ch.repeat(LIMITS.shortText);
      p.values.contact1 = { name: ch.repeat(LIMITS.shortText), relation: ch.repeat(LIMITS.shortText), phone: '1'.repeat(LIMITS.phone) };
      p.values.note = ch.repeat(LIMITS.longText);
      const rec = parseRecord(await buildRecord(recordInput(p, 'nfc'), CODE));
      const all = { ...rec.open, ...(await openSecret(rec, CODE)).items };
      expect(all).toEqual(p.values);
    }
  });
});
