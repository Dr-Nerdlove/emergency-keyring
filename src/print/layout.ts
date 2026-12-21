// Print templates, laid out in millimetres. The result is a list of simple shapes that is drawn as SVG and
// can be checked in tests: nothing may run over the edge, texts that do not fit are reported and left out,
// and a QR code is never printed with modules smaller than 0.33 mm.

import { MODULE_MM_MIN, MODULE_MM_STANDARD, QUIET_ZONE, chooseModuleMm, qrWidthMm, type QrMatrix } from '../core/qr';
import { ASCENT, DESCENT, LINE_HEIGHT, blockHeight, fitText, type FittedText } from './text';

export type TemplateId = 'photo' | 'round' | 'card';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export type Shape =
  | { t: 'rect'; x: number; y: number; w: number; h: number; fill: string }
  | { t: 'path'; d: string; stroke: string; sw: number; box: Box }
  | { t: 'dot'; cx: number; cy: number; r: number }
  | { t: 'text'; x: number; y: number; text: string; size: number; bold: boolean; anchor: 'start' | 'middle'; width: number; fill: string }
  | { t: 'qr'; x: number; y: number; moduleMm: number; matrix: QrMatrix };

export interface Piece {
  name: 'Vorderseite' | 'Rückseite';
  w: number;
  h: number;
  /** 'rect' with corner radius rx, or 'circle' (w = h = diameter). */
  outline: 'rect' | 'circle';
  rx: number;
  shapes: Shape[];
}

export interface TemplateResult {
  id: TemplateId;
  title: string;
  front: Piece;
  back: Piece;
  /** Problems that block printing. */
  errors: string[];
  /** Hints shown with the template. */
  warnings: string[];
  qr: { moduleMm: number; widthMm: number; size: number } | null;
}

export interface PrintContent {
  /** Formatted code "XXXX-XXXX-XXXX". */
  code: string;
  keywords: string[];
  printDirective: boolean;
  /** Phone number to print, or "". */
  phone: string;
  /** QR code of the QR link (null if there is none). */
  qr: QrMatrix | null;
}

export interface TemplateOptions {
  photoW: number;
  photoH: number;
}

export const PHOTO_DEFAULT = { w: 35, h: 50 };
export const PHOTO_MIN = { w: 30, h: 45 };
export const PHOTO_MAX = { w: 70, h: 100 };
export const ROUND_D = 30;
export const CARD = { w: 85.6, h: 54, rx: 3.18 };
/** Largest module size on the card (bigger modules scan more reliably). */
export const CARD_MODULE_MAX = 0.6;

export const TEMPLATE_TITLES: Record<TemplateId, string> = {
  photo: 'Foto-Anhänger zum Selbstbefüllen',
  round: 'Kleiner NFC-Anhänger, 30 mm rund',
  card: 'Karte 85,6 × 54 mm',
};

const BLACK = '#000';
const WHITE = '#fff';

// ---- helpers ----

interface TextBlock {
  kind: 'text';
  text: string;
  bold: boolean;
  maxSize: number;
  minSize: number;
  maxLines: number;
  fewestLines?: boolean;
  /** Space after the block in mm. */
  gap?: number;
  /** Description for error messages. */
  what: string;
}

interface SymbolBlock {
  kind: 'symbol';
  h: number;
  gap?: number;
}

type Block = TextBlock | SymbolBlock;

function addText(shapes: Shape[], f: FittedText, x: number, top: number, anchor: 'start' | 'middle', bold: boolean, fill = BLACK): number {
  f.lines.forEach((line, i) => {
    shapes.push({ t: 'text', x, y: top + ASCENT * f.size + i * LINE_HEIGHT * f.size, text: line, size: f.size, bold, anchor, width: f.widths[i], fill });
  });
  return blockHeight(f.size, f.lines.length);
}

