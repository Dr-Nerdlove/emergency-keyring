// Data model of an emergency tag. The numeric item ids are part of format version 1 and must never change.

export interface Contact {
  name: string;
  relation: string;
  phone: string;
}

export interface Person {
  name: string;
  phone: string;
}

export interface Directive {
  /** true = a living will exists, false = none. */
  exists: boolean;
  /** "YYYY-MM-DD" or "" */
  date: string;
  /** Where the signed original is kept. */
  location: string;
}

export interface ItemValues {
  name: string;
  birthDate: string;
  allergies: string;
  medications: string;
  diagnoses: string;
  contact1: Contact;
  contact2: Contact;
  contact3: Contact;
  gp: Person;
  directive: Directive;
  trusted: Person;
  cloudLink: string;
  note: string;
}

export type ItemKey = keyof ItemValues;

/** Item keys in display/storage order with their fixed ids (bit positions) in format version 1. */
export const ITEM_IDS: Record<ItemKey, number> = {
  name: 1,
  birthDate: 2,
  allergies: 3,
  medications: 4,
  diagnoses: 5,
  contact1: 6,
  contact2: 7,
  contact3: 8,
  gp: 9,
  directive: 10,
  trusted: 11,
  cloudLink: 12,
  note: 13,
};

export const STAND_ID = 0;
export const SETTINGS_ID = 14;

export const ITEM_KEYS = Object.keys(ITEM_IDS) as ItemKey[];

export const ITEM_LABELS: Record<ItemKey, string> = {
  name: 'Name',
  birthDate: 'Geburtsdatum',
  allergies: 'Allergien',
  medications: 'Medikamente',
  diagnoses: 'Diagnosen',
  contact1: 'Notfallkontakt 1',
  contact2: 'Notfallkontakt 2',
  contact3: 'Notfallkontakt 3',
  gp: 'Hausarzt',
  directive: 'Angaben zur Patientenverfügung',
  trusted: 'Vertrauensperson',
  cloudLink: 'Link zur Patientenverfügung (Cloud)',
  note: 'Hinweis in eigenen Worten',
};

/** Decoded items: only items that are present. */
export type Items = Partial<ItemValues>;

/** Printing choices; stored in the protected part of the NFC record so they come back when editing. */
export interface PrintSettings {
  keywords: string[];
  printDirective: boolean;
  printPhone: boolean;
  /** Index (0-2) of the contact whose phone number is printed. */
  phoneContact: number;
}

export interface Settings {
  /** Items that are also in the QR record. */
  qr: ItemKey[];
  print: PrintSettings;
}

export type Visibility = 'open' | 'code';

/** Everything the editor holds. */
export interface Profile {
  values: Items;
  visibility: Record<ItemKey, Visibility>;
  qr: Record<ItemKey, boolean>;
  print: PrintSettings;
  /** "YYYY-MM-DD", date the tag was made. */
  stand: string;
}

// ---- limits: text lengths in characters, payload in bytes ----
export const LIMITS = {
  shortText: 120,
  phone: 40,
  longText: 1000,
  url: 1000,
  keyword: 24,
  keywords: 2,
  /** Largest decompressed payload accepted from a link. */
  payload: 8192,
  /** Largest link fragment accepted. */
  fragment: 6000,
};

export const NFC_MAX_LINK_CHARS = 850;

export function emptyPrint(): PrintSettings {
  return { keywords: [], printDirective: false, printPhone: false, phoneContact: 0 };
}

/** True when the item carries any information. */
export function isFilled<K extends ItemKey>(key: K, v: ItemValues[K] | undefined): boolean {
  if (v === undefined) return false;
  if (typeof v === 'string') return v.trim() !== '';
  if (key === 'directive') return true;
  return Object.values(v as object).some((x) => typeof x === 'string' && x.trim() !== '');
}

/** Removes control characters (keeps line breaks where allowed), normalises Unicode and trims. */
export function cleanText(s: string, multiline = false): string {
  let t = s.normalize('NFC').replace(/\r\n?/g, '\n');
  // eslint-disable-next-line no-control-regex
  t = multiline ? t.replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/g, '') : t.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ');
  t = t.replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '');
  if (multiline) t = t.replace(/\n{3,}/g, '\n\n');
  return t.trim();
}

/** Recommended visibility: name, allergies, medications and contacts open, everything else protected. */
export const RECOMMENDED_OPEN: ItemKey[] = ['name', 'allergies', 'medications', 'contact1', 'contact2', 'contact3'];

/** Default content of the QR record. */
export const DEFAULT_QR: ItemKey[] = ['name', 'contact1', 'directive', 'trusted', 'cloudLink'];

export function defaultVisibility(): Record<ItemKey, Visibility> {
  return Object.fromEntries(ITEM_KEYS.map((k) => [k, 'code'])) as Record<ItemKey, Visibility>;
}

export function defaultQr(): Record<ItemKey, boolean> {
  return Object.fromEntries(ITEM_KEYS.map((k) => [k, DEFAULT_QR.includes(k)])) as Record<ItemKey, boolean>;
}
