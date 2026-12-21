import { describe, expect, it } from 'vitest';
import { MODULE_MM_MIN, MODULE_MM_STANDARD, qrForQrLink } from '../../src/core/qr';
import { buildRecord, makeLink, recordInput } from '../../src/core/record';
import { CARD_MODULE_MAX, PHOTO_MAX, PHOTO_MIN, layoutTemplate, overflowingShapes, type PrintContent, type TemplateResult } from '../../src/print/layout';
import { CODE, sampleProfile } from '../helpers';

const BASE = 'https://dr-nerdlove.github.io/emergency-keyring/';

async function qrMatrix(all: boolean, long = false) {
  const p = sampleProfile();
  if (all) for (const k of Object.keys(p.qr) as (keyof typeof p.qr)[]) p.qr[k] = true;
  if (long) {
    p.values.medications = Array.from({ length: 40 }, (_, i) => `Mittel${i * 7919}x${(i * 104729) % 997}`).join(', ');
    p.values.note = 'Sehr lange Notiz '.repeat(20);
  }
  return qrForQrLink(makeLink(BASE, 'qr', await buildRecord(recordInput(p, 'qr'), CODE)));
}

function check(t: TemplateResult) {
  expect(overflowingShapes(t.front), `${t.id} front`).toEqual([]);
  expect(overflowingShapes(t.back), `${t.id} back`).toEqual([]);
  for (const s of [...t.front.shapes, ...t.back.shapes]) {
    if (s.t === 'qr') {
      expect(s.moduleMm).toBeGreaterThanOrEqual(t.id === 'card' ? MODULE_MM_STANDARD : MODULE_MM_MIN);
      if (t.id === 'card') expect(s.moduleMm).toBeLessThanOrEqual(CARD_MODULE_MAX);
      else expect(s.moduleMm).toBeLessThanOrEqual(MODULE_MM_STANDARD);
    }
    if (s.t === 'text') expect(s.size).toBeGreaterThanOrEqual(1.8);
  }
}

const LONG: PrintContent[] = [];

describe('print templates', () => {
  it('normal content fits all templates without errors', async () => {
    const qr = await qrMatrix(false);
    const c: PrintContent = { code: 'K7Q2-M9XV-4HRT', keywords: ['PENICILLIN-ALLERGIE', 'DIABETES'], printDirective: true, phone: '030 23125 111', qr };
    for (const id of ['photo', 'round', 'card'] as const) {
      const t = layoutTemplate(id, c);
      expect(t.errors, id).toEqual([]);
      check(t);
      const texts = [...t.front.shapes, ...t.back.shapes].filter((s) => s.t === 'text').map((s) => (s as { text: string }).text).join(' ');
      expect(texts.replace(/\s/g, '')).toContain(id === 'round' ? 'K7Q2' : 'K7Q2-M9XV-4HRT');
      if (id !== 'round') expect(t.qr).not.toBeNull();
      if (id !== 'round') expect(texts.replace(/\s/g, '')).toContain('PENICILLIN-ALLERGIE');
      // Never medical data unless chosen: the round front is the same for everybody.
      if (id === 'round') expect(texts).not.toContain('PENICILLIN');
    }
  });

  it('very long inputs never run over the edge and are reported', async () => {
    const qrBig = await qrMatrix(true, true);
    const qrSmall = await qrMatrix(false);
    LONG.push(
      { code: 'WWWW-WWWW-WWWW', keywords: ['WWWWWWWWWWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMMMMMMMMMM'], printDirective: true, phone: '+49 (0) 30 23125 111 222 333 444 555', qr: qrBig },
      { code: 'MMMM-MMMM-MMMM', keywords: ['ÄÖÜ ÄÖÜ ÄÖÜ ÄÖÜ ÄÖÜ ÄÖÜÄ', 'Ü-Ü-Ü-Ü-Ü-Ü-Ü-Ü-Ü-Ü-Ü-Ü'], printDirective: true, phone: '0'.repeat(40), qr: qrSmall },
      { code: 'K7Q2-M9XV-4HRT', keywords: ['😀😀😀😀😀😀😀😀😀😀😀😀', '中文中文中文中文中文中文中文中文'], printDirective: true, phone: '030 23125 111', qr: qrSmall },
    );
    const sizes = [
      [PHOTO_MIN.w, PHOTO_MIN.h],
      [35, 50],
      [PHOTO_MAX.w, PHOTO_MAX.h],
      [31.5, 70],
    ];
    let reported = 0;
    for (const c of LONG) {
      for (const [w, h] of sizes) {
        const t = layoutTemplate('photo', c, { photoW: w, photoH: h });
        check(t);
        reported += t.errors.length;
      }
      for (const id of ['round', 'card'] as const) {
        const t = layoutTemplate(id, c);
        check(t);
        reported += t.errors.length;
      }
    }
    expect(reported).toBeGreaterThan(0);
    // The too-large QR code is reported instead of being shrunk below 0.33 mm.
    const t = layoutTemplate('photo', LONG[0], { photoW: PHOTO_MIN.w, photoH: PHOTO_MIN.h });
    expect(t.qr).toBeNull();
    expect(t.errors.join(' ')).toContain('QR-Code passt nicht');
    expect(t.back.shapes.some((s) => s.t === 'qr')).toBe(false);
  });

  it('the QR code shrinks to at most 0.33 mm per module on the photo tag, and never on the card', async () => {
    const qr = await qrMatrix(true);
    const c: PrintContent = { code: 'K7Q2-M9XV-4HRT', keywords: [], printDirective: false, phone: '', qr };
    const small = layoutTemplate('photo', c, { photoW: PHOTO_MIN.w, photoH: PHOTO_MIN.h });
    if (small.qr) {
      expect(small.qr.moduleMm).toBeGreaterThanOrEqual(MODULE_MM_MIN);
      if (small.qr.moduleMm < MODULE_MM_STANDARD) expect(small.warnings.join(' ')).toContain('hoher Druckqualität');
    } else {
      expect(small.errors.join(' ')).toContain('Karte');
    }
    const card = layoutTemplate('card', c);
    expect(card.qr!.moduleMm).toBeGreaterThanOrEqual(MODULE_MM_STANDARD);
  });

  it('the round tag recommends printing the card as well', () => {
    const t = layoutTemplate('round', { code: 'K7Q2-M9XV-4HRT', keywords: [], printDirective: false, phone: '', qr: null });
    expect(t.errors).toEqual([]);
    expect(t.warnings.join(' ')).toContain('Karte');
  });
});
