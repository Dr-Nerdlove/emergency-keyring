// Encoding of the item lists inside the open and the protected part (format version 1).
//
// A payload is: varuint bit mask of present entries (bit = item id), then each present entry in id order.
// No field names are stored; each entry has a fixed layout.

import { FormatError, Reader, Writer, dateToDays, daysToDate, parseIsoDate } from './bytes';
import { readCloudLink, writeCloudLink } from './cloud';
import {
  ITEM_IDS,
  ITEM_KEYS,
  LIMITS,
  SETTINGS_ID,
  STAND_ID,
  type Contact,
  type ItemKey,
  type ItemValues,
  type Items,
  type Person,
  type PrintSettings,
  type Settings,
} from './model';

export interface Payload {
  stand?: string;
  items: Items;
  settings?: Settings;
}

const MAX_MASK = (1 << (SETTINGS_ID + 1)) - 1;

function writeDate(w: Writer, iso: string): void {
  w.varuint(dateToDays(iso));
}

function readDate(r: Reader): string {
  const d = r.varuint();
  if (d > 200000) throw new FormatError('date out of range');
  return daysToDate(d);
}

function writeOptDate(w: Writer, iso: string): void {
  w.varuint(iso ? dateToDays(iso) + 1 : 0);
}

function readOptDate(r: Reader): string {
  const d = r.varuint();
  if (d === 0) return '';
  if (d > 200001) throw new FormatError('date out of range');
  return daysToDate(d - 1);
}

export function writeItem<K extends ItemKey>(w: Writer, key: K, value: ItemValues[K]): void {
  switch (key) {
    case 'name':
    case 'allergies':
    case 'medications':
    case 'diagnoses':
    case 'note':
      w.str(value as string);
      break;
    case 'birthDate':
      writeDate(w, value as string);
      break;
    case 'contact1':
    case 'contact2':
    case 'contact3': {
      const c = value as Contact;
      w.str(c.name).str(c.relation).str(c.phone);
      break;
    }
    case 'gp':
    case 'trusted': {
      const p = value as Person;
      w.str(p.name).str(p.phone);
      break;
    }
    case 'directive': {
      const d = value as ItemValues['directive'];
      w.byte(d.exists ? 1 : 0);
      writeOptDate(w, d.date);
      w.str(d.location);
      break;
    }
    case 'cloudLink':
      writeCloudLink(w, value as string);
      break;
    default:
      throw new Error('unknown item');
  }
}

/** The form limits count characters; one character (UTF-16 unit) takes at most 3 bytes in UTF-8. */
const bytesFor = (chars: number) => chars * 3;

function readItem(r: Reader, key: ItemKey): ItemValues[ItemKey] {
  const s = bytesFor(LIMITS.shortText);
  switch (key) {
    case 'name':
      return r.str(s);
    case 'allergies':
    case 'medications':
    case 'diagnoses':
    case 'note':
      return r.str(bytesFor(LIMITS.longText));
    case 'birthDate':
      return readDate(r);
    case 'contact1':
    case 'contact2':
    case 'contact3':
      return { name: r.str(s), relation: r.str(s), phone: r.str(bytesFor(LIMITS.phone)) };
    case 'gp':
    case 'trusted':
      return { name: r.str(s), phone: r.str(bytesFor(LIMITS.phone)) };
    case 'directive': {
      const e = r.byte();
      if (e > 1) throw new FormatError('bad directive flag');
      return { exists: e === 1, date: readOptDate(r), location: r.str(bytesFor(LIMITS.longText)) };
    }
    case 'cloudLink':
      return readCloudLink(r);
  }
}

function writeSettings(w: Writer, st: Settings): void {
  let qrMask = 0;
  for (const k of st.qr) qrMask |= 1 << ITEM_IDS[k];
  w.varuint(qrMask);
  const p = st.print;
  w.byte((p.printDirective ? 1 : 0) | (p.printPhone ? 2 : 0) | ((p.phoneContact & 3) << 2));
  w.byte(p.keywords.length);
  for (const k of p.keywords) w.str(k);
}

function readSettings(r: Reader): Settings {
  const qrMask = r.varuint();
  if (qrMask & ~0b11111111111110) throw new FormatError('bad qr mask');
  const qr = ITEM_KEYS.filter((k) => qrMask & (1 << ITEM_IDS[k]));
  const flags = r.byte();
  if (flags > 15 || flags >> 2 > 2) throw new FormatError('bad print flags');
  const n = r.byte();
  if (n > LIMITS.keywords) throw new FormatError('too many keywords');
  const keywords: string[] = [];
  for (let i = 0; i < n; i++) keywords.push(r.str(bytesFor(LIMITS.keyword)));
  const print: PrintSettings = {
    keywords,
    printDirective: (flags & 1) !== 0,
    printPhone: (flags & 2) !== 0,
    phoneContact: flags >> 2,
  };
  return { qr, print };
}

export function encodePayload(p: Payload): Uint8Array {
  let mask = 0;
  if (p.stand !== undefined) mask |= 1 << STAND_ID;
  for (const k of ITEM_KEYS) if (p.items[k] !== undefined) mask |= 1 << ITEM_IDS[k];
  if (p.settings) mask |= 1 << SETTINGS_ID;
  const w = new Writer().varuint(mask);
  if (p.stand !== undefined) writeDate(w, p.stand);
  for (const k of ITEM_KEYS) {
    const v = p.items[k];
    if (v !== undefined) writeItem(w, k, v);
  }
  if (p.settings) writeSettings(w, p.settings);
  return w.finish();
}

export function decodePayload(b: Uint8Array): Payload {
  const r = new Reader(b);
  const mask = r.varuint();
  if (mask > MAX_MASK) throw new FormatError('unknown entries');
  const out: Payload = { items: {} };
  if (mask & (1 << STAND_ID)) out.stand = readDate(r);
  for (const k of ITEM_KEYS) {
    if (mask & (1 << ITEM_IDS[k])) (out.items as Record<string, unknown>)[k] = readItem(r, k);
  }
  if (mask & (1 << SETTINGS_ID)) out.settings = readSettings(r);
  r.expectEnd();
  return out;
}

/** Validates the dates in items before encoding (throws a readable error). */
export function checkDates(items: Items): void {
  if (items.birthDate !== undefined && !parseIsoDate(items.birthDate)) throw new RangeError('Geburtsdatum ist ungültig.');
  if (items.directive?.date && !parseIsoDate(items.directive.date)) throw new RangeError('Datum der Patientenverfügung ist ungültig.');
}
