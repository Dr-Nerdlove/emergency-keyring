// "Anhänger erstellen": form, live preview, size checks, creating, printing, editing an existing tag.

import { LINK_BASE_URL } from '../config';
import { FormatError, parseIsoDate, todayIso } from '../core/bytes';
import { safeHttpsUrl } from '../core/cloud';
import { decodePayload, encodePayload } from '../core/codec';
import { CodeFormatError, WrongCodeError, formatCode, generateCode } from '../core/crypto';
import { ITEM_KEYS, LIMITS, NFC_MAX_LINK_CHARS, RECOMMENDED_OPEN, defaultQr, defaultVisibility, emptyPrint, type Items, type Profile } from '../core/model';
import { qrForQrLink, qrForText, qrPathData, QUIET_ZONE, type QrMatrix } from '../core/qr';
import { buildRecord, filledItems, fragmentOf, makeLink, openSecret, parseLinkFragment, recordInput } from '../core/record';
import {
  ADDRESS_CHECK_KEYS,
  buildForm,
  exampleValues,
  fillQr,
  fillValues,
  fillVisibility,
  looksLikeAddress,
  readQr,
  readValues,
  readVisibility,
} from '../editor/form';
import { EditLoadError, loadForEditing } from '../editor/load';
import { download, printNow } from '../editor/print';
import { printContent, sizeReport, type ItemSize } from '../editor/sizes';
import { PHOTO_DEFAULT, PHOTO_MAX, PHOTO_MIN, TEMPLATE_TITLES, fmt, layoutTemplate, type TemplateId, type TemplateOptions } from '../print/layout';
import { renderSheet, svgToString } from '../print/svg';
import { byId, clear, h } from '../ui/dom';
import { setUpHelpDialog } from '../ui/help-dialog';
import { renderEmergency } from '../ui/render';
import { browserSupported, errorBox, oldBrowserBox } from './common';

// ---------------------------------------------------------------------------------------------------------
// State

interface Created {
  code: string;
  nfcLink: string;
  qrLink: string;
  qrMatrix: QrMatrix;
  profile: Profile;
}

let created: Created | null = null;
/** Code of a loaded existing tag (edit mode). */
let editCode: string | null = null;
let previewTab: 'open' | 'all' = 'open';

/** Base address for links: the configured one, or this page's folder when testing on this computer. */
function linkBase(): string {
  const host = location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return new URL('./', location.href).href;
  return LINK_BASE_URL;
}

// ---------------------------------------------------------------------------------------------------------
// Building the page

const root = byId('editor-root');

function toolbar(): HTMLElement {
  return h(
    'div',
    { class: 'card toolbar' },
    h(
      'div',
      { class: 'button-row' },
      h('button', { type: 'button', class: 'button', id: 'btn-example' }, 'Mit Beispieldaten füllen'),
      h('button', { type: 'button', class: 'button', id: 'btn-recommend' }, 'Empfehlung übernehmen'),
      h('button', { type: 'button', class: 'button', id: 'btn-clear' }, 'Alles leeren'),
    ),
    h('p', { class: 'help' }, '„Empfehlung übernehmen“: Name, Allergien, Medikamente und Kontakte sofort sichtbar, alles andere nur mit Code.'),
  );
}

function editPanel(): HTMLElement {
  return h(
    'details',
    { class: 'card edit-panel', id: 'edit-panel' },
    h('summary', null, h('span', { class: 'summary-title' }, 'Bestehenden Anhänger bearbeiten')),
    h('p', null, 'Fügen Sie den NFC-Link ein (vom Chip oder vom Sicherungsblatt) und geben Sie den Code ein. Dann sind alle Felder wieder ausgefüllt.'),
    h('p', { class: 'help' }, 'Der Link aus dem QR-Code reicht dafür nicht: Er enthält nur einen Teil der Angaben.'),
    h('div', { class: 'field' }, h('label', { for: 'edit-link' }, 'NFC-Link'), h('textarea', { id: 'edit-link', rows: '3', autocomplete: 'off', spellcheck: 'false' })),
    h(
      'div',
      { class: 'field' },
      h('label', { for: 'edit-code' }, 'Code vom Anhänger'),
      h('input', { id: 'edit-code', type: 'text', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', maxlength: '30' }),
    ),
    h('button', { type: 'button', class: 'button button-primary', id: 'btn-load' }, 'Angaben laden'),
    h('p', { class: 'status', id: 'edit-status', role: 'status', 'aria-live': 'polite' }),
  );
}

function printPanel(): HTMLElement {
  const kw = (n: number) =>
    h(
      'div',
      { class: 'field' },
      h('label', { for: `kw-${n}` }, `Stichwort ${n} (höchstens ${LIMITS.keyword} Zeichen)`),
      h('input', { id: `kw-${n}`, type: 'text', maxlength: String(LIMITS.keyword), autocomplete: 'off', placeholder: n === 1 ? 'z. B. PENICILLIN-ALLERGIE' : undefined }),
    );
  return h(
    'fieldset',
    { class: 'card group print-panel' },
    h('legend', null, h('h2', null, 'Aufdruck')),
    h('p', { class: 'warn' }, 'Diesen Aufdruck kann jeder lesen, der den Anhänger sieht.'),
    h('p', { class: 'help' }, 'Es wird nur aufgedruckt, was Sie hier auswählen. Medizinische Angaben werden nie automatisch aufgedruckt.'),
    kw(1),
    kw(2),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'print-directive' }), ' „Patientenverfügung vorhanden“ aufdrucken'),
    h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'print-phone' }), ' Telefonnummer eines Kontakts aufdrucken'),
    h(
      'div',
      { class: 'field field-inline' },
      h('label', { for: 'print-phone-contact' }, 'Welcher Kontakt?'),
      h(
        'select',
        { id: 'print-phone-contact' },
        h('option', { value: '0' }, 'Notfallkontakt 1'),
        h('option', { value: '1' }, 'Notfallkontakt 2'),
        h('option', { value: '2' }, 'Notfallkontakt 3'),
      ),
    ),
  );
}

