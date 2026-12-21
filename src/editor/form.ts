// The editor form: field definitions, building the form, reading and filling it.

import { todayIso } from '../core/bytes';
import {
  ITEM_KEYS,
  ITEM_LABELS,
  LIMITS,
  cleanText,
  defaultQr,
  defaultVisibility,
  emptyPrint,
  type ItemKey,
  type Items,
  type Profile,
  type Visibility,
} from '../core/model';
import { h } from '../ui/dom';

type InputType = 'text' | 'tel' | 'date' | 'url' | 'textarea';

interface InputDef {
  /** Path inside the item value, '' for string items. */
  field: string;
  label: string;
  type: InputType;
  max: number;
  placeholder?: string;
}

interface ItemDef {
  key: ItemKey;
  inputs: InputDef[];
  hint?: string;
  addressHint?: boolean;
}

interface GroupDef {
  title: string;
  intro?: string;
  items: ItemDef[];
}

const contact = (n: number): ItemDef => ({
  key: `contact${n}` as ItemKey,
  inputs: [
    { field: 'name', label: 'Name', type: 'text', max: LIMITS.shortText },
    { field: 'relation', label: 'Beziehung (z. B. Tochter, Nachbar)', type: 'text', max: LIMITS.shortText },
    { field: 'phone', label: 'Telefonnummer', type: 'tel', max: LIMITS.phone },
  ],
});

export const GROUPS: GroupDef[] = [
  {
    title: 'Person',
    items: [
      { key: 'name', inputs: [{ field: '', label: 'Name', type: 'text', max: LIMITS.shortText }] },
      { key: 'birthDate', inputs: [{ field: '', label: 'Geburtsdatum', type: 'date', max: 10 }] },
    ],
  },
  {
    title: 'Medizinische Angaben',
    items: [
      { key: 'allergies', inputs: [{ field: '', label: 'Allergien', type: 'textarea', max: LIMITS.longText, placeholder: 'z. B. Penicillin' }], addressHint: true },
      { key: 'medications', inputs: [{ field: '', label: 'Medikamente', type: 'textarea', max: LIMITS.longText, placeholder: 'Name, Stärke, wie oft' }], addressHint: true },
      { key: 'diagnoses', inputs: [{ field: '', label: 'Diagnosen', type: 'textarea', max: LIMITS.longText }], addressHint: true },
    ],
  },
  {
    title: 'Kontakte',
    intro: 'Bis zu drei Notfallkontakte und Ihr Hausarzt. Telefonnummern können Sanitäter direkt antippen.',
    items: [
      contact(1),
      contact(2),
      contact(3),
      {
        key: 'gp',
        inputs: [
          { field: 'name', label: 'Name der Praxis oder des Arztes', type: 'text', max: LIMITS.shortText },
          { field: 'phone', label: 'Telefonnummer', type: 'tel', max: LIMITS.phone },
        ],
      },
    ],
  },
  {
    title: 'Patientenverfügung',
    intro:
      'Das PDF Ihrer Patientenverfügung bleibt in Ihrer eigenen Cloud. Hier tragen Sie nur den Freigabelink ein. Wie Sie den Link erstellen, steht in der Hilfe.',
    items: [
      {
        key: 'directive',
        inputs: [
          { field: 'exists', label: 'Patientenverfügung vorhanden?', type: 'text', max: 0 },
          { field: 'date', label: 'Datum der Patientenverfügung', type: 'date', max: 10 },
          { field: 'location', label: 'Wo liegt das unterschriebene Original?', type: 'text', max: LIMITS.longText, placeholder: 'z. B. Ordner im Wohnzimmerschrank' },
        ],
        addressHint: true,
      },
      {
        key: 'trusted',
        inputs: [
          { field: 'name', label: 'Name der Vertrauensperson', type: 'text', max: LIMITS.shortText },
          { field: 'phone', label: 'Telefonnummer', type: 'tel', max: LIMITS.phone },
        ],
      },
      {
        key: 'cloudLink',
        inputs: [{ field: '', label: 'Freigabelink zur Patientenverfügung (beginnt mit https://)', type: 'url', max: LIMITS.url, placeholder: 'https://' }],
        hint: 'Wenn eingetragen, ist der Link immer auch im QR-Code.',
      },
    ],
  },
  {
    title: 'Hinweis in eigenen Worten',
    items: [{ key: 'note', inputs: [{ field: '', label: 'Hinweis in eigenen Worten', type: 'textarea', max: LIMITS.longText }], addressHint: true }],
  },
];

const ADDRESS_HINT = 'Bitte keine Adresse angeben: Der Anhänger hängt am Schlüsselbund.';

