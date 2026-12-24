// Start page and paramedic view.

import { FormatError } from '../core/bytes';
import { CodeFormatError, WrongCodeError, parseCode } from '../core/crypto';
import type { Items } from '../core/model';
import { openSecret, parseLinkFragment, type ParsedRecord } from '../core/record';
import { byId, clear, h } from '../ui/dom';
import { renderEmergency } from '../ui/render';
import { browserSupported, errorBox, oldBrowserBox } from './common';

const intro = byId('intro');
const view = byId('view');
const endButton = byId<HTMLButtonElement>('end-view');
const helpLink = byId('help-link');

/** The header shows "Ansicht beenden" while a tag is open (nothing else to distract), otherwise the help. */
function tagOpen(open: boolean): void {
  endButton.hidden = !open;
  helpLink.hidden = open;
}

let current: { rec: ParsedRecord; secret: Items | null } | null = null;

function show(...nodes: HTMLElement[]): void {
  clear(view);
  for (const n of nodes) view.appendChild(n);
}

function codeForm(rec: ParsedRecord): HTMLElement {
  const input = h('input', {
    id: 'code-input',
    type: 'text',
    autocomplete: 'off',
    autocapitalize: 'characters',
    spellcheck: 'false',
    inputmode: 'text',
    maxlength: '30',
    'aria-describedby': 'code-help code-status',
  });
  const status = h('p', { id: 'code-status', class: 'status', role: 'status', 'aria-live': 'polite' });
  const button = h('button', { type: 'submit', class: 'button button-primary' }, 'Geschützte Angaben anzeigen');
  const form = h(
    'form',
    { class: 'card code-form', novalidate: true },
    h('h2', null, 'Weitere Angaben sind geschützt'),
    h('label', { for: 'code-input' }, 'Code vom Anhänger eingeben'),
    h('p', { id: 'code-help', class: 'help' }, 'Der Code steht auf dem Anhänger (Rückseite), z. B. ABCD-EFGH-JKMN. Groß- und Kleinschreibung, Leerzeichen und Bindestriche sind egal.'),
    input,
    button,
    status,
  );
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    let code: string;
    try {
      code = parseCode(input.value);
    } catch (err) {
      status.textContent = err instanceof CodeFormatError ? err.message : 'Der Code ist ungültig.';
      status.className = 'status status-error';
      input.focus();
      return;
    }
    button.disabled = true;
    status.className = 'status';
    status.textContent = 'Code wird geprüft …';
    try {
      const p = await openSecret(rec, code);
      current = { rec, secret: p.items };
      renderCurrent();
      byId('view').querySelector<HTMLElement>('.unlocked')?.focus();
    } catch (err) {
      button.disabled = false;
      status.className = 'status status-error';
      status.textContent =
        err instanceof WrongCodeError
          ? 'Der Code passt nicht. Bitte noch einmal genau vom Anhänger abschreiben.'
          : 'Die geschützten Angaben sind beschädigt und können nicht angezeigt werden.';
      input.select();
    }
  });
  return form;
}

function renderCurrent(): void {
  if (!current) return;
  const { rec, secret } = current;
  const items: Items = { ...rec.open, ...(secret ?? {}) };
  const locked = rec.hasSecretItems && secret === null;
  const el = renderEmergency({ kind: rec.kind, incomplete: rec.incomplete, stand: rec.stand, items, locked }, { codeSlot: locked ? codeForm(rec) : null });
  const parts: HTMLElement[] = [];
  if (secret !== null && rec.hasSecretItems) {
    parts.push(h('p', { class: 'notice notice-ok unlocked', tabindex: '-1' }, 'Code richtig: Alle Angaben werden angezeigt.'));
  }
  parts.push(el);
  parts.push(
    h(
      'div',
      { class: 'end-area' },
      h('button', { type: 'button', class: 'button', id: 'end-view-bottom' }, 'Ansicht beenden'),
      rec.kind === 'nfc' ? h('p', { class: 'small' }, h('a', { href: './erstellen.html' + location.hash }, 'Für den Besitzer: diesen Anhänger bearbeiten')) : null,
    ),
  );
  show(...parts);
  byId('end-view-bottom').addEventListener('click', endView);
}

function endView(): void {
  current = null;
  clear(view);
  tagOpen(false);
  // Replace the current history entry so the data is not kept in this entry of the browser history.
  history.replaceState(null, '', location.pathname + location.search);
  intro.hidden = true;
  show(
    h(
      'section',
      { class: 'card', tabindex: '-1', id: 'ended' },
      h('h2', null, 'Ansicht beendet'),
      h('p', null, 'Die Angaben wurden von dieser Seite entfernt. Zum erneuten Anzeigen den Anhänger noch einmal scannen.'),
    ),
  );
  byId('ended').focus();
}

function route(): void {
  current = null;
  if (!location.hash || location.hash === '#') {
    clear(view);
    intro.hidden = false;
    tagOpen(false);
    return;
  }
  intro.hidden = true;
  if (!browserSupported()) {
    show(oldBrowserBox());
    return;
  }
  let rec: ParsedRecord | null;
  try {
    rec = parseLinkFragment(location.hash);
  } catch (err) {
    tagOpen(true);
    show(
      errorBox(
        'Link beschädigt',
        err instanceof FormatError
          ? 'Dieser Link ist beschädigt oder unvollständig. Bitte den Anhänger noch einmal scannen, möglichst den NFC-Chip. Ist der Chip nicht lesbar, den QR-Code auf der Rückseite scannen.'
          : 'Der Link kann nicht gelesen werden.',
      ),
    );
    return;
  }
  if (!rec) return;
  tagOpen(true);
  current = { rec, secret: rec.hasSecretItems ? null : {} };
  renderCurrent();
}

endButton.addEventListener('click', endView);
window.addEventListener('hashchange', route);
route();
