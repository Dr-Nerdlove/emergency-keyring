// Text width estimation and fitting for the print templates.
//
// Widths come from the Helvetica metrics (Arial and Liberation Sans have the same widths). Characters not in
// the table count as 1 em, and a safety factor is added. The SVG text additionally gets a fixed textLength,
// so even a different font is squeezed or stretched into the estimated width and never runs over.

import { WIDTHS } from './metrics-data';

export const FONT_FAMILY = "Arial, Helvetica, 'Liberation Sans', 'Nimbus Sans', sans-serif";
/** Height above the baseline (accented capitals) and below it, in em. */
export const ASCENT = 0.93;
export const DESCENT = 0.22;
export const LINE_HEIGHT = 1.18;
const SAFETY = 1.04;

const EXTRA_BOLD: Record<string, number> = WIDTHS.bold.extra;
const EXTRA_REGULAR: Record<string, number> = WIDTHS.regular.extra;

function charWidth(ch: string, bold: boolean): number {
  const t = bold ? WIDTHS.bold : WIDTHS.regular;
  const c = ch.codePointAt(0) ?? 0;
  if (c >= 32 && c <= 126) return t.ascii[c - 32];
  if (c >= 160 && c <= 255) return t.latin1[c - 160];
  const e = (bold ? EXTRA_BOLD : EXTRA_REGULAR)[ch];
  return e ?? 1000;
}

/** Estimated width in em. */
export function textWidthEm(s: string, bold: boolean): number {
  let w = 0;
  for (const ch of s) w += charWidth(ch, bold);
  return (w / 1000) * SAFETY;
}

export interface FittedText {
  size: number;
  lines: string[];
  /** Estimated width of each line in mm. */
  widths: number[];
}

/** Break opportunities: after spaces and after hyphens. */
function tokens(s: string): string[] {
  return s.match(/[^\s-]*-+|[^\s-]+\s*|\s+/g)?.filter((t) => t !== '') ?? [];
}

function wrap(s: string, size: number, maxWidth: number, bold: boolean): string[] | null {
  const lines: string[] = [];
  let line = '';
  for (const tok of tokens(s)) {
    const candidate = line + tok;
    if (textWidthEm(candidate.trimEnd(), bold) * size <= maxWidth) {
      line = candidate;
      continue;
    }
    if (line.trim() !== '') lines.push(line.trimEnd());
    line = tok.trimStart();
    if (textWidthEm(line.trimEnd(), bold) * size > maxWidth) return null;
  }
  if (line.trim() !== '') lines.push(line.trimEnd());
  return lines;
}

/**
 * Finds the largest font size between maxSize and minSize (step 0.1 mm) at which the text fits into maxWidth
 * with at most maxLines lines. Returns null if it does not fit even at minSize.
 */
export function fitText(
  text: string,
  o: { maxWidth: number; maxSize: number; minSize: number; maxLines: number; bold: boolean; fewestLines?: boolean },
): FittedText | null {
  const t = text.trim().replace(/\s+/g, ' ');
  if (!t) return null;
  // With fewestLines, a single line (even if smaller) wins over two lines; used for the code.
  const limits = o.fewestLines ? Array.from({ length: o.maxLines }, (_, i) => i + 1) : [o.maxLines];
  for (const maxLines of limits) {
    for (let size = o.maxSize; size >= o.minSize - 1e-9; size = Math.round((size - 0.1) * 10) / 10) {
      const lines = wrap(t, size, o.maxWidth, o.bold);
      if (lines && lines.length <= maxLines) {
        return { size, lines, widths: lines.map((l) => textWidthEm(l, o.bold) * size) };
      }
    }
  }
  return null;
}

/** Height of a block of lines in mm (from top of the first line to the bottom of the last). */
export function blockHeight(size: number, lines: number): number {
  return size * (ASCENT + DESCENT) + (lines - 1) * size * LINE_HEIGHT;
}
