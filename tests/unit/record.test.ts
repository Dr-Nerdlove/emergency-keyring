import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { FormatError, fromBase36, fromBase64url, toBase64url, utf8 } from '../../src/core/bytes';
import { WrongCodeError, formatCode } from '../../src/core/crypto';
import { NFC_MAX_LINK_CHARS } from '../../src/core/model';
import { buildRecord, fragmentOf, makeLink, openSecret, parseLinkFragment, parseRecord, recordInput } from '../../src/core/record';
import { sizeReport } from '../../src/editor/sizes';
import { CODE, sampleItems, sampleProfile } from '../helpers';

const BASE = 'https://example.org/anhaenger/';

async function links(profile = sampleProfile(), code = CODE) {
  const nfc = makeLink(BASE, 'nfc', await buildRecord(recordInput(profile, 'nfc'), code));
  const qr = makeLink(BASE, 'qr', await buildRecord(recordInput(profile, 'qr'), code));
  return { nfc, qr };
}

function recordBytes(link: string): Uint8Array {
  const f = fragmentOf(link);
  return f[1] === 'N' ? fromBase64url(f.slice(2)) : fromBase36(f.slice(2));
}

function contains(hay: Uint8Array, needle: Uint8Array): boolean {
  outer: for (let i = 0; i + needle.length <= hay.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

describe('record round trip', () => {
  it('NFC link: open entries without code, all entries with code, umlauts intact', async () => {
    const { nfc } = await links();
    expect(nfc.startsWith(BASE + '#N')).toBe(true);
    const rec = parseLinkFragment(fragmentOf(nfc))!;
    expect(rec.kind).toBe('nfc');
    expect(rec.stand).toBe('2026-12-01');
    expect(rec.hasSecretItems).toBe(true);
    expect(rec.open.name).toBe('Jürgen Größe-Übermaß (erfunden)');
    expect(rec.open.allergies).toBe('Penicillin, Nüsse – Atemnot');
    expect(rec.open.diagnoses).toBeUndefined();
    const secret = await openSecret(rec, CODE);
    expect({ ...rec.open, ...secret.items }).toEqual(sampleItems());
    expect(secret.settings?.print.keywords).toEqual(['PENICILLIN-ALLERGIE']);
    expect(secret.settings?.print.printDirective).toBe(true);
  });

  it('QR link: only the chosen entries, base36, marked as incomplete', async () => {
    const { qr } = await links();
    expect(qr).toMatch(/^https:\/\/example\.org\/anhaenger\/#Q[0-9A-Z]+$/);
    const rec = parseLinkFragment(fragmentOf(qr))!;
    expect(rec.kind).toBe('qr');
    expect(rec.incomplete).toBe(true);
    const secret = await openSecret(rec, CODE);
    const all = { ...rec.open, ...secret.items };
    expect(Object.keys(all).sort()).toEqual(['cloudLink', 'contact1', 'directive', 'name', 'trusted']);
    expect(all.cloudLink).toBe(sampleItems().cloudLink);
    expect(secret.settings).toBeUndefined();
  });

  it('the cloud link is always in the QR record, visibility is the same as on the chip', async () => {
    const p = sampleProfile();
    for (const k of Object.keys(p.qr) as (keyof typeof p.qr)[]) p.qr[k] = false;
    p.visibility.cloudLink = 'open';
    const rec = parseLinkFragment(fragmentOf((await links(p)).qr))!;
    expect(Object.keys(rec.open)).toEqual(['cloudLink']);
    expect(rec.hasSecret).toBe(false);
  });

  it('a wrong code is rejected', async () => {
    const rec = parseLinkFragment(fragmentOf((await links()).nfc))!;
    await expect(openSecret(rec, 'K7Q2M9XV4HRV')).rejects.toBeInstanceOf(WrongCodeError);
  });

  it('a changed open part is detected (authenticated data)', async () => {
    const b = recordBytes((await links()).nfc);
    // Flip one bit inside the open payload (after version, length and header byte).
    const changed = b.slice();
    changed[6] ^= 0x01;
    let rec;
    try {
      rec = parseRecord(changed);
    } catch (e) {
      expect(e).toBeInstanceOf(FormatError);
      return;
    }
    await expect(openSecret(rec, CODE)).rejects.toBeInstanceOf(WrongCodeError);
  });

  it('a changed open part that still parses is detected', async () => {
    // Build a record, then replace its open part by another valid open part of the same length.
    const p = sampleProfile(['name']);
    p.values.name = 'Anna A';
    const b = recordBytes((await links(p)).nfc);
    const p2 = sampleProfile(['name']);
    p2.values.name = 'Anna B';
    const other = recordBytes((await links(p2)).nfc);
    const openLen = (b[1] << 8) | b[2];
    expect((other[1] << 8) | other[2]).toBe(openLen);
    const forged = b.slice();
    forged.set(other.subarray(3, 3 + openLen), 3);
    const rec = parseRecord(forged);
    expect(rec.open.name).toBe('Anna B');
    await expect(openSecret(rec, CODE)).rejects.toBeInstanceOf(WrongCodeError);
  });

  it('damaged links give a readable error', async () => {
    const { nfc, qr } = await links();
    const fN = fragmentOf(nfc);
    const fQ = fragmentOf(qr);
    for (const bad of [
      '#X123',
      '#N',
      '#N!!!!',
      fN.slice(0, 40),
      '#N' + toBase64url(Uint8Array.of(2, 0, 1, 0)),
      fQ.slice(0, fQ.length - 5),
      fQ + 'Ä',
      '#Q' + fQ.slice(2).replace(/^./, '0'),
      fN.replace('#N', '#Q'),
      '#N' + 'A'.repeat(7000),
    ]) {
      expect(() => parseLinkFragment(bad), bad.slice(0, 20)).toThrow(FormatError);
    }
    expect(parseLinkFragment('')).toBeNull();
    expect(parseLinkFragment('#')).toBeNull();
  });

  it('a cut-off ciphertext is detected when opening', async () => {
    const b = recordBytes((await links()).nfc);
    const rec = parseRecord(b.slice(0, b.length - 1));
    await expect(openSecret(rec, CODE)).rejects.toBeInstanceOf(WrongCodeError);
  });

  it('rejects compressed data that unpacks to too much', () => {
    const bomb = deflateSync(new Uint8Array(200000));
    const open = Uint8Array.of(1, ...bomb);
    const rec = Uint8Array.of(1, open.length >> 8, open.length & 255, ...open);
    expect(() => parseRecord(rec)).toThrow(FormatError);
  });

  it('every record gets a fresh random salt, so key and IV are never reused', async () => {
    const p = sampleProfile();
    const salts = new Set<string>();
    const cts = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const b = await buildRecord(recordInput(p, 'nfc'), CODE);
      const openLen = (b[1] << 8) | b[2];
      salts.add(toBase64url(b.slice(3 + openLen, 3 + openLen + 16)));
      cts.add(toBase64url(b.slice(3 + openLen + 16)));
    }
    expect(salts.size).toBe(4);
    expect(cts.size).toBe(4);
    // NFC and QR record of the same tag have different salts too.
    const { nfc, qr } = await links(p);
    const saltOf = (b: Uint8Array) => toBase64url(b.slice(3 + ((b[1] << 8) | b[2]), 3 + ((b[1] << 8) | b[2]) + 16));
    expect(saltOf(recordBytes(nfc))).not.toBe(saltOf(recordBytes(qr)));
  });

  it('protected entries and the code are nowhere readable in the links', async () => {
    const p = sampleProfile(['name']);
    const { nfc, qr } = await links(p);
    const secrets = [
      'Penicillin',
      'Nüsse',
      'Ramipril',
      'Metformin',
      'Herzschwäche',
      'Diabetes',
      'Anna Beispiel',
      '23125',
      'Schreibtisch',
      'laut sprechen',
      '1AbCdEfGhIjKlMnOpQrStUvWxYz012345',
      'drive.google',
      'PENICILLIN-ALLERGIE',
    ];
    for (const link of [nfc, qr]) {
      const bytes = recordBytes(link);
      for (const s of secrets) {
        expect(link.toLowerCase()).not.toContain(s.toLowerCase());
        expect(contains(bytes, utf8(s))).toBe(false);
      }
      for (const c of [CODE, formatCode(CODE), CODE.toLowerCase()]) expect(link).not.toContain(c);
      expect(contains(bytes, utf8(CODE))).toBe(false);
    }
  });
});

describe('space limits', () => {
  it('reports when the NFC link gets longer than 850 characters and names the biggest entries', async () => {
    const p = sampleProfile();
    const ok = await sizeReport(p, BASE, 'card', { photoW: 35, photoH: 50 });
    expect(ok.nfcOk).toBe(true);
    // Text that does not compress well.
    p.values.medications = Array.from({ length: 60 }, (_, i) => `Mittel${i * 7919}x${(i * 104729) % 997}`).join(', ');
    const over = await sizeReport(p, BASE, 'card', { photoW: 35, photoH: 50 });
    expect(over.nfcOk).toBe(false);
    expect(over.nfcChars).toBeGreaterThan(NFC_MAX_LINK_CHARS);
    expect(over.nfcItems[0].key).toBe('medications');
    // The estimate is exact: the real link has the same length.
    const real = makeLink(BASE, 'nfc', await buildRecord(recordInput(p, 'nfc'), CODE));
    expect(real.length).toBe(over.nfcChars);
  });

  it('QR estimate is never shorter than the real QR link', async () => {
    const p = sampleProfile();
    const est = await sizeReport(p, BASE, 'photo', { photoW: 35, photoH: 50 });
    for (let i = 0; i < 5; i++) {
      const real = makeLink(BASE, 'qr', await buildRecord(recordInput(p, 'qr'), CODE));
      expect(real.length).toBeLessThanOrEqual(est.qrChars);
      expect(real.length).toBeGreaterThanOrEqual(est.qrChars - 2);
    }
  });
});