/** Three arcs and a dot: "hold your phone here". Deliberately not the official NFC logo. */
function waveSymbol(shapes: Shape[], cx: number, cy: number, h: number): number {
  const sw = h * 0.1;
  const radii = [0.28, 0.48, 0.68].map((k) => k * h);
  const rMax = radii[2];
  const a = (42 * Math.PI) / 180;
  const width = rMax * Math.cos(0) + h * 0.12 + sw;
  const x0 = cx - width / 2 + h * 0.1;
  shapes.push({ t: 'dot', cx: x0, cy, r: h * 0.1 });
  for (const r of radii) {
    const dx = r * Math.cos(a);
    const dy = r * Math.sin(a);
    const d = `M${(x0 + dx).toFixed(3)} ${(cy - dy).toFixed(3)}A${r.toFixed(3)} ${r.toFixed(3)} 0 0 1 ${(x0 + dx).toFixed(3)} ${(cy + dy).toFixed(3)}`;
    shapes.push({ t: 'path', d, stroke: BLACK, sw, box: { x: x0 + dx - sw, y: cy - dy - sw, w: r - dx + 2 * sw, h: 2 * dy + 2 * sw } });
  }
  return width;
}

/**
 * Stacks blocks vertically in a rectangle, centred. Font sizes shrink together until everything fits.
 * Blocks that do not fit the width even at their smallest size are reported and left out.
 */
function stackRect(blocks: Block[], region: Box, errors: string[]): Shape[] {
  const usable = blocks.filter((b) => {
    if (b.kind !== 'text') return true;
    const ok = fitText(b.text, { maxWidth: region.w, maxSize: b.minSize, minSize: b.minSize, maxLines: b.maxLines, bold: b.bold });
    if (!ok) errors.push(`${b.what} ist zu lang für diese Vorlage. Bitte kürzen.`);
    return ok !== null;
  });
  if (!usable.length) return [];
  for (let scale = 1; scale >= 0.3; scale = Math.round((scale - 0.05) * 100) / 100) {
    const fitted = usable.map((b) =>
      b.kind === 'text'
        ? fitText(b.text, {
            maxWidth: region.w,
            maxSize: Math.max(b.minSize, Math.round(b.maxSize * scale * 10) / 10),
            minSize: b.minSize,
            maxLines: b.maxLines,
            bold: b.bold,
            fewestLines: b.fewestLines,
          })
        : null,
    );
    const heights = usable.map((b, i) => (b.kind === 'text' ? blockHeight(fitted[i]!.size, fitted[i]!.lines.length) : b.h));
    const gaps = usable.slice(0, -1).reduce((s, b) => s + (b.gap ?? 0), 0);
    const total = heights.reduce((s, x) => s + x, 0) + gaps;
    if (total > region.h + 1e-9) continue;
    const extra = (region.h - total) / (usable.length + 1);
    const shapes: Shape[] = [];
    let y = region.y + extra;
    usable.forEach((b, i) => {
      if (b.kind === 'text') addText(shapes, fitted[i]!, region.x + region.w / 2, y, 'middle', b.bold);
      else waveSymbol(shapes, region.x + region.w / 2, y + b.h / 2, b.h);
      y += heights[i] + (b.gap ?? 0) + extra;
    });
    return shapes;
  }
  errors.push('Zu viel Text für diese Vorlage. Bitte weniger Stichworte wählen oder die Karte verwenden.');
  return [];
}

function frontBlocks(c: PrintContent, s: { kw: [number, number]; dir: [number, number]; phLabel: [number, number]; ph: [number, number] }): Block[] {
  const b: Block[] = [];
  c.keywords.forEach((k, i) => {
    if (k.trim()) b.push({ kind: 'text', text: k, bold: true, maxSize: s.kw[0], minSize: s.kw[1], maxLines: 2, gap: 1, what: `Stichwort ${i + 1}` });
  });
  if (c.printDirective) b.push({ kind: 'text', text: 'Patientenverfügung vorhanden', bold: true, maxSize: s.dir[0], minSize: s.dir[1], maxLines: 2, gap: 1, what: 'Der Hinweis zur Patientenverfügung' });
  if (c.phone) {
    b.push({ kind: 'text', text: 'Notfallkontakt:', bold: false, maxSize: s.phLabel[0], minSize: s.phLabel[1], maxLines: 1, gap: 0.3, what: 'Die Beschriftung' });
    b.push({ kind: 'text', text: c.phone, bold: true, maxSize: s.ph[0], minSize: s.ph[1], maxLines: 1, what: 'Die Telefonnummer' });
  }
  return b;
}