function templatePanel(): HTMLElement {
  const opt = (id: TemplateId, desc: string) =>
    h(
      'label',
      { class: 'template-option' },
      h('input', { type: 'radio', name: 'template', value: id, checked: id === 'photo' }),
      h('span', null, h('strong', null, TEMPLATE_TITLES[id]), h('span', { class: 'help' }, desc)),
    );
  return h(
    'fieldset',
    { class: 'card group' },
    h('legend', null, h('h2', null, 'Druckvorlage')),
    opt('photo', 'Für durchsichtige Acryl-Anhänger, in die man sonst ein Foto steckt. Mit kleinem QR-Code als Reserve.'),
    h(
      'div',
      { class: 'photo-size', id: 'photo-size' },
      h('p', { class: 'help' }, `Sichtbares Innenmaß des Anhängers (mindestens ${PHOTO_MIN.w} × ${PHOTO_MIN.h} mm):`),
      h(
        'div',
        { class: 'size-row' },
        h('label', { for: 'photo-w' }, 'Breite (mm)'),
        h('input', { id: 'photo-w', type: 'number', min: String(PHOTO_MIN.w), max: String(PHOTO_MAX.w), step: '0.5', value: String(PHOTO_DEFAULT.w), inputmode: 'decimal' }),
        h('label', { for: 'photo-h' }, 'Höhe (mm)'),
        h('input', { id: 'photo-h', type: 'number', min: String(PHOTO_MIN.h), max: String(PHOTO_MAX.h), step: '0.5', value: String(PHOTO_DEFAULT.h), inputmode: 'decimal' }),
      ),
    ),
    opt('round', 'Für fertige bedruckbare NFC-Anhänger. Ohne QR-Code.'),
    opt('card', 'Für den Geldbeutel oder gelocht am Schlüsselbund. Mit großem QR-Code.'),
  );
}

function sidePanel(): HTMLElement {
  return h(
    'aside',
    { class: 'col-side' },
    h('section', { class: 'card status-card', 'aria-labelledby': 'status-title' }, h('h2', { id: 'status-title' }, 'Platz auf Chip und QR-Code'), h('div', { id: 'size-status', 'aria-live': 'polite' })),
    h(
      'section',
      { class: 'card preview-card', 'aria-labelledby': 'preview-title' },
      h('h2', { id: 'preview-title' }, 'Vorschau: So sehen Sanitäter es'),
      h(
        'div',
        { class: 'tabs', role: 'tablist', 'aria-label': 'Vorschau' },
        h('button', { type: 'button', role: 'tab', id: 'tab-open', 'aria-selected': 'true', 'aria-controls': 'preview' }, 'Ohne Code'),
        h('button', { type: 'button', role: 'tab', id: 'tab-all', 'aria-selected': 'false', 'aria-controls': 'preview', tabindex: '-1' }, 'Mit Code'),
      ),
      h('div', { id: 'preview', role: 'tabpanel', class: 'preview', tabindex: '0' }),
    ),
  );
}

function createPanel(): HTMLElement {
  return h(
    'section',
    { class: 'card create-card' },
    h(
      'div',
      { id: 'reuse-box', hidden: true },
      h('label', { class: 'check' }, h('input', { type: 'checkbox', id: 'reuse-code', checked: true }), ' Bisherigen Code weiterverwenden'),
      h('p', { class: 'help' }, 'Die Verschlüsselung wird trotzdem neu erzeugt. Chip und Aufdruck müssen danach erneuert werden.'),
    ),
    h('button', { type: 'button', class: 'button button-primary button-large', id: 'btn-create' }, 'Anhänger erstellen'),
    h('p', { class: 'status', id: 'create-status', role: 'status', 'aria-live': 'polite' }),
  );
}

