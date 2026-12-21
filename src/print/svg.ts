// Draws a template as an SVG sheet in original size (millimetres): front and back with cut marks, a 50 mm
// test line and the printing hint. Elements are created with the DOM, text only via textContent.

import { qrPathData, qrWidthMm, QUIET_ZONE } from '../core/qr';
import type { Piece, Shape, TemplateResult } from './layout';
import { FONT_FAMILY } from './text';

const NS = 'http://www.w3.org/2000/svg';
export const SHEET = { w: 190, h: 277 };

function el(doc: Document, tag: string, attrs: Record<string, string | number>, text?: string): SVGElement {
  const e = doc.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, typeof v === 'number' ? String(+v.toFixed(3)) : v);
  if (text !== undefined) e.textContent = text;
  return e;
}

function textEl(doc: Document, x: number, y: number, size: number, text: string, opts: { bold?: boolean; anchor?: string; fill?: string; width?: number } = {}): SVGElement {
  const attrs: Record<string, string | number> = {
    x,
    y,
    'font-size': size,
    'font-family': FONT_FAMILY,
    'font-weight': opts.bold ? 'bold' : 'normal',
    'text-anchor': opts.anchor ?? 'start',
    fill: opts.fill ?? '#000',
  };
  if (opts.width !== undefined) {
    attrs.textLength = opts.width;
    attrs.lengthAdjust = 'spacingAndGlyphs';
  }
  return el(doc, 'text', attrs, text);
}

function drawShape(doc: Document, s: Shape): SVGElement {
  switch (s.t) {
    case 'rect':
      return el(doc, 'rect', { x: s.x, y: s.y, width: s.w, height: s.h, fill: s.fill });
    case 'dot':
      return el(doc, 'circle', { cx: s.cx, cy: s.cy, r: s.r, fill: '#000' });
    case 'path':
      return el(doc, 'path', { d: s.d, fill: 'none', stroke: s.stroke, 'stroke-width': s.sw, 'stroke-linecap': 'round' });
    case 'text':
      return textEl(doc, s.x, s.y, s.size, s.text, { bold: s.bold, anchor: s.anchor, fill: s.fill, width: s.width });
    case 'qr': {
      const g = el(doc, 'g', {
        class: 'qr',
        transform: `translate(${+s.x.toFixed(3)} ${+s.y.toFixed(3)}) scale(${s.moduleMm})`,
        'data-module-mm': s.moduleMm,
        'data-width-mm': +qrWidthMm(s.matrix.size, s.moduleMm).toFixed(3),
      });
      const n = s.matrix.size + 2 * QUIET_ZONE;
      g.appendChild(el(doc, 'rect', { x: 0, y: 0, width: n, height: n, fill: '#fff' }));
      g.appendChild(el(doc, 'path', { d: qrPathData(s.matrix), fill: '#000', 'shape-rendering': 'crispEdges' }));
      return g;
    }
  }
}

/** Draws one piece (front or back) at its own origin. */
export function drawPiece(doc: Document, p: Piece): SVGElement {
  const g = el(doc, 'g', { class: 'piece' });
  // Clip to the cut outline as a last safety net; the layout already keeps everything inside.
  const clipId = 'clip-' + Math.random().toString(36).slice(2, 10);
  const clip = el(doc, 'clipPath', { id: clipId });
  clip.appendChild(p.outline === 'circle' ? el(doc, 'circle', { cx: p.w / 2, cy: p.h / 2, r: p.w / 2 }) : el(doc, 'rect', { x: 0, y: 0, width: p.w, height: p.h, rx: p.rx }));
  g.appendChild(clip);
  const content = el(doc, 'g', { 'clip-path': `url(#${clipId})` });
  content.appendChild(
    p.outline === 'circle' ? el(doc, 'circle', { cx: p.w / 2, cy: p.h / 2, r: p.w / 2, fill: '#fff' }) : el(doc, 'rect', { x: 0, y: 0, width: p.w, height: p.h, rx: p.rx, fill: '#fff' }),
  );
  for (const s of p.shapes) content.appendChild(drawShape(doc, s));
  g.appendChild(content);
  // Thin grey cut line
  g.appendChild(
    p.outline === 'circle'
      ? el(doc, 'circle', { class: 'cut-line', cx: p.w / 2, cy: p.h / 2, r: p.w / 2, fill: 'none', stroke: '#888', 'stroke-width': 0.1 })
      : el(doc, 'rect', { class: 'cut-line', x: 0, y: 0, width: p.w, height: p.h, rx: p.rx, fill: 'none', stroke: '#888', 'stroke-width': 0.1 }),
  );
  return g;
}