function fitOrError(text: string, o: Parameters<typeof fitText>[1], what: string, errors: string[]): FittedText | null {
  const f = fitText(text, o);
  if (!f) errors.push(`${what} passt nicht auf diese Vorlage.`);
  return f;
}

function qrMissing(c: PrintContent, errors: string[]): boolean {
  if (!c.qr) {
    errors.push('Es gibt keinen QR-Code für diese Vorlage.');
    return true;
  }
  return false;
}

// ---- templates ----

function photo(c: PrintContent, opt: TemplateOptions): TemplateResult {
  const W = opt.photoW;
  const H = opt.photoH;
  const errors: string[] = [];
  const warnings: string[] = [];
  const m = 1.5;

  // Front
  const fs: Shape[] = [];
  const band = Math.min(9, Math.max(6, H * 0.15));
  fs.push({ t: 'rect', x: 0, y: 0, w: W, h: band, fill: BLACK });
  const title = fitOrError('NOTFALL-INFO', { maxWidth: W - 2 * m, maxSize: band * 0.55, minSize: 2.4, maxLines: 1, bold: true }, 'Die Überschrift', errors);
  if (title) addText(fs, title, W / 2, (band - blockHeight(title.size, 1)) / 2, 'middle', true, WHITE);
  const footText = fitOrError('Handy hier anhalten', { maxWidth: W - 2 * m, maxSize: 2.8, minSize: 2.1, maxLines: 2, bold: true }, 'Der Hinweis „Handy hier anhalten“', errors);
  const symH = 4.5;
  const footTextH = footText ? blockHeight(footText.size, footText.lines.length) : 0;
  const footTop = H - m - footTextH - 0.8 - symH;
  waveSymbol(fs, W / 2, footTop + symH / 2, symH);
  if (footText) addText(fs, footText, W / 2, footTop + symH + 0.8, 'middle', true);
  fs.push(
    ...stackRect(
      frontBlocks(c, { kw: [4.8, 2.8], dir: [3.0, 2.2], phLabel: [2.4, 2.0], ph: [3.8, 2.4] }),
      { x: m, y: band + 1.2, w: W - 2 * m, h: footTop - 1.0 - band - 1.2 },
      errors,
    ),
  );

  // Back
  const bs: Shape[] = [];
  let y = m;
  const label = fitOrError('Code', { maxWidth: W - 2 * m, maxSize: 2.4, minSize: 2.0, maxLines: 1, bold: false }, 'Die Beschriftung', errors);
  if (label) y += addText(bs, label, W / 2, y, 'middle', false) + 0.4;
  const codeReserve = Math.max(blockHeight(3.8, 1), blockHeight(2.4, 2));
  const code = fitOrError(c.code, { maxWidth: W - 2 * m, maxSize: 3.8, minSize: 2.4, maxLines: 2, bold: true, fewestLines: true }, 'Der Code', errors);
  if (code) addText(bs, code, W / 2, y + (codeReserve - blockHeight(code.size, code.lines.length)) / 2, 'middle', true);
  y += codeReserve + 1.0;
  const cap = fitOrError('Chip nicht lesbar? Hier scannen', { maxWidth: W - 2 * m, maxSize: 2.6, minSize: 2.1, maxLines: 2, bold: true }, 'Der Hinweis zum QR-Code', errors);
  if (cap) y += addText(bs, cap, W / 2, y, 'middle', true) + 0.3;
  let qr: TemplateResult['qr'] = null;
  if (!qrMissing(c, errors)) {
    const qm = c.qr!;
    const avail = Math.min(W - 1.6, H - 0.8 - y);
    const mm = chooseModuleMm(qm.size, avail, true);
    if (mm === null) {
      errors.push(
        `Der QR-Code passt nicht auf die Rückseite: Er bräuchte mindestens ${fmt(qrWidthMm(qm.size, MODULE_MM_MIN))} mm, Platz ist für ${fmt(avail)} mm. ` +
          'Bitte weniger Häkchen „Auch im QR-Code“ setzen oder die Karte als Reserve verwenden.',
      );
    } else {
      const wq = qrWidthMm(qm.size, mm);
      bs.push({ t: 'qr', x: (W - wq) / 2, y: y + (H - 0.8 - y - wq) / 2, moduleMm: mm, matrix: qm });
      qr = { moduleMm: mm, widthMm: wq, size: qm.size };
      if (mm < MODULE_MM_STANDARD) warnings.push(`Der QR-Code ist verkleinert (${fmt(mm, 2)} mm je Modul). Bitte mit hoher Druckqualität drucken.`);
    }
  }
  return {
    id: 'photo',
    title: `${TEMPLATE_TITLES.photo}, ${fmt(W)} × ${fmt(H)} mm`,
    front: { name: 'Vorderseite', w: W, h: H, outline: 'rect', rx: 0, shapes: fs },
    back: { name: 'Rückseite', w: W, h: H, outline: 'rect', rx: 0, shapes: bs },
    errors,
    warnings,
    qr,
  };
}