function inputId(key: ItemKey, field: string): string {
  return `f-${key}${field ? '-' + field : ''}`;
}

function buildInput(key: ItemKey, d: InputDef): HTMLElement {
  const id = inputId(key, d.field);
  if (key === 'directive' && d.field === 'exists') {
    const opt = (value: string, label: string) =>
      h('label', { class: 'choice' }, h('input', { type: 'radio', name: id, value, checked: value === '' }), ' ', label);
    return h('fieldset', { class: 'field choices' }, h('legend', null, d.label), opt('', 'Keine Angabe'), opt('yes', 'Ja'), opt('no', 'Nein'));
  }
  const common = { id, name: id, autocomplete: 'off', maxlength: d.max ? String(d.max) : undefined, placeholder: d.placeholder, spellcheck: d.type === 'textarea' ? 'true' : 'false' };
  const control =
    d.type === 'textarea'
      ? h('textarea', { ...common, rows: '3' })
      : h('input', { ...common, type: d.type, inputmode: d.type === 'tel' ? 'tel' : d.type === 'url' ? 'url' : undefined, min: d.type === 'date' ? '1900-01-01' : undefined, max: d.type === 'date' ? '2399-12-31' : undefined });
  return h('div', { class: 'field' }, h('label', { for: id }, d.label), control);
}

function buildItem(item: ItemDef): HTMLElement {
  const label = ITEM_LABELS[item.key];
  const visName = `vis-${item.key}`;
  const multi = item.inputs.length > 1;
  return h(
    'div',
    { class: 'item', 'data-key': item.key },
    multi ? h('h3', null, label) : null,
    item.inputs.map((d) => buildInput(item.key, d)),
    item.hint ? h('p', { class: 'help' }, item.hint) : null,
    item.addressHint ? h('p', { class: 'help address-hint' }, ADDRESS_HINT) : null,
    h('p', { class: 'warn address-warn', hidden: true, id: `addr-${item.key}` }, 'Das sieht nach einer Adresse aus. ', ADDRESS_HINT),
    item.key === 'cloudLink'
      ? h('p', { class: 'warn', id: 'cloud-open-warn', hidden: true }, 'Achtung: Der Link ist sofort sichtbar. Jeder, der den Anhänger scannt, kann Ihre Patientenverfügung dann ohne Code öffnen.')
      : null,
    item.key === 'cloudLink' ? h('p', { class: 'field-error', id: 'cloud-error', hidden: true }, 'Der Link muss mit https:// beginnen.') : null,
    h(
      'div',
      { class: 'item-controls' },
      h(
        'fieldset',
        { class: 'switch' },
        h('legend', { class: 'sr-only' }, `Sichtbarkeit: ${label}`),
        h('label', null, h('input', { type: 'radio', name: visName, value: 'open' }), h('span', null, 'Sofort sichtbar')),
        h('label', null, h('input', { type: 'radio', name: visName, value: 'code', checked: true }), h('span', null, 'Nur mit Code')),
      ),
      h(
        'label',
        { class: 'qr-check' },
        h('input', { type: 'checkbox', id: `qr-${item.key}`, disabled: item.key === 'cloudLink' }),
        ' Auch im QR-Code',
        h('span', { class: 'sr-only' }, `: ${label}`),
      ),
    ),
  );
}

export function buildForm(): HTMLElement {
  return h(
    'div',
    { class: 'groups' },
    GROUPS.map((g) => h('fieldset', { class: 'card group' }, h('legend', null, h('h2', null, g.title)), g.intro ? h('p', { class: 'help' }, g.intro) : null, g.items.map(buildItem))),
  );
}

function getValue(id: string): string {
  const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  return el ? el.value : '';
}

function setValue(id: string, v: string): void {
  const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
  if (el) el.value = v;
}

function radio(name: string): string {
  return (document.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)?.value ?? '') as string;
}

function setRadio(name: string, value: string): void {
  const el = document.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
  if (el) el.checked = true;
}

/** Reads the values; texts are cleaned. Empty items are kept as empty values (they are filtered later). */
export function readValues(): Items {
  const v: Items = {};
  const s = (key: ItemKey, field = '', multiline = false) => cleanText(getValue(inputId(key, field)), multiline);
  v.name = s('name');
  v.birthDate = getValue(inputId('birthDate', ''));
  v.allergies = s('allergies', '', true);
  v.medications = s('medications', '', true);
  v.diagnoses = s('diagnoses', '', true);
  for (const n of [1, 2, 3] as const) {
    const k = `contact${n}` as const;
    v[k] = { name: s(k, 'name'), relation: s(k, 'relation'), phone: s(k, 'phone') };
  }
  v.gp = { name: s('gp', 'name'), phone: s('gp', 'phone') };
  const ex = radio(inputId('directive', 'exists'));
  const dDate = getValue(inputId('directive', 'date'));
  const dLoc = s('directive', 'location');
  if (ex || dDate || dLoc) v.directive = { exists: ex === 'yes', date: dDate, location: dLoc };
  v.trusted = { name: s('trusted', 'name'), phone: s('trusted', 'phone') };
  v.cloudLink = s('cloudLink');
  v.note = s('note', '', true);
  return v;
}