function buildPage(): void {
  root.appendChild(toolbar());
  root.appendChild(editPanel());
  root.appendChild(h('div', { class: 'editor-grid' }, h('div', { class: 'col-form', id: 'form-col' }, buildForm(), printPanel(), templatePanel()), sidePanel()));
  root.appendChild(createPanel());
  root.appendChild(h('div', { id: 'results' }));
  // Small bar at the bottom of phone screens, so the size check is visible while filling in the form.
  root.appendChild(h('a', { class: 'mini-status', id: 'mini-status', href: '#status-title' }));
}

// ---------------------------------------------------------------------------------------------------------
// Reading the whole profile

function inputEl(id: string): HTMLInputElement {
  return byId<HTMLInputElement>(id);
}

function readProfile(): Profile {
  return {
    values: readValues(),
    visibility: readVisibility(),
    qr: readQr(),
    print: {
      keywords: [inputEl('kw-1').value, inputEl('kw-2').value].map((k) => k.trim().replace(/\s+/g, ' ')).filter((k) => k !== ''),
      printDirective: inputEl('print-directive').checked,
      printPhone: inputEl('print-phone').checked,
      phoneContact: Number(byId<HTMLSelectElement>('print-phone-contact').value) || 0,
    },
    stand: todayIso(),
  };
}

function fillProfile(p: Profile): void {
  fillValues(p.values);
  fillVisibility(p.visibility);
  fillQr(p.qr);
  inputEl('kw-1').value = p.print.keywords[0] ?? '';
  inputEl('kw-2').value = p.print.keywords[1] ?? '';
  inputEl('print-directive').checked = p.print.printDirective;
  inputEl('print-phone').checked = p.print.printPhone;
  byId<HTMLSelectElement>('print-phone-contact').value = String(p.print.phoneContact);
}

function templateId(): TemplateId {
  return (document.querySelector<HTMLInputElement>('input[name="template"]:checked')?.value ?? 'photo') as TemplateId;
}

function templateOptions(): TemplateOptions {
  const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(v) && v > 0 ? Math.min(hi, Math.max(lo, v)) : d);
  return {
    photoW: clamp(parseFloat(inputEl('photo-w').value), PHOTO_MIN.w, PHOTO_MAX.w, PHOTO_DEFAULT.w),
    photoH: clamp(parseFloat(inputEl('photo-h').value), PHOTO_MIN.h, PHOTO_MAX.h, PHOTO_DEFAULT.h),
  };
}

/** Problems that block creating the tag. */
function validate(p: Profile): string[] {
  const errs: string[] = [];
  if (p.values.birthDate && !parseIsoDate(p.values.birthDate)) errs.push('Das Geburtsdatum ist ungültig.');
  if (p.values.directive?.date && !parseIsoDate(p.values.directive.date)) errs.push('Das Datum der Patientenverfügung ist ungültig.');
  if (p.values.cloudLink && !safeHttpsUrl(p.values.cloudLink)) errs.push('Der Link zur Patientenverfügung muss mit https:// beginnen.');
  for (const k of p.print.keywords) if ([...k].length > LIMITS.keyword) errs.push(`Ein Stichwort ist länger als ${LIMITS.keyword} Zeichen.`);
  if (p.print.printPhone && !p.values[(['contact1', 'contact2', 'contact3'] as const)[p.print.phoneContact]]?.phone) {
    errs.push('Für den Aufdruck der Telefonnummer fehlt beim gewählten Kontakt die Nummer.');
  }
  if (Object.keys(filledItems(p.values)).length === 0) errs.push('Bitte mindestens eine Angabe ausfüllen.');
  return errs;
}

// ---------------------------------------------------------------------------------------------------------
// Live updates

function biggest(list: ItemSize[], n = 3): string {
  return list
    .slice(0, n)
    .map((i) => `${i.label} (ca. ${i.bytes} Byte)`)
    .join(', ');
}

let updateTimer = 0;
let updateSeq = 0;

function scheduleUpdate(invalidate: boolean): void {
  if (invalidate) markStale();
  window.clearTimeout(updateTimer);
  updateTimer = window.setTimeout(() => void update(), 120);
}

