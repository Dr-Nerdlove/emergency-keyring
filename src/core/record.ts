// Binary record format, version 1. Printed tags must stay readable forever: never change how version 1 is
// read. A changed format gets a new version number, and version 1 stays readable.
//
//   byte 0       format version (1)
//   bytes 1-2    length of the open part (big endian)
//   open part    header byte + open payload
//   [salt 16]    only if there are protected entries
//   [ciphertext] protected payload, AES-256-GCM, followed by the 16-byte tag
//
// Header byte flags: bit 0 open payload deflated, bit 1 protected payload deflated, bit 2 QR record,
// bit 3 QR record leaves out entries that are on the NFC chip, bit 4 the protected part contains entries to
// show (the NFC record always has a protected part, which may hold only the settings). Other bits must be 0.
// Bytes 0 up to the end of the open part are the additional authenticated data (AAD) of the encryption.

import { deflateSync, inflateSync } from 'fflate';
import { FormatError, concat, fromBase36, fromBase64url, toBase36, toBase64url } from './bytes';
import { decodePayload, encodePayload, type Payload } from './codec';
import { SALT_BYTES, TAG_BYTES, decrypt, encrypt, randomSalt } from './crypto';
import { ITEM_KEYS, LIMITS, isFilled, type ItemKey, type Items, type Profile, type Settings } from './model';

export const FORMAT_VERSION = 1;

const F_OPEN_DEFLATE = 1;
const F_SECRET_DEFLATE = 2;
const F_QR = 4;
const F_INCOMPLETE = 8;
const F_SECRET_ITEMS = 16;

export type Kind = 'nfc' | 'qr';

export interface RecordInput {
  kind: Kind;
  incomplete: boolean;
  stand: string;
  open: Items;
  /** Protected entries; null when there are none. */
  secret: { items: Items; settings?: Settings } | null;
}

export type EncryptFn = (salt: Uint8Array, plaintext: Uint8Array, aad: Uint8Array) => Promise<Uint8Array>;

function maybeDeflate(b: Uint8Array): { data: Uint8Array; deflated: boolean } {
  const z = deflateSync(b, { level: 9, mem: 8 });
  return z.length < b.length ? { data: z, deflated: true } : { data: b, deflated: false };
}

function inflateLimited(b: Uint8Array): Uint8Array {
  // With a fixed output buffer, fflate stops when it is full; a full buffer therefore means "too big".
  const out = new Uint8Array(LIMITS.payload + 1);
  let res: Uint8Array;
  try {
    res = inflateSync(b, { out });
  } catch {
    throw new FormatError('bad deflate data');
  }
  if (res.length > LIMITS.payload) throw new FormatError('payload too large');
  return res.slice();
}

/** Builds a record. `encryptFn` and `salt` can be replaced to estimate sizes without slow key derivation. */
export async function buildRecord(
  input: RecordInput,
  code: string,
  opts: { salt?: Uint8Array; encryptFn?: EncryptFn } = {},
): Promise<Uint8Array> {
  const open = maybeDeflate(encodePayload({ stand: input.stand, items: input.open }));
  let flags = (open.deflated ? F_OPEN_DEFLATE : 0) | (input.kind === 'qr' ? F_QR : 0) | (input.incomplete ? F_INCOMPLETE : 0);
  let secret: { data: Uint8Array; deflated: boolean } | null = null;
  if (input.secret) {
    secret = maybeDeflate(encodePayload({ items: input.secret.items, settings: input.secret.settings }));
    if (secret.deflated) flags |= F_SECRET_DEFLATE;
    if (Object.keys(input.secret.items).length > 0) flags |= F_SECRET_ITEMS;
  }
  const openPart = concat(Uint8Array.of(flags), open.data);
  if (openPart.length > 0xffff) throw new RangeError('open part too long');
  const prefix = concat(Uint8Array.of(FORMAT_VERSION, openPart.length >> 8, openPart.length & 0xff), openPart);
  if (!secret) return prefix;
  const salt = opts.salt ?? randomSalt();
  const enc = opts.encryptFn ?? ((s, p, a) => encrypt(code, s, p, a));
  const ct = await enc(salt, secret.data, prefix);
  return concat(prefix, salt, ct);
}

export interface ParsedRecord {
  kind: Kind;
  incomplete: boolean;
  stand: string;
  open: Items;
  hasSecret: boolean;
  /** The protected part holds entries to show (a code is needed to see everything). */
  hasSecretItems: boolean;
  /** Internal: needed to decrypt. */
  aad: Uint8Array;
  salt: Uint8Array | null;
  ciphertext: Uint8Array | null;
  secretDeflated: boolean;
}