/** The directive "exists" answer: '' (no answer), 'yes' or 'no'. */
export function directiveAnswer(): string {
  return radio(inputId('directive', 'exists'));
}

export function readVisibility(): Record<ItemKey, Visibility> {
  return Object.fromEntries(ITEM_KEYS.map((k) => [k, radio(`vis-${k}`) === 'open' ? 'open' : 'code'])) as Record<ItemKey, Visibility>;
}

export function readQr(): Record<ItemKey, boolean> {
  return Object.fromEntries(ITEM_KEYS.map((k) => [k, (document.getElementById(`qr-${k}`) as HTMLInputElement).checked || k === 'cloudLink'])) as Record<
    ItemKey,
    boolean
  >;
}

export function fillValues(v: Items): void {
  const set = (key: ItemKey, field: string, val: string | undefined) => setValue(inputId(key, field), val ?? '');
  set('name', '', v.name);
  set('birthDate', '', v.birthDate);
  set('allergies', '', v.allergies);
  set('medications', '', v.medications);
  set('diagnoses', '', v.diagnoses);
  for (const n of [1, 2, 3] as const) {
    const k = `contact${n}` as const;
    set(k, 'name', v[k]?.name);
    set(k, 'relation', v[k]?.relation);
    set(k, 'phone', v[k]?.phone);
  }
  set('gp', 'name', v.gp?.name);
  set('gp', 'phone', v.gp?.phone);
  setRadio(inputId('directive', 'exists'), v.directive ? (v.directive.exists ? 'yes' : 'no') : '');
  set('directive', 'date', v.directive?.date);
  set('directive', 'location', v.directive?.location);
  set('trusted', 'name', v.trusted?.name);
  set('trusted', 'phone', v.trusted?.phone);
  set('cloudLink', '', v.cloudLink);
  set('note', '', v.note);
}

export function fillVisibility(vis: Record<ItemKey, Visibility>): void {
  for (const k of ITEM_KEYS) setRadio(`vis-${k}`, vis[k]);
}

export function fillQr(qr: Record<ItemKey, boolean>): void {
  for (const k of ITEM_KEYS) (document.getElementById(`qr-${k}`) as HTMLInputElement).checked = qr[k] || k === 'cloudLink';
}

export function emptyProfile(): Profile {
  return { values: {}, visibility: defaultVisibility(), qr: defaultQr(), print: emptyPrint(), stand: todayIso() };
}

/** Clearly invented example person. Phone numbers are from the range the German regulator reserves for media. */
export function exampleValues(): Items {
  return {
    name: 'Erika Beispiel (erfunden)',
    birthDate: '1948-03-14',
    allergies: 'Penicillin (Hautausschlag, Atemnot)\nWespengift',
    medications: 'Ramipril 5 mg, morgens 1\nMetformin 500 mg, morgens und abends 1\nASS 100 mg, morgens 1',
    diagnoses: 'Bluthochdruck\nDiabetes Typ 2\nHerzschrittmacher seit 2019',
    contact1: { name: 'Jonas Beispiel', relation: 'Sohn', phone: '030 23125 101' },
    contact2: { name: 'Mira Muster', relation: 'Nachbarin', phone: '030 23125 102' },
    contact3: { name: '', relation: '', phone: '' },
    gp: { name: 'Praxis Dr. Testfall', phone: '030 23125 103' },
    directive: { exists: true, date: '2024-05-02', location: 'Ordner „Vorsorge“ im Wohnzimmerschrank' },
    trusted: { name: 'Jonas Beispiel', phone: '030 23125 101' },
    cloudLink: 'https://drive.google.com/file/d/1BeispielNurErfundenKeinEchterLink0/view?usp=sharing',
    note: 'Ich trage Hörgeräte. Bitte laut und deutlich sprechen.',
  };
}

/** Very rough check whether a text contains a postal address. */
export function looksLikeAddress(s: string): boolean {
  return /\b\d{5}\b/.test(s) || /(stra(ß|ss)e|str\.|weg|gasse|allee|platz|ring|damm|ufer|chaussee)\s*\d+/i.test(s);
}

export const ADDRESS_CHECK_KEYS: ItemKey[] = ['allergies', 'medications', 'diagnoses', 'directive', 'note'];