async function update(): Promise<void> {
  const seq = ++updateSeq;
  const p = readProfile();

  // Warnings next to the fields
  const cloudOpen = !!p.values.cloudLink && p.visibility.cloudLink === 'open';
  byId('cloud-open-warn').hidden = !cloudOpen;
  byId('cloud-error').hidden = !p.values.cloudLink || safeHttpsUrl(p.values.cloudLink) !== null;
  for (const k of ADDRESS_CHECK_KEYS) {
    const v = p.values[k];
    const text = typeof v === 'string' ? v : k === 'directive' ? (p.values.directive?.location ?? '') : '';
    byId(`addr-${k}`).hidden = !looksLikeAddress(text);
  }
  byId('photo-size').hidden = templateId() !== 'photo';

  renderPreview(p);

  let report;
  try {
    report = await sizeReport(p, linkBase(), templateId(), templateOptions());
  } catch {
    return; // e.g. an incomplete date while typing
  }
  if (seq !== updateSeq) return;
  const box = byId('size-status');
  clear(box);
  const pct = Math.min(100, Math.round((report.nfcChars / NFC_MAX_LINK_CHARS) * 100));
  box.appendChild(h('p', { class: 'size-line' }, 'NFC-Chip: ', h('strong', { id: 'nfc-chars' }, String(report.nfcChars)), ` von ${NFC_MAX_LINK_CHARS} Zeichen`));
  const bar = h('div', { class: 'bar' + (report.nfcOk ? '' : ' bar-over') }, h('span', { class: 'bar-fill' }));
  (bar.firstChild as HTMLElement).style.width = pct + '%';
  box.appendChild(bar);
  if (!report.nfcOk) {
    box.appendChild(
      h('p', { class: 'warn', id: 'nfc-over' }, `Zu lang für den Chip (NTAG216). Am meisten Platz brauchen: ${biggest(report.nfcItems)}. Bitte kürzen. Es wird nichts automatisch weggelassen.`),
    );
  }
  const t = report.template;
  const tid = templateId();
  if (tid === 'round') {
    box.appendChild(h('p', { class: 'size-line' }, 'QR-Code: Der runde Anhänger hat keinen QR-Code.'));
  } else if (report.qrMatrix === null) {
    box.appendChild(h('p', { class: 'warn' }, `Der QR-Code wäre zu groß. Am meisten Platz brauchen: ${biggest(report.qrItems)}.`));
  } else if (t.qr) {
    box.appendChild(
      h(
        'p',
        { class: 'size-line', id: 'qr-size' },
        'QR-Code: ',
        h('strong', null, `${fmt(t.qr.widthMm)} mm`),
        ` breit (${fmt(t.qr.moduleMm, 2)} mm je Modul) – passt auf „${TEMPLATE_TITLES[tid]}“.`,
      ),
    );
  }
  const qrProblems = t.errors.filter((e) => e.includes('QR-Code'));
  if (tid !== 'round' && qrProblems.length) {
    box.appendChild(h('p', { class: 'warn', id: 'qr-over' }, qrProblems[0], ` Am meisten Platz im QR-Code brauchen: ${biggest(report.qrItems)}.`));
  }
  for (const e of t.errors.filter((e) => !e.includes('QR-Code'))) box.appendChild(h('p', { class: 'warn' }, e));
  for (const w of t.warnings) box.appendChild(h('p', { class: 'help' }, w));
  const missing = ITEM_KEYS.filter((k) => filledItems(p.values)[k] !== undefined && !p.qr[k]);
  if (missing.length) box.appendChild(h('p', { class: 'help' }, 'Im QR-Code fehlen Angaben. Wer ihn scannt, sieht den Hinweis „Weitere Angaben sind auf dem NFC-Chip gespeichert“.'));
  byId<HTMLButtonElement>('btn-create').disabled = !report.nfcOk;
  const qrOk = tid === 'round' || (t.qr !== null && !qrProblems.length);
  const mini = byId('mini-status');
  mini.textContent = `NFC: ${report.nfcChars}/${NFC_MAX_LINK_CHARS} ${report.nfcOk ? '✓' : '– zu lang'} · ` + (tid === 'round' ? 'ohne QR-Code' : t.qr ? `QR: ${fmt(t.qr.widthMm)} mm ${qrOk ? '✓' : ''}` : 'QR passt nicht');
  mini.classList.toggle('mini-status-bad', !report.nfcOk || !qrOk);
}

function renderPreview(p: Profile): void {
  const preview = byId('preview');
  clear(preview);
  let input;
  try {
    input = recordInput(p, 'nfc');
    // Same encoding as the real tag, so the preview shows exactly what can be stored.
    const open = decodePayload(encodePayload({ stand: input.stand, items: input.open }));
    const secretItems = input.secret ? decodePayload(encodePayload({ items: input.secret.items })).items : {};
    const hasSecret = Object.keys(secretItems).length > 0;
    const items: Items = previewTab === 'all' ? { ...open.items, ...secretItems } : open.items;
    const slot =
      previewTab === 'open' && hasSecret
        ? h('div', { class: 'card code-form preview-code' }, h('h2', null, 'Weitere Angaben sind geschützt'), h('p', null, 'Hier geben Sanitäter den Code vom Anhänger ein.'))
        : null;
    preview.appendChild(renderEmergency({ kind: 'nfc', incomplete: false, stand: open.stand ?? p.stand, items, locked: previewTab === 'open' && hasSecret }, { codeSlot: slot }));
  } catch {
    preview.appendChild(h('p', { class: 'help' }, 'Die Vorschau erscheint, sobald die Angaben gültig sind (z. B. ein vollständiges Datum).'));
  }
}