function cropMarks(doc: Document, x: number, y: number, w: number, h: number): SVGElement {
  const g = el(doc, 'g', { class: 'crop-marks', stroke: '#000', 'stroke-width': 0.15 });
  const off = 1.5;
  const len = 4;
  for (const [cx, sx] of [
    [x, -1],
    [x + w, 1],
  ]) {
    for (const [cy, sy] of [
      [y, -1],
      [y + h, 1],
    ]) {
      g.appendChild(el(doc, 'line', { x1: cx + sx * off, y1: cy, x2: cx + sx * (off + len), y2: cy }));
      g.appendChild(el(doc, 'line', { x1: cx, y1: cy + sy * off, x2: cx, y2: cy + sy * (off + len) }));
    }
  }
  return g;
}

/** Positions of front and back on the sheet. */
export function sheetPositions(t: TemplateResult): { front: { x: number; y: number }; back: { x: number; y: number } } {
  const w = t.front.w;
  const h = t.front.h;
  const top = 40;
  if (2 * w + 25 <= SHEET.w - 20) {
    const x0 = (SHEET.w - (2 * w + 25)) / 2;
    return { front: { x: x0, y: top }, back: { x: x0 + w + 25, y: top } };
  }
  const x0 = (SHEET.w - w) / 2;
  return { front: { x: x0, y: top }, back: { x: x0, y: top + h + 22 } };
}

export function renderSheet(doc: Document, t: TemplateResult): SVGSVGElement {
  const svg = el(doc, 'svg', {
    xmlns: NS,
    width: `${SHEET.w}mm`,
    height: `${SHEET.h}mm`,
    viewBox: `0 0 ${SHEET.w} ${SHEET.h}`,
    class: 'sheet',
    role: 'img',
    'aria-label': `Druckvorlage ${t.title}`,
  }) as SVGSVGElement;
  svg.appendChild(el(doc, 'rect', { x: 0, y: 0, width: SHEET.w, height: SHEET.h, fill: '#fff' }));
  svg.appendChild(textEl(doc, 10, 12, 5, t.title, { bold: true }));
  svg.appendChild(textEl(doc, 10, 19, 3.4, 'Mit 100 % drucken, nicht „an Seite anpassen“. Danach die Prüflinie unten nachmessen.'));
  svg.appendChild(textEl(doc, 10, 24.5, 3.4, 'Diesen Aufdruck kann jeder lesen, der den Anhänger sieht.'));
  const pos = sheetPositions(t);
  for (const [piece, p] of [
    [t.front, pos.front],
    [t.back, pos.back],
  ] as const) {
    svg.appendChild(textEl(doc, p.x, p.y - 7.5, 3.4, piece.name, { bold: true }));
    const g = el(doc, 'g', { transform: `translate(${+p.x.toFixed(3)} ${+p.y.toFixed(3)})`, 'data-piece': piece.name });
    g.appendChild(drawPiece(doc, piece));
    svg.appendChild(g);
    svg.appendChild(cropMarks(doc, p.x, p.y, piece.w, piece.h));
  }
  // 50 mm test line
  const ly = SHEET.h - 22;
  const line = el(doc, 'g', { class: 'test-line', stroke: '#000', 'stroke-width': 0.3 });
  line.appendChild(el(doc, 'line', { x1: 10, y1: ly, x2: 60, y2: ly }));
  line.appendChild(el(doc, 'line', { x1: 10, y1: ly - 3, x2: 10, y2: ly + 3 }));
  line.appendChild(el(doc, 'line', { x1: 60, y1: ly - 3, x2: 60, y2: ly + 3 }));
  svg.appendChild(line);
  svg.appendChild(textEl(doc, 65, ly + 1.2, 3.4, 'Prüflinie: genau 50 mm', { bold: true }));
  svg.appendChild(textEl(doc, 10, ly + 9, 3.2, 'Mit 100 % drucken, nicht „an Seite anpassen“. Ist die Linie nicht 50 mm lang, stimmt die Größe nicht.'));
  return svg;
}

export function svgToString(svg: SVGSVGElement): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(svg);
}
