// QR code generation and print sizing.
//
// A QR link consists of two segments: the address including "#" in byte mode, everything after it (only
// 0-9 and A-Z) in alphanumeric mode, which needs far less space. Error correction level M.

import qrcode from 'qrcode-generator';
import { qrSegments } from './record';

export interface QrMatrix {
  /** Modules per side, without quiet zone. */
  size: number;
  version: number;
  dark: boolean[][];
}

export const QUIET_ZONE = 4;
export const MODULE_MM_STANDARD = 0.4;
export const MODULE_MM_MIN = 0.33;

function toMatrix(q: ReturnType<typeof qrcode>): QrMatrix {
  const size = q.getModuleCount();
  const dark: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) row.push(q.isDark(r, c));
    dark.push(row);
  }
  return { size, version: (size - 17) / 4, dark };
}

/** QR code of a "#Q" link with a byte segment and an alphanumeric segment. */
export function qrForQrLink(link: string): QrMatrix {
  const [head, tail] = qrSegments(link);
  if (!/^[0-9A-Z]+$/.test(tail)) throw new Error('QR part must be 0-9 and A-Z');
  const q = qrcode(0, 'M');
  q.addData(head, 'Byte');
  q.addData(tail, 'Alphanumeric');
  q.make();
  return toMatrix(q);
}

/** QR code of any ASCII text in byte mode (used for the NFC link on the backup sheet). */
export function qrForText(text: string): QrMatrix {
  if (!/^[\x20-\x7e]+$/.test(text)) throw new Error('ASCII only');
  const q = qrcode(0, 'M');
  q.addData(text, 'Byte');
  q.make();
  return toMatrix(q);
}

/** Width including the 4-module quiet zone on each side. */
export function qrWidthMm(size: number, moduleMm: number): number {
  return (size + 2 * QUIET_ZONE) * moduleMm;
}

/**
 * Module size for an available width: 0.4 mm if it fits; otherwise, if allowed, smaller down to 0.33 mm.
 * Returns null if it does not fit even at the smallest allowed module size. Rounded down to 0.001 mm.
 */
export function chooseModuleMm(size: number, availableMm: number, allowShrink: boolean): number | null {
  const fit = Math.floor((availableMm / (size + 2 * QUIET_ZONE)) * 1000) / 1000;
  if (fit >= MODULE_MM_STANDARD) return MODULE_MM_STANDARD;
  if (allowShrink && fit >= MODULE_MM_MIN) return fit;
  return null;
}

/** SVG path data of the dark modules, in module units, with the quiet zone as offset. */
export function qrPathData(m: QrMatrix): string {
  let d = '';
  for (let r = 0; r < m.size; r++) {
    let c = 0;
    while (c < m.size) {
      if (!m.dark[r][c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < m.size && m.dark[r][c]) c++;
      d += `M${start + QUIET_ZONE} ${r + QUIET_ZONE}h${c - start}v1h${start - c}z`;
    }
  }
  return d;
}

/** Number of modules per side of the QR code for a QR link, without building the matrix twice. */
export function qrSizeForLink(link: string): number {
  return qrForQrLink(link).size;
}
