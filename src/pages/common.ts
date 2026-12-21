// Things every page needs.

import { h } from '../ui/dom';

/** True if the browser has everything the page needs. */
export function browserSupported(): boolean {
  try {
    return (
      typeof globalThis.crypto?.subtle?.deriveBits === 'function' &&
      typeof crypto.getRandomValues === 'function' &&
      typeof TextEncoder === 'function' &&
      typeof TextDecoder === 'function' &&
      typeof BigInt === 'function'
    );
  } catch {
    return false;
  }
}

export function errorBox(title: string, ...text: string[]): HTMLElement {
  return h('div', { class: 'card error', role: 'alert' }, h('h2', null, title), ...text.map((t) => h('p', null, t)));
}

export function oldBrowserBox(): HTMLElement {
  return errorBox(
    'Browser zu alt',
    'Dieser Browser kann die Angaben nicht entschlüsseln. Bitte einen aktuellen Browser verwenden, zum Beispiel ein aktuelles Chrome, Firefox oder Safari.',
    'Hinweis: Die Seite muss über https geöffnet werden.',
  );
}
