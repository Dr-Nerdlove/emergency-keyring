// The emergency view. Used by the paramedic page and by the live preview in the editor, so both always
// look the same. All data is output with text nodes only.

import { formatDateDe, parseIsoDate } from '../core/bytes';
import { safeHttpsUrl } from '../core/cloud';
import type { Contact, Items, Person } from '../core/model';
import type { Kind } from '../core/record';
import { h, type Child } from './dom';

export interface ViewData {
  kind: Kind;
  incomplete: boolean;
  stand: string;
  items: Items;
  /** There are protected entries that are not shown yet. */
  locked: boolean;
}

export interface ViewOptions {
  today?: Date;
  /** Element placed where the code form belongs (only when locked). */
  codeSlot?: HTMLElement | null;
}

/** Cleans a phone number for a tel: link. Returns null if it does not look like a phone number. */
export function telHref(phone: string): string | null {
  let p = phone.trim().replace(/[^\d+]/g, '');
  p = p.replace(/(?!^)\+/g, '');
  const digits = p.replace(/\D/g, '').length;
  if (digits < 3 || digits > 20) return null;
  return 'tel:' + p;
}

function ageYears(birthIso: string, today: Date): number | null {
  const b = parseIsoDate(birthIso);
  if (!b) return null;
  let age = today.getFullYear() - b.y;
  const m = today.getMonth() + 1;
  if (m < b.m || (m === b.m && today.getDate() < b.d)) age--;
  return age >= 0 && age < 150 ? age : null;
}

/** True if the date lies more than 12 months before today. */
export function isOlderThan12Months(iso: string, today: Date): boolean {
  const p = parseIsoDate(iso);
  if (!p) return false;
  const limit = new Date(p.y + 1, p.m - 1, p.d);
  const t = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return t > limit;
}

function phoneLink(phone: string): Child {
  if (!phone) return null;
  const href = telHref(phone);
  if (!href) return h('span', { class: 'phone' }, phone);
  return h('a', { class: 'phone-link', href }, h('span', { class: 'phone-icon', 'aria-hidden': 'true' }, '☎'), ' ', phone);
}

function section(title: string, cls: string, ...content: (Child | Child[])[]): HTMLElement {
  return h('section', { class: 'card ' + cls }, h('h2', null, title), ...content);
}

function textBlock(text: string): HTMLElement {
  return h('p', { class: 'text-block' }, text);
}

function contactEntry(c: Contact | Person, extra?: string): HTMLElement {
  const relation = 'relation' in c ? c.relation : '';
  return h(
    'li',
    { class: 'contact' },
    h('span', { class: 'contact-name' }, c.name || 'Ohne Namen'),
    relation || extra ? h('span', { class: 'contact-rel' }, [relation, extra].filter(Boolean).join(' · ')) : null,
    phoneLink(c.phone),
  );
}

function row(label: string, value: Child | Child[]): HTMLElement {
  return h('div', { class: 'row' }, h('dt', null, label), h('dd', null, ...(Array.isArray(value) ? value : [value])));
}

export function renderEmergency(d: ViewData, opts: ViewOptions = {}): HTMLElement {
  const today = opts.today ?? new Date();
  const it = d.items;
  const complete = !d.locked && !d.incomplete;
  const root = h('div', { class: 'emergency' });

  // Name and date of birth
  const age = it.birthDate ? ageYears(it.birthDate, today) : null;
  root.appendChild(
    h(
      'section',
      { class: 'card person' },
      h('p', { class: 'person-label' }, 'Notfallinformationen'),
      h('h2', { class: 'person-name' }, it.name ?? (d.locked ? 'Name geschützt' : 'Kein Name angegeben')),
      it.birthDate ? h('p', { class: 'person-birth' }, `geb. ${formatDateDe(it.birthDate)}`, age !== null ? ` (${age} Jahre)` : '') : null,
    ),
  );

  // Date and disclaimer
  const old = isOlderThan12Months(d.stand, today);
  root.appendChild(
    h(
      'div',
      { class: 'meta' + (old ? ' meta-old' : '') },
      h('p', { class: 'stand' }, 'Stand: ', h('strong', null, formatDateDe(d.stand))),
      old ? h('p', { class: 'warn', role: 'note' }, 'Achtung: Diese Angaben sind älter als 12 Monate und könnten veraltet sein.') : null,
      h('p', { class: 'disclaimer' }, 'Angaben des Patienten, nicht ärztlich geprüft.'),
    ),
  );

  if (d.incomplete) {
    root.appendChild(h('p', { class: 'notice' }, 'Weitere Angaben sind auf dem NFC-Chip gespeichert.'));
  }
  if (d.locked && opts.codeSlot) root.appendChild(opts.codeSlot);

  const medical: [keyof Items, string, string][] = [
    ['allergies', 'Allergien', 'allergies'],
    ['medications', 'Medikamente', 'medications'],
    ['diagnoses', 'Diagnosen', 'diagnoses'],
  ];
  for (const [key, title, cls] of medical) {
    const v = it[key] as string | undefined;
    if (v) root.appendChild(section(title, cls, textBlock(v)));
    else if (complete && key !== 'diagnoses') root.appendChild(section(title, cls + ' empty', h('p', { class: 'muted' }, 'Keine Angabe')));
  }

  const contacts = [it.contact1, it.contact2, it.contact3].filter((c): c is Contact => c !== undefined);
  if (contacts.length || it.gp) {
    root.appendChild(
      section(
        'Kontakte',
        'contacts',
        contacts.length ? h('h3', null, 'Notfallkontakte') : null,
        contacts.length ? h('ul', { class: 'contact-list' }, contacts.map((c) => contactEntry(c))) : null,
        it.gp ? h('h3', null, 'Hausarzt') : null,
        it.gp ? h('ul', { class: 'contact-list' }, contactEntry(it.gp)) : null,
      ),
    );
  }

  if (it.directive || it.trusted || it.cloudLink) {
    const rows: HTMLElement[] = [];
    if (it.directive) {
      rows.push(row('Vorhanden', it.directive.exists ? 'Ja' : 'Nein'));
      if (it.directive.date) rows.push(row('Datum', formatDateDe(it.directive.date)));
      if (it.directive.location) rows.push(row('Ort des Originals', it.directive.location));
    }
    if (it.trusted) {
      rows.push(row('Vertrauensperson', [h('span', { class: 'contact-name' }, it.trusted.name || 'Ohne Namen'), ' ', phoneLink(it.trusted.phone)]));
    }
    let linkBlock: Child = null;
    if (it.cloudLink) {
      const u = safeHttpsUrl(it.cloudLink);
      linkBlock = u
        ? h(
            'div',
            { class: 'directive-link' },
            h('a', { class: 'button button-primary', href: u.href, target: '_blank', rel: 'noopener noreferrer' }, 'Patientenverfügung öffnen (Kopie)'),
            h('p', { class: 'link-target' }, 'Ziel-Webseite: ', h('strong', null, u.hostname)),
          )
        : h('p', { class: 'warn' }, 'Der hinterlegte Link zur Patientenverfügung ist ungültig und wird nicht geöffnet.');
    }
    root.appendChild(section('Patientenverfügung', 'directive', rows.length ? h('dl', { class: 'rows' }, rows) : null, linkBlock));
  }

  if (it.note) root.appendChild(section('Hinweis des Patienten in eigenen Worten', 'note', textBlock(it.note)));

  return root;
}