/** Narrowest chord width of the safe circle between two heights. */
function chord(cy: number, rs: number, top: number, bottom: number): number {
  const d = Math.max(Math.abs(top - cy), Math.abs(bottom - cy));
  return d >= rs ? 0 : 2 * Math.sqrt(rs * rs - d * d);
}

/** Stack of single-line texts and symbols centred in a circle; each text shrinks to its chord. */
function stackCircle(blocks: Block[], D: number, errors: string[]): Shape[] {
  const r = D / 2;
  const rs = r - 1.3;
  const heights = blocks.map((b) => (b.kind === 'text' ? blockHeight(b.maxSize, 1) : b.h));
  const total = heights.reduce((s, x) => s + x, 0) + blocks.slice(0, -1).reduce((s, b) => s + (b.gap ?? 0), 0);
  let y = r - total / 2;
  const shapes: Shape[] = [];
  blocks.forEach((b, i) => {
    if (b.kind === 'symbol') {
      const w = b.h * 0.95;
      if (chord(r, rs, y, y + b.h) >= w) waveSymbol(shapes, r, y + b.h / 2, b.h);
    } else {
      const avail = chord(r, rs, y, y + heights[i]);
      const f = fitText(b.text, { maxWidth: avail, maxSize: b.maxSize, minSize: b.minSize, maxLines: 1, bold: b.bold });
      if (!f) errors.push(`${b.what} passt nicht auf den runden Anhänger. Bitte kürzen.`);
      else addText(shapes, f, r, y + (heights[i] - blockHeight(f.size, 1)) / 2, 'middle', b.bold);
    }
    y += heights[i] + (b.gap ?? 0);
  });
  return shapes;
}