function setTab(tab: 'open' | 'all'): void {
  previewTab = tab;
  for (const [id, t] of [
    ['tab-open', 'open'],
    ['tab-all', 'all'],
  ] as const) {
    const b = byId(id);
    b.setAttribute('aria-selected', String(t === tab));
    b.tabIndex = t === tab ? 0 : -1;
  }
  renderPreview(readProfile());
}

function markStale(): void {
  if (!created) return;
  created = null;
  const r = byId('results');
  clear(r);
  r.appendChild(h('div', { class: 'card notice', role: 'status' }, 'Sie haben Angaben geändert. Bitte den Anhänger neu erstellen.'));
}

// ---------------------------------------------------------------------------------------------------------
// Creating

async function create(): Promise<void> {
  const status = byId('create-status');
  const btn = byId<HTMLButtonElement>('btn-create');
  const p = readProfile();
  const errs = validate(p);
  if (errs.length) {
    status.className = 'status status-error';
    status.textContent = errs.join(' ');
    return;
  }
  const reuse = editCode !== null && inputEl('reuse-code').checked;
  const code = reuse ? editCode! : generateCode();
  btn.disabled = true;
  status.className = 'status';
  status.textContent = 'Anhänger wird erstellt … (das dauert einige Sekunden)';
  try {
    const base = linkBase();
    const nfcRec = await buildRecord(recordInput(p, 'nfc'), code);
    const qrRec = await buildRecord(recordInput(p, 'qr'), code);
    const nfcLink = makeLink(base, 'nfc', nfcRec);
    const qrLink = makeLink(base, 'qr', qrRec);
    if (nfcLink.length > NFC_MAX_LINK_CHARS) throw new Error('too long');
    // Self-check: both links must open again with the code.
    for (const link of [nfcLink, qrLink]) {
      const rec = parseLinkFragment(fragmentOf(link));
      if (!rec) throw new Error('self-check');
      await openSecret(rec, code);
    }
    created = { code, nfcLink, qrLink, qrMatrix: qrForQrLink(qrLink), profile: p };
    status.textContent = '';
    renderResults();
    byId('results-title').focus();
  } catch {
    status.className = 'status status-error';
    status.textContent = 'Der Anhänger konnte nicht erstellt werden. Bitte die Angaben prüfen (z. B. Länge).';
  } finally {
    btn.disabled = false;
  }
}

// ---------------------------------------------------------------------------------------------------------
// Results

