import { describe, expect, it } from 'vitest';
import { WrongCodeError, formatCode } from '../../src/core/crypto';
import { buildRecord, makeLink, recordInput } from '../../src/core/record';
import { EditLoadError, loadForEditing } from '../../src/editor/load';
import { toBase64url, fromBase36 } from '../../src/core/bytes';
import { CODE, sampleItems, sampleProfile } from '../helpers';

const BASE = 'https://example.org/a/';

describe('editing an existing tag', () => {
  it('works with the NFC link and the code, restoring everything', async () => {
    const p = sampleProfile();
    p.qr.allergies = true;
    p.print = { keywords: ['ASTHMA', 'DIABETES'], printDirective: true, printPhone: true, phoneContact: 1 };
    const nfc = makeLink(BASE, 'nfc', await buildRecord(recordInput(p, 'nfc'), CODE));
    const { profile, code } = await loadForEditing(nfc, formatCode(CODE).toLowerCase());
    expect(code).toBe(CODE);
    expect(profile.values).toEqual(sampleItems());
    expect(profile.visibility).toEqual(p.visibility);
    expect(profile.qr).toEqual(p.qr);
    expect(profile.print).toEqual(p.print);
  });

  it('does not work with the QR link alone', async () => {
    const p = sampleProfile();
    const qr = makeLink(BASE, 'qr', await buildRecord(recordInput(p, 'qr'), CODE));
    await expect(loadForEditing(qr, CODE)).rejects.toBeInstanceOf(EditLoadError);
    await expect(loadForEditing(qr, CODE)).rejects.toMatchObject({ reason: 'qr-link' });
    // Even when the QR record is re-written as an "N" link.
    const disguised = BASE + '#N' + toBase64url(fromBase36(qr.split('#Q')[1]));
    await expect(loadForEditing(disguised, CODE)).rejects.toBeInstanceOf(EditLoadError);
  });

  it('rejects a wrong code and a damaged link', async () => {
    const nfc = makeLink(BASE, 'nfc', await buildRecord(recordInput(sampleProfile(), 'nfc'), CODE));
    await expect(loadForEditing(nfc, 'AAAA-AAAA-AAAA')).rejects.toBeInstanceOf(WrongCodeError);
    await expect(loadForEditing(nfc.slice(0, 60), CODE)).rejects.toMatchObject({ reason: 'damaged' });
  });
});