function round(c: PrintContent): TemplateResult {
  const D = ROUND_D;
  const errors: string[] = [];
  const front = stackCircle(
    [
      { kind: 'text', text: 'NOTFALL', bold: true, maxSize: 4.4, minSize: 3.0, maxLines: 1, gap: 0.8, what: 'Die Überschrift' },
      { kind: 'text', text: 'Patientenverfügung', bold: true, maxSize: 2.6, minSize: 2.0, maxLines: 1, gap: 0.8, what: 'Der Text' },
      { kind: 'symbol', h: 3.2, gap: 0.6 },
      { kind: 'text', text: 'Handy hier', bold: true, maxSize: 2.4, minSize: 2.0, maxLines: 1, gap: 0.15, what: 'Der Text' },
      { kind: 'text', text: 'anhalten', bold: true, maxSize: 2.4, minSize: 2.0, maxLines: 1, what: 'Der Text' },
    ],
    D,
    errors,
  );
  const groups = c.code.split('-');
  const backBlocks: Block[] = [{ kind: 'text', text: 'Code', bold: false, maxSize: 2.3, minSize: 2.0, maxLines: 1, gap: 0.4, what: 'Die Beschriftung' }];
  const codeSize = c.phone ? 3.2 : 3.8;
  groups.forEach((g, i) => backBlocks.push({ kind: 'text', text: g, bold: true, maxSize: codeSize, minSize: 2.4, maxLines: 1, gap: i === groups.length - 1 ? 1.0 : 0.15, what: 'Der Code' }));
  if (c.phone) {
    backBlocks.push({ kind: 'text', text: 'Notfallkontakt', bold: false, maxSize: 2.2, minSize: 1.9, maxLines: 1, gap: 0.2, what: 'Die Beschriftung' });
    backBlocks.push({ kind: 'text', text: c.phone, bold: true, maxSize: 2.8, minSize: 2.1, maxLines: 1, what: 'Die Telefonnummer' });
  }
  const back = stackCircle(backBlocks, D, errors);
  return {
    id: 'round',
    title: TEMPLATE_TITLES.round,
    front: { name: 'Vorderseite', w: D, h: D, outline: 'circle', rx: 0, shapes: front },
    back: { name: 'Rückseite', w: D, h: D, outline: 'circle', rx: 0, shapes: back },
    errors,
    warnings: [
      'Dieser Anhänger hat keinen QR-Code. Ist der Chip defekt, ist auch die Patientenverfügung nicht abrufbar. Bitte zusätzlich die Karte für den Geldbeutel drucken.',
    ],
    qr: null,
  };
}

function card(c: PrintContent): TemplateResult {
  const { w: W, h: H, rx } = CARD;
  const errors: string[] = [];
  const m = 3;

  // Front
  const fs: Shape[] = [];
  const band = 11;
  fs.push({ t: 'rect', x: 0, y: 0, w: W, h: band, fill: BLACK });
  const title = fitOrError('NOTFALL-INFO', { maxWidth: W - 2 * m, maxSize: 6.5, minSize: 3, maxLines: 1, bold: true }, 'Die Überschrift', errors);
  if (title) addText(fs, title, W / 2, (band - blockHeight(title.size, 1)) / 2, 'middle', true, WHITE);
  const symH = 6;
  const foot = fitOrError('Handy hier anhalten', { maxWidth: W - 2 * m - symH - 2, maxSize: 4, minSize: 2.8, maxLines: 1, bold: true }, 'Der Hinweis „Handy hier anhalten“', errors);
  const footH = Math.max(symH, foot ? blockHeight(foot.size, 1) : 0);
  const footTop = H - m - footH;
  if (foot) {
    const groupW = symH * 0.95 + 2 + foot.widths[0];
    const x0 = (W - groupW) / 2;
    waveSymbol(fs, x0 + (symH * 0.95) / 2, footTop + footH / 2, symH);
    addText(fs, foot, x0 + symH * 0.95 + 2, footTop + (footH - blockHeight(foot.size, 1)) / 2, 'start', true);
  }
  fs.push(...stackRect(frontBlocks(c, { kw: [7, 3.5], dir: [4.4, 3], phLabel: [3, 2.4], ph: [5.5, 3.2] }), { x: m, y: band + 1.5, w: W - 2 * m, h: footTop - 1.5 - band - 1.5 }, errors));

  // Back
  const bs: Shape[] = [];
  let qr: TemplateResult['qr'] = null;
  let left = W - 2 * m;
  if (!qrMissing(c, errors)) {
    const qm = c.qr!;
    const avail = H - 4;
    const fit = Math.floor((avail / (qm.size + 2 * QUIET_ZONE)) * 100) / 100;
    if (fit < MODULE_MM_STANDARD) {
      errors.push(
        `Der QR-Code passt nicht auf die Karte: Bei 0,4 mm je Modul bräuchte er ${fmt(qrWidthMm(qm.size, MODULE_MM_STANDARD))} mm, Platz ist für ${fmt(avail)} mm. Bitte weniger Häkchen „Auch im QR-Code“ setzen.`,
      );
    } else {
      const mm = Math.min(CARD_MODULE_MAX, fit);
      const wq = qrWidthMm(qm.size, mm);
      bs.push({ t: 'qr', x: W - 2 - wq, y: (H - wq) / 2, moduleMm: mm, matrix: qm });
      qr = { moduleMm: mm, widthMm: wq, size: qm.size };
      left = W - 2 - wq - 2 - m;
    }
  }
  bs.push(
    ...stackRect(
      [
        { kind: 'text', text: 'Code', bold: false, maxSize: 3.2, minSize: 2.4, maxLines: 1, gap: 0.5, what: 'Die Beschriftung' },
        { kind: 'text', text: c.code, bold: true, maxSize: 5, minSize: 2.6, maxLines: 3, fewestLines: true, gap: 3, what: 'Der Code' },
        { kind: 'text', text: 'Scannen für Notfallinfos', bold: true, maxSize: 3.8, minSize: 2.6, maxLines: 3, what: 'Der Hinweis zum QR-Code' },
      ],
      { x: m, y: m, w: left, h: H - 2 * m },
      errors,
    ),
  );
  return {
    id: 'card',
    title: TEMPLATE_TITLES.card,
    front: { name: 'Vorderseite', w: W, h: H, outline: 'rect', rx, shapes: fs },
    back: { name: 'Rückseite', w: W, h: H, outline: 'rect', rx, shapes: bs },
    errors,
    warnings: [],
    qr,
  };
}

