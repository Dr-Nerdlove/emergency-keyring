// Printing: puts a single sheet into the print area so only that sheet is printed, in original size.

import { byId, clear } from '../ui/dom';

let cleanup: (() => void) | null = null;

/** Prepares the print area with the given node (separate from window.print so tests can check it). */
export function preparePrint(node: Element, kind: 'sheet' | 'backup'): void {
  const area = byId('print-area');
  clear(area);
  area.appendChild(node);
  document.body.classList.add('printing', `printing-${kind}`);
  cleanup = () => {
    document.body.classList.remove('printing', 'printing-sheet', 'printing-backup');
    clear(area);
  };
}

export function printNow(node: Element, kind: 'sheet' | 'backup'): void {
  preparePrint(node, kind);
  window.addEventListener('afterprint', () => cleanup?.(), { once: true });
  window.print();
}

/** Offers a text file for download without any network request. */
export function download(filename: string, mime: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