function qrSvg(m: QrMatrix, moduleMm: number): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg';
  const n = m.size + 2 * QUIET_ZONE;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${n} ${n}`);
  svg.setAttribute('width', `${+(n * moduleMm).toFixed(3)}mm`);
  svg.setAttribute('height', `${+(n * moduleMm).toFixed(3)}mm`);
  svg.setAttribute('class', 'qr-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'QR-Code');
  const bg = document.createElementNS(NS, 'rect');
  bg.setAttribute('width', String(n));
  bg.setAttribute('height', String(n));
  bg.setAttribute('fill', '#fff');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', qrPathData(m));
  path.setAttribute('fill', '#000');
  path.setAttribute('shape-rendering', 'crispEdges');
  svg.append(bg, path);
  return svg;
}

function backupSheet(c: Created): HTMLElement {
  return h(
    'div',
    { class: 'backup-sheet' },
    h('h1', null, 'Sicherungsblatt – zu Hause aufbewahren'),
    h('p', { class: 'backup-warn' }, 'Wer dieses Blatt hat, kann alle Angaben lesen. Bitte sicher aufbewahren.'),
    h('p', null, 'Ohne dieses Blatt oder einen auslesbaren Chip lässt sich der Anhänger später nicht bearbeiten.'),
    h('p', null, 'Erstellt am: ', h('strong', null, c.profile.stand.split('-').reverse().join('.'))),
    h('h2', null, 'Code'),
    h('p', { class: 'backup-code' }, formatCode(c.code)),
    h('h2', null, 'NFC-Link'),
    h('p', { class: 'backup-link' }, c.nfcLink),
    h('div', { class: 'backup-qr' }, qrSvg(qrForText(c.nfcLink), 0.5)),
    h('p', { class: 'small' }, 'Zum Bearbeiten: diesen QR-Code scannen oder den Link abtippen, dann auf der Seite „Anhänger erstellen“ unter „Bestehenden Anhänger bearbeiten“ einfügen und den Code eingeben.'),
  );
}

const SHORT_TITLES: Record<TemplateId, string> = { photo: 'Foto-Anhänger', round: 'Rund, 30 mm', card: 'Karte' };

function selectTemplate(id: TemplateId): void {
  document.querySelector<HTMLInputElement>(`input[name="template"][value="${id}"]`)!.checked = true;
  onTemplateChange();
}

/**
 * Print section of the result: the choice of template stays in place (keyboard focus is kept), only the part
 * below it is drawn again. The choice and the size are the same as in the form above; both stay in step.
 */
function printSection(c: Created): HTMLElement {
  const option = (id: TemplateId) =>
    h('label', null, h('input', { type: 'radio', name: 'result-template', value: id, checked: templateId() === id }), h('span', null, SHORT_TITLES[id]));
  const size = (id: string, label: string, from: string, min: number, max: number) => [
    h('label', { for: id }, label),
    h('input', { id, type: 'number', min: String(min), max: String(max), step: '0.5', value: inputEl(from).value, inputmode: 'decimal' }),
  ];
  const section = h(
    'section',
    { class: 'card' },
    h('h2', null, 'Druckvorlage'),
    h('p', { class: 'help' }, 'Sie können jederzeit wechseln und auch mehrere Vorlagen drucken. Code und Links bleiben gleich.'),
    h('fieldset', { class: 'switch template-switch' }, h('legend', { class: 'sr-only' }, 'Druckvorlage wählen'), option('photo'), option('round'), option('card')),
    h(
      'div',
      { id: 'result-photo-size', class: 'size-row', hidden: templateId() !== 'photo' },
      size('result-photo-w', 'Innenmaß Breite (mm)', 'photo-w', PHOTO_MIN.w, PHOTO_MAX.w),
      size('result-photo-h', 'Innenmaß Höhe (mm)', 'photo-h', PHOTO_MIN.h, PHOTO_MAX.h),
    ),
    templateContent(c),
  );
  section.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.name === 'result-template') selectTemplate(t.value as TemplateId);
  });
  section.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (t.id !== 'result-photo-w' && t.id !== 'result-photo-h') return;
    inputEl(t.id.replace('result-', '')).value = t.value;
    onTemplateChange();
  });
  return section;
}

function templateContent(c: Created): HTMLElement {
  const tid = templateId();
  const layout = layoutTemplate(tid, printContent(c.profile, formatCode(c.code), c.qrMatrix), templateOptions());
  const sheet = renderSheet(document, layout);
  sheet.classList.add('sheet-preview');
  const blocked = layout.errors.length > 0;
  const section = h(
    'div',
    { id: 'template-result' },
    h('h3', null, layout.title),
    layout.errors.map((e) => h('p', { class: 'warn template-error' }, e)),
    layout.warnings.map((w) => h('p', { class: 'warn' }, w)),
    layout.qr ? h('p', null, `QR-Code auf dieser Vorlage: ${fmt(layout.qr.widthMm)} mm breit, ${fmt(layout.qr.moduleMm, 2)} mm je Modul.`) : null,
    h('div', { class: 'sheet-wrap' }, sheet),
    h(
      'div',
      { class: 'button-row' },
      h('button', { type: 'button', class: 'button button-primary', id: 'btn-print', disabled: blocked }, 'Druckansicht in Originalgröße'),
      h('button', { type: 'button', class: 'button', id: 'btn-svg', disabled: blocked }, 'Als SVG herunterladen'),
    ),
    h('p', { class: 'help' }, 'Beim Drucken „100 %“ bzw. „Tatsächliche Größe“ wählen, nicht „an Seite anpassen“. Danach die 50-mm-Prüflinie mit einem Lineal nachmessen.'),
  );
  section.querySelector('#btn-print')?.addEventListener('click', () => printNow(renderSheet(document, layout), 'sheet'));
  section.querySelector('#btn-svg')?.addEventListener('click', () => download(`anhaenger-${tid}.svg`, 'image/svg+xml', svgToString(renderSheet(document, layout))));
  return section;
}

function nfcSection(c: Created): HTMLElement {
  const canNfc = 'NDEFReader' in window;
  const status = h('p', { class: 'status', id: 'nfc-status', role: 'status', 'aria-live': 'polite' });
  const linkBox = h('textarea', { id: 'nfc-link', readonly: true, rows: '4', class: 'link-box', spellcheck: 'false' });
  linkBox.value = c.nfcLink;
  const section = h(
    'section',
    { class: 'card' },
    h('h2', null, 'NFC-Chip beschreiben'),
    h('p', null, `Länge des Links: ${c.nfcLink.length} von ${NFC_MAX_LINK_CHARS} Zeichen (passt auf einen NTAG216-Chip).`),
    h('label', { for: 'nfc-link' }, 'NFC-Link'),
    linkBox,
    h(
      'div',
      { class: 'button-row' },
      h('button', { type: 'button', class: 'button', id: 'btn-copy' }, 'Link kopieren'),
      canNfc ? h('button', { type: 'button', class: 'button button-primary', id: 'btn-nfc' }, 'NFC-Chip beschreiben') : null,
    ),
    status,
    canNfc
      ? h('p', { class: 'help' }, 'Nach dem Tippen auf „NFC-Chip beschreiben“ den Anhänger an die Rückseite des Handys halten, bis die Bestätigung kommt.')
      : h(
          'div',
          { class: 'help-box' },
          h('p', null, h('strong', null, 'Dieser Browser kann keine NFC-Chips beschreiben.'), ' Das geht direkt nur mit Chrome auf Android. So geht es trotzdem:'),
          h(
            'ol',
            null,
            h('li', null, '„Link kopieren“ antippen.'),
            h('li', null, 'Eine NFC-App öffnen, die Links schreiben kann (Datensatz-Typ „URL“ oder „Link“).'),
            h('li', null, 'Den kopierten Link vollständig einfügen und auf den Chip schreiben.'),
            h('li', null, 'Danach mit einem anderen Handy testen, ob sich die Notfallansicht öffnet.'),
          ),
        ),
  );
  section.querySelector('#btn-copy')!.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(c.nfcLink);
      status.textContent = 'Link kopiert.';
    } catch {
      linkBox.focus();
      linkBox.select();
      status.textContent = 'Kopieren ging nicht automatisch. Der Link ist markiert, bitte manuell kopieren.';
    }
  });
  section.querySelector('#btn-nfc')?.addEventListener('click', async () => {
    status.textContent = 'Bitte den Anhänger jetzt an das Handy halten …';
    try {
      const Reader = (window as unknown as { NDEFReader: new () => { write(m: unknown): Promise<void> } }).NDEFReader;
      await new Reader().write({ records: [{ recordType: 'url', data: c.nfcLink }] });
      status.textContent = 'Der Chip wurde beschrieben. Bitte jetzt mit einem anderen Handy testen.';
    } catch {
      status.textContent = 'Der Chip konnte nicht beschrieben werden. Ist NFC eingeschaltet? Ist der Chip groß genug (NTAG216) und nicht schreibgeschützt?';
    }
  });
  return section;
}

function renderResults(): void {
  const c = created;
  const r = byId('results');
  clear(r);
  if (!c) return;
  r.appendChild(
    h(
      'section',
      { class: 'card result-head' },
      h('h2', { id: 'results-title', tabindex: '-1' }, 'Ihr Anhänger ist fertig'),
      editCode !== null ? h('p', { class: 'warn' }, 'Sie haben einen bestehenden Anhänger bearbeitet. Bitte jetzt den Chip neu beschreiben und den Aufdruck neu drucken. Der alte Chip zeigt sonst die alten Angaben.') : null,
      h('p', null, 'Ihr Code (steht auf der Rückseite des Anhängers):'),
      h('p', { class: 'code-display', id: 'code-display' }, formatCode(c.code)),
      h('p', { class: 'help' }, 'Der Code steht nicht im Link und nicht im QR-Code. Er wird nur aufgedruckt.'),
    ),
  );
  r.appendChild(printSection(c));
  r.appendChild(nfcSection(c));
  const backup = h(
    'section',
    { class: 'card' },
    h('h2', null, 'Sicherungsblatt'),
    h('p', null, 'Zum Aufbewahren zu Hause: NFC-Link als Text und QR-Code, dazu der Code.'),
    h('p', { class: 'warn' }, 'Wer das Sicherungsblatt hat, kann alle Angaben lesen. Ohne Sicherungsblatt oder auslesbaren Chip lässt sich der Anhänger später nicht bearbeiten.'),
    h('button', { type: 'button', class: 'button button-primary', id: 'btn-backup' }, 'Sicherungsblatt drucken'),
  );
  backup.querySelector('#btn-backup')!.addEventListener('click', () => printNow(backupSheet(c), 'backup'));
  r.appendChild(backup);
  r.appendChild(
    h(
      'section',
      { class: 'card' },
      h('h2', null, 'Checkliste zum Testen'),
      h(
        'ul',
        { class: 'checklist' },
        h('li', null, h('label', null, h('input', { type: 'checkbox' }), ' Anhänger mit einem fremden Handy scannen: Öffnet sich die Notfallansicht?')),
        h('li', null, h('label', null, h('input', { type: 'checkbox' }), ' Den Code eingeben: Erscheinen alle Angaben?')),
        h('li', null, h('label', null, h('input', { type: 'checkbox' }), ' Den QR-Code auf der Rückseite scannen.')),
        h('li', null, h('label', null, h('input', { type: 'checkbox' }), ' Den Cloud-Link in einem privaten Fenster ohne Anmeldung öffnen: Ist die Patientenverfügung zu sehen?')),
      ),
      h('p', { class: 'help' }, 'Diese Checkliste wird nicht gespeichert.'),
    ),
  );
}

function onTemplateChange(): void {
  scheduleUpdate(false);
  if (created) {
    const tid = templateId();
    document.querySelector<HTMLInputElement>(`input[name="result-template"][value="${tid}"]`)!.checked = true;
    byId('result-photo-size').hidden = tid !== 'photo';
    for (const id of ['photo-w', 'photo-h']) inputEl('result-' + id).value = inputEl(id).value;
    byId('template-result').replaceWith(templateContent(created));
  }
}

// ---------------------------------------------------------------------------------------------------------
// Editing an existing tag

async function loadExisting(): Promise<void> {
  const status = byId('edit-status');
  status.className = 'status';
  status.textContent = 'Wird geladen …';
  try {
    const { profile, code } = await loadForEditing(byId<HTMLTextAreaElement>('edit-link').value, byId<HTMLInputElement>('edit-code').value);
    fillProfile(profile);
    editCode = code;
    created = null;
    clear(byId('results'));
    byId('reuse-box').hidden = false;
    status.className = 'status status-ok';
    status.textContent = 'Alle Angaben wurden geladen. Nach dem Ändern „Anhänger erstellen“ antippen. Chip und Aufdruck müssen danach erneuert werden.';
    scheduleUpdate(false);
  } catch (e) {
    status.className = 'status status-error';
    status.textContent =
      e instanceof EditLoadError || e instanceof CodeFormatError
        ? e.message
        : e instanceof WrongCodeError
          ? 'Der Code passt nicht zu diesem Link.'
          : e instanceof FormatError
            ? 'Der Link ist beschädigt.'
            : 'Die Angaben konnten nicht geladen werden.';
  }
}

// ---------------------------------------------------------------------------------------------------------
// Wiring

function wire(): void {
  const formCol = byId('form-col');
  // Choosing a template or its size changes only the print layout, not the data: the tag stays valid.
  const layoutOnly = (t: HTMLInputElement) => t.name === 'template' || t.id === 'photo-w' || t.id === 'photo-h';
  formCol.addEventListener('input', (e) => {
    const t = e.target as HTMLInputElement;
    if (layoutOnly(t)) onTemplateChange();
    else scheduleUpdate(true);
  });
  formCol.addEventListener('change', (e) => {
    const t = e.target as HTMLInputElement;
    if (layoutOnly(t)) onTemplateChange();
    else scheduleUpdate(true);
  });
  byId('btn-example').addEventListener('click', () => {
    fillProfile({ values: exampleValues(), visibility: readVisibility(), qr: readQr(), print: readProfile().print, stand: todayIso() });
    scheduleUpdate(true);
  });
  byId('btn-recommend').addEventListener('click', () => {
    const vis = defaultVisibility();
    for (const k of RECOMMENDED_OPEN) vis[k] = 'open';
    fillVisibility(vis);
    scheduleUpdate(true);
  });
  byId('btn-clear').addEventListener('click', () => {
    fillProfile({ values: {}, visibility: defaultVisibility(), qr: defaultQr(), print: emptyPrint(), stand: todayIso() });
    editCode = null;
    byId('reuse-box').hidden = true;
    scheduleUpdate(true);
  });
  byId('btn-create').addEventListener('click', () => void create());
  byId('btn-load').addEventListener('click', () => void loadExisting());
  byId('tab-open').addEventListener('click', () => setTab('open'));
  byId('tab-all').addEventListener('click', () => setTab('all'));
  for (const id of ['tab-open', 'tab-all']) {
    byId(id).addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const next = previewTab === 'open' ? 'all' : 'open';
        setTab(e.key === 'Home' ? 'open' : e.key === 'End' ? 'all' : next);
        byId(previewTab === 'open' ? 'tab-open' : 'tab-all').focus();
      }
    });
  }
}

function init(): void {
  setUpHelpDialog();
  if (!browserSupported()) {
    root.appendChild(oldBrowserBox());
    return;
  }
  buildPage();
  fillQr(defaultQr());
  wire();
  // Opened with a NFC link ("Für den Besitzer: diesen Anhänger bearbeiten"): put it into the edit panel and
  // remove it from the address bar.
  if (/^#[NQq]/.test(location.hash)) {
    byId<HTMLTextAreaElement>('edit-link').value = location.href;
    (byId('edit-panel') as HTMLDetailsElement).open = true;
    history.replaceState(null, '', location.pathname + location.search);
    byId('edit-code').focus();
  }
  void update();
}

try {
  init();
} catch {
  root.appendChild(errorBox('Fehler', 'Die Seite konnte nicht geladen werden. Bitte neu laden.'));
}