export function parseRecord(b: Uint8Array): ParsedRecord {
  if (b.length < 4) throw new FormatError('too short');
  if (b[0] !== FORMAT_VERSION) throw new FormatError('unknown version');
  const openLen = (b[1] << 8) | b[2];
  if (openLen < 1 || 3 + openLen > b.length) throw new FormatError('bad open length');
  const flags = b[3];
  if (flags & 0xe0) throw new FormatError('unknown flags');
  const kind: Kind = flags & F_QR ? 'qr' : 'nfc';
  const incomplete = (flags & F_INCOMPLETE) !== 0;
  if (incomplete && kind !== 'qr') throw new FormatError('incomplete flag on nfc record');
  let openBytes = b.subarray(4, 3 + openLen);
  if (flags & F_OPEN_DEFLATE) openBytes = inflateLimited(openBytes);
  const open = decodePayload(openBytes);
  if (open.settings) throw new FormatError('settings in open part');
  if (open.stand === undefined) throw new FormatError('missing date');
  const rest = b.subarray(3 + openLen);
  let salt: Uint8Array | null = null;
  let ciphertext: Uint8Array | null = null;
  if (rest.length > 0) {
    if (rest.length < SALT_BYTES + TAG_BYTES + 1) throw new FormatError('protected part too short');
    salt = rest.slice(0, SALT_BYTES);
    ciphertext = rest.slice(SALT_BYTES);
  } else if (flags & (F_SECRET_DEFLATE | F_SECRET_ITEMS)) {
    throw new FormatError('flag without protected part');
  }
  return {
    kind,
    incomplete,
    stand: open.stand,
    open: open.items,
    hasSecret: salt !== null,
    hasSecretItems: (flags & F_SECRET_ITEMS) !== 0,
    aad: b.slice(0, 3 + openLen),
    salt,
    ciphertext,
    secretDeflated: (flags & F_SECRET_DEFLATE) !== 0,
  };
}

/** Decrypts the protected part. Throws WrongCodeError for a wrong code or a changed record. */
export async function openSecret(rec: ParsedRecord, code: string): Promise<Payload> {
  if (!rec.salt || !rec.ciphertext) return { items: {} };
  let pt = await decrypt(code, rec.salt, rec.ciphertext, rec.aad);
  if (rec.secretDeflated) pt = inflateLimited(pt);
  const p = decodePayload(pt);
  if (p.stand !== undefined) throw new FormatError('date in protected part');
  if (p.settings && rec.kind !== 'nfc') throw new FormatError('settings in qr record');
  if ((Object.keys(p.items).length > 0) !== rec.hasSecretItems) throw new FormatError('entry flag mismatch');
  for (const k of ITEM_KEYS) {
    if (p.items[k] !== undefined && rec.open[k] !== undefined) throw new FormatError('entry in both parts');
  }
  return p;
}

// ---- links ----

export function makeLink(base: string, kind: Kind, record: Uint8Array): string {
  return kind === 'nfc' ? `${base}#N${toBase64url(record)}` : `${base}#Q${toBase36(record)}`;
}

/** Splits a QR link into its byte-mode part (address including "#") and its alphanumeric part. */
export function qrSegments(link: string): [string, string] {
  const i = link.indexOf('#');
  return [link.slice(0, i + 1), link.slice(i + 1)];
}

/** Reads the fragment of a link ("#N…" or "#Q…", the "#" is optional). Returns null if empty. */
export function parseFragment(hash: string): { kind: Kind; record: Uint8Array } | null {
  const h = hash.startsWith('#') ? hash.slice(1) : hash;
  if (h === '') return null;
  if (h.length > LIMITS.fragment) throw new FormatError('link too long');
  const tag = h[0];
  const body = h.slice(1).trim();
  if (tag === 'N') return { kind: 'nfc', record: fromBase64url(body) };
  if (tag === 'Q' || tag === 'q') return { kind: 'qr', record: fromBase36(body) };
  throw new FormatError('unknown link type');
}

/** Parses a fragment and checks that the record kind matches the link type. */
export function parseLinkFragment(hash: string): ParsedRecord | null {
  const f = parseFragment(hash);
  if (!f) return null;
  const rec = parseRecord(f.record);
  if (rec.kind !== f.kind) throw new FormatError('link type does not match record');
  return rec;
}

/** Fragment of a full link (or a pasted fragment). */
export function fragmentOf(link: string): string {
  const t = link.trim();
  const i = t.indexOf('#');
  return i >= 0 ? t.slice(i) : t;
}

// ---- from the editor's profile ----

/** Only the items that carry information. */
export function filledItems(values: Items): Items {
  const out: Items = {};
  for (const k of ITEM_KEYS) {
    const v = values[k];
    if (isFilled(k, v)) (out as Record<string, unknown>)[k] = v;
  }
  return out;
}

/** Items that go into the QR record. The cloud link is always included when present. */
export function qrKeys(profile: Profile): ItemKey[] {
  const f = filledItems(profile.values);
  return ITEM_KEYS.filter((k) => f[k] !== undefined && (profile.qr[k] || k === 'cloudLink'));
}

export function recordInput(profile: Profile, kind: Kind): RecordInput {
  const all = filledItems(profile.values);
  const keys = kind === 'nfc' ? ITEM_KEYS.filter((k) => all[k] !== undefined) : qrKeys(profile);
  const open: Items = {};
  const secretItems: Items = {};
  for (const k of keys) {
    const target = profile.visibility[k] === 'open' ? open : secretItems;
    (target as Record<string, unknown>)[k] = all[k];
  }
  const incomplete = kind === 'qr' && ITEM_KEYS.some((k) => all[k] !== undefined && !keys.includes(k));
  let secret: RecordInput['secret'] = null;
  if (kind === 'nfc') {
    // The NFC record always has a protected part: it holds the print and QR settings for editing.
    secret = { items: secretItems, settings: { qr: ITEM_KEYS.filter((k) => profile.qr[k]), print: profile.print } };
  } else if (Object.keys(secretItems).length > 0) {
    secret = { items: secretItems };
  }
  return { kind, incomplete, stand: profile.stand, open, secret };
}

/** Builds the record with a dummy cipher of the right length: exact size without slow key derivation. */
export function estimateRecord(input: RecordInput): Promise<Uint8Array> {
  return buildRecord(input, '', {
    salt: new Uint8Array(SALT_BYTES).fill(0xff),
    encryptFn: async (_s, p) => new Uint8Array(p.length + TAG_BYTES).fill(0xff),
  });
}
