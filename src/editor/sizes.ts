// Live size checks: how long the NFC link gets, how big the QR code is and whether it fits the template.

import { Writer } from '../core/bytes';
import { writeItem } from '../core/codec';
import { ITEM_LABELS, NFC_MAX_LINK_CHARS, type ItemKey, type Items, type Profile } from '../core/model';
import { qrForQrLink, type QrMatrix } from '../core/qr';
import { estimateRecord, filledItems, makeLink, qrKeys, recordInput } from '../core/record';
import { layoutTemplate, type PrintContent, type TemplateId, type TemplateOptions, type TemplateResult } from '../print/layout';

export interface ItemSize {
  key: ItemKey;
  label: string;
  bytes: number;
}

export interface SizeReport {
  nfcChars: number;
  nfcOk: boolean;
  qrChars: number;
  qrMatrix: QrMatrix | null;
  template: TemplateResult;
  /** Items in the NFC record, largest first. */
  nfcItems: ItemSize[];
  /** Items in the QR record, largest first. */
  qrItems: ItemSize[];
}

/** Bytes each item takes (before compression), largest first. */
export function itemSizes(items: Items, keys: ItemKey[]): ItemSize[] {
  return keys
    .filter((k) => items[k] !== undefined)
    .map((k) => {
      const w = new Writer();
      writeItem(w, k, items[k]!);
      return { key: k, label: ITEM_LABELS[k], bytes: w.length };
    })
    .sort((a, b) => b.bytes - a.bytes);
}

/** The phone number to print, or ''. */
export function printedPhone(profile: Profile): string {
  if (!profile.print.printPhone) return '';
  const keys = ['contact1', 'contact2', 'contact3'] as const;
  return profile.values[keys[profile.print.phoneContact] ?? 'contact1']?.phone?.trim() ?? '';
}

export function printContent(profile: Profile, code: string, qr: QrMatrix | null): PrintContent {
  return {
    code,
    keywords: profile.print.keywords.filter((k) => k.trim() !== ''),
    printDirective: profile.print.printDirective,
    phone: printedPhone(profile),
    qr,
  };
}

/** Placeholder code of the right length for size estimates (the layout reserves room for any code). */
export const PLACEHOLDER_CODE = 'XXXX-XXXX-XXXX';

export async function sizeReport(profile: Profile, base: string, template: TemplateId, opt: TemplateOptions): Promise<SizeReport> {
  const nfc = await estimateRecord(recordInput(profile, 'nfc'));
  const nfcLink = makeLink(base, 'nfc', nfc);
  const qrLink = makeLink(base, 'qr', await estimateRecord(recordInput(profile, 'qr')));
  let qrMatrix: QrMatrix | null = null;
  try {
    qrMatrix = qrForQrLink(qrLink);
  } catch {
    qrMatrix = null;
  }
  const items = filledItems(profile.values);
  const allKeys = Object.keys(items) as ItemKey[];
  return {
    nfcChars: nfcLink.length,
    nfcOk: nfcLink.length <= NFC_MAX_LINK_CHARS,
    qrChars: qrLink.length,
    qrMatrix,
    template: layoutTemplate(template, printContent(profile, PLACEHOLDER_CODE, qrMatrix), opt),
    nfcItems: itemSizes(items, allKeys),
    qrItems: itemSizes(items, qrKeys(profile)),
  };
}
