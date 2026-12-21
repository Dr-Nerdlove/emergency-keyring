// Compact storage of cloud share links.
//
// Known providers are stored as a provider id plus the part of the link that is needed; a Google Drive
// file id is stored in binary (6 bits per character). A link is only shortened if expanding the stored
// form gives back exactly the same text, so the shortened link always leads to the same target.
// Anything else is stored unchanged.

import { FormatError, Reader, Writer } from './bytes';
import { LIMITS } from './model';

const KIND_RAW = 0;
const KIND_GDRIVE = 1;
const KIND_PREFIX = 2;

/** Fixed prefixes of format version 1. Never reorder; only append in a new format version. */
export const PREFIXES = [
  'https://drive.proton.me/urls/',
  'https://www.dropbox.com/scl/fi/',
  'https://1drv.ms/',
  'https://www.icloud.com/iclouddrive/',
  'https://onedrive.live.com/',
] as const;

const GD_SUFFIX = ['/view', '/preview', '/edit', ''] as const;
const GD_USP = ['', 'sharing', 'drive_link', 'share_link'] as const;
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

const GD_RE = /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,100})(\/view|\/preview|\/edit)?(?:\?usp=(sharing|drive_link|share_link))?$/;

function gdriveUrl(id: string, suffix: number, usp: number): string {
  return `https://drive.google.com/file/d/${id}${GD_SUFFIX[suffix]}${GD_USP[usp] ? '?usp=' + GD_USP[usp] : ''}`;
}

function packId(id: string): Uint8Array {
  const out = new Uint8Array(Math.ceil((id.length * 6) / 8));
  let bit = 0;
  for (const c of id) {
    const v = B64.indexOf(c);
    for (let i = 5; i >= 0; i--) {
      if ((v >> i) & 1) out[bit >> 3] |= 0x80 >> (bit & 7);
      bit++;
    }
  }
  return out;
}

function unpackId(b: Uint8Array, len: number): string {
  let s = '';
  let bit = 0;
  for (let n = 0; n < len; n++) {
    let v = 0;
    for (let i = 0; i < 6; i++) {
      v = (v << 1) | ((b[bit >> 3] >> (7 - (bit & 7))) & 1);
      bit++;
    }
    s += B64[v];
  }
  // Padding bits must be zero.
  while (bit < b.length * 8) {
    if ((b[bit >> 3] >> (7 - (bit & 7))) & 1) throw new FormatError('bad id padding');
    bit++;
  }
  return s;
}

const SAFE_REST = /^[A-Za-z0-9\-._~!$&'()*+,;=:@/?#%]+$/;

/** Writes a cloud link in its shortest form that expands to exactly the same text. */
export function writeCloudLink(w: Writer, url: string): void {
  const best = encodeCandidates(url).find((c) => expandFrom(c) === url);
  w.bytes(best ?? rawForm(url));
}

function rawForm(url: string): Uint8Array {
  return new Writer().byte(KIND_RAW).str(url).finish();
}

function encodeCandidates(url: string): Uint8Array[] {
  const out: Uint8Array[] = [];
  const m = GD_RE.exec(url);
  if (m) {
    const id = m[1];
    const suffix = GD_SUFFIX.indexOf((m[2] ?? '') as (typeof GD_SUFFIX)[number]);
    const usp = GD_USP.indexOf((m[3] ?? '') as (typeof GD_USP)[number]);
    out.push(new Writer().byte(KIND_GDRIVE).byte(suffix | (usp << 2)).varuint(id.length).bytes(packId(id)).finish());
  }
  PREFIXES.forEach((p, i) => {
    if (url.startsWith(p) && url.length > p.length && SAFE_REST.test(url.slice(p.length))) {
      out.push(new Writer().byte(KIND_PREFIX).byte(i).str(url.slice(p.length)).finish());
    }
  });
  return out;
}

function expandFrom(b: Uint8Array): string {
  return readCloudLink(new Reader(b));
}

export function readCloudLink(r: Reader): string {
  const kind = r.byte();
  if (kind === KIND_RAW) return r.str(LIMITS.url);
  if (kind === KIND_GDRIVE) {
    const flags = r.byte();
    if (flags > 15) throw new FormatError('bad drive flags');
    const len = r.varuint();
    if (len < 10 || len > 100) throw new FormatError('bad drive id length');
    const id = unpackId(r.bytes(Math.ceil((len * 6) / 8)), len);
    return gdriveUrl(id, flags & 3, flags >> 2);
  }
  if (kind === KIND_PREFIX) {
    const i = r.byte();
    if (i >= PREFIXES.length) throw new FormatError('unknown prefix');
    const rest = r.str(LIMITS.url);
    if (!rest) throw new FormatError('empty rest');
    return PREFIXES[i] + rest;
  }
  throw new FormatError('unknown cloud link kind');
}

/** Number of bytes the link takes in the record. */
export function cloudLinkSize(url: string): number {
  const w = new Writer();
  writeCloudLink(w, url);
  return w.length;
}

/**
 * Checks a cloud link for display: only https, no user name or password in it.
 * Returns the parsed URL or null.
 */
export function safeHttpsUrl(s: string): URL | null {
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || !u.hostname) return null;
  return u;
}