export function layoutTemplate(id: TemplateId, c: PrintContent, opt: TemplateOptions = { photoW: PHOTO_DEFAULT.w, photoH: PHOTO_DEFAULT.h }): TemplateResult {
  if (id === 'photo') return photo(c, opt);
  if (id === 'round') return round(c);
  return card(c);
}

export function fmt(n: number, digits = 1): string {
  return n.toFixed(digits).replace('.', ',');
}

// ---- checks (used by tests and as a last safety net before printing) ----

export function shapeBox(s: Shape): Box {
  switch (s.t) {
    case 'rect':
      return { x: s.x, y: s.y, w: s.w, h: s.h };
    case 'path':
      return s.box;
    case 'dot':
      return { x: s.cx - s.r, y: s.cy - s.r, w: 2 * s.r, h: 2 * s.r };
    case 'text': {
      const x = s.anchor === 'middle' ? s.x - s.width / 2 : s.x;
      return { x, y: s.y - ASCENT * s.size, w: s.width, h: (ASCENT + DESCENT) * s.size };
    }
    case 'qr': {
      const w = qrWidthMm(s.matrix.size, s.moduleMm);
      return { x: s.x, y: s.y, w, h: w };
    }
  }
}

/** Shapes that run over the edge of the piece (for round pieces: outside the circle). */
export function overflowingShapes(p: Piece): Shape[] {
  const eps = 1e-6;
  return p.shapes.filter((s) => {
    const b = shapeBox(s);
    if (b.x < -eps || b.y < -eps || b.x + b.w > p.w + eps || b.y + b.h > p.h + eps) return true;
    if (p.outline === 'circle' && s.t !== 'rect') {
      const r = p.w / 2;
      return [
        [b.x, b.y],
        [b.x + b.w, b.y],
        [b.x, b.y + b.h],
        [b.x + b.w, b.y + b.h],
      ].some(([x, y]) => Math.hypot(x - r, y - r) > r + eps);
    }
    return false;
  });
}
