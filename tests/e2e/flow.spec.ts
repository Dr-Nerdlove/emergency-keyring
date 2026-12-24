import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';

const ORIGIN = 'http://localhost:4173';

/** Texts of the example person that are "Nur mit Code" after "Empfehlung übernehmen". */
const PROTECTED = ['Herzschrittmacher', 'Bluthochdruck', 'Praxis Dr. Testfall', 'Hörgeräte', 'Wohnzimmerschrank', '1BeispielNurErfunden', '14.03.1948', 'Vertrauensperson'];
const OPEN = ['Erika Beispiel (erfunden)', 'Penicillin', 'Ramipril', 'Jonas Beispiel', 'Mira Muster'];

const foreign: string[] = [];
const consoleOutput: string[] = [];

function watchRequests(ctx: BrowserContext) {
  ctx.on('console', (m) => consoleOutput.push(m.text()));
  ctx.on('request', (r) => {
    const u = r.url();
    if (!u.startsWith(ORIGIN) && !u.startsWith('data:') && !u.startsWith('blob:')) foreign.push(u);
  });
}

test.beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
  await prepareZXingModule({ overrides: { wasmBinary: readFileSync(wasm).buffer as ArrayBuffer }, fireImmediately: true });
});

test.afterAll(() => {
  // No request may go to another server, in any test.
  expect(foreign).toEqual([]);
  // Nothing may be written to the console: it could contain codes, links or health data.
  expect(consoleOutput).toEqual([]);
});

async function createExample(page: Page) {
  await page.addInitScript(() => {
    window.print = () => {};
  });
  await page.goto('/erstellen.html');
  await page.getByRole('button', { name: 'Mit Beispieldaten füllen' }).click();
  await page.getByRole('button', { name: 'Empfehlung übernehmen' }).click();
  await expect(page.locator('#nfc-chars')).toBeVisible();
  await page.getByRole('button', { name: 'Anhänger erstellen' }).click();
  await expect(page.locator('#code-display')).toBeVisible({ timeout: 30000 });
  const code = (await page.locator('#code-display').innerText()).trim();
  const link = await page.locator('#nfc-link').inputValue();
  return { code, link };
}

/** Opens the print view of the chosen template and reads the QR code as printed (original size). */
async function printedQr(page: Page): Promise<{ link: string; widthMm: number; lineMm: number; moduleMm: number }> {
  // Read the QR code as the browser draws it (wide window, so the preview is large enough to photograph).
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 1400, height: 1000 });
  // The sticky header could cover the code: take it out of the flow and centre the code before each try.
  await page.locator('.site-header').evaluate((el) => ((el as HTMLElement).style.position = 'static'));
  const qrRect = page.locator('#template-result g.qr rect').first();
  let decoded: Awaited<ReturnType<typeof readBarcodes>> = [];
  for (let attempt = 0; attempt < 3 && !decoded.length; attempt++) {
    await qrRect.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }));
    await page.waitForTimeout(300);
    const b = (await qrRect.boundingBox())!;
    const pad = 16;
    const png = await page.screenshot({ clip: { x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad }, scale: 'device' });
    decoded = await readBarcodes(new Uint8Array(png), { formats: ['QRCode'], tryHarder: true });
  }
  await page.locator('.site-header').evaluate((el) => ((el as HTMLElement).style.position = ''));
  await page.setViewportSize(size);
  // Measure the print view.
  await page.locator('#template-result').getByRole('button', { name: 'Druckansicht in Originalgröße' }).click();
  await page.emulateMedia({ media: 'print' });
  const area = page.locator('#print-area');
  const qr = area.locator('g.qr').first();
  const mm = (px: number) => (px * 25.4) / 96; // 96 CSS px = 1 inch = 25.4 mm
  const qrBox = (await qr.locator('rect').first().boundingBox())!;
  // Distance between the two end ticks of the test line (centre to centre, so the stroke width does not count).
  const ticks = area.locator('g.test-line line');
  const t1 = (await ticks.nth(1).boundingBox())!;
  const t2 = (await ticks.nth(2).boundingBox())!;
  const lineBox = { width: t2.x + t2.width / 2 - (t1.x + t1.width / 2) };
  const moduleMm = Number(await qr.getAttribute('data-module-mm'));
  await page.emulateMedia({ media: 'screen' });
  return { link: decoded[0]?.text ?? '', widthMm: mm(qrBox.width), lineMm: mm(lineBox.width), moduleMm };
}

async function expectNothingStored(page: Page) {
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie])).toEqual([0, 0, '']);
}

async function pageContent(page: Page) {
  return (await page.content()) + (await page.locator('body').innerText());
}

test('create, open the link, see only open data, then all with the code', async ({ page, context }) => {
  watchRequests(context);
  const { code, link } = await createExample(page);
  expect(code).toMatch(/^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  expect(link).toMatch(/^http:\/\/localhost:4173\/#N[A-Za-z0-9_-]+$/);
  expect(link.length).toBeLessThanOrEqual(850);
  // The code is not in the link.
  expect(link).not.toContain(code.replace(/-/g, ''));

  const view = await context.newPage();
  await view.goto(link);
  await expect(view.getByText('Erika Beispiel (erfunden)')).toBeVisible();
  const before = await pageContent(view);
  for (const t of OPEN) expect(before).toContain(t);
  for (const t of PROTECTED) expect(before, t).not.toContain(t);
  await expect(view.getByText('Angaben des Patienten, nicht ärztlich geprüft.')).toBeVisible();
  await expect(view.getByText(/Stand: \d\d\.\d\d\.\d{4}/)).toBeVisible();
  // Phone numbers can be tapped.
  await expect(view.locator('a[href="tel:03023125101"]')).toHaveCount(1);

  // Wrong code
  await view.getByLabel('Code vom Anhänger eingeben').fill('AAAA-AAAA-AAAA');
  await view.getByRole('button', { name: 'Geschützte Angaben anzeigen' }).click();
  await expect(view.getByText('Der Code passt nicht.', { exact: false })).toBeVisible({ timeout: 20000 });
  expect(await pageContent(view)).not.toContain('Herzschrittmacher');

  // Right code, typed sloppily: lower case, spaces, O instead of 0
  await view.getByLabel('Code vom Anhänger eingeben').fill(code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o'));
  await view.getByRole('button', { name: 'Geschützte Angaben anzeigen' }).click();
  await expect(view.getByText('Code richtig: Alle Angaben werden angezeigt.')).toBeVisible({ timeout: 20000 });
  const after = await pageContent(view);
  for (const t of [...OPEN, 'Herzschrittmacher', 'Praxis Dr. Testfall', 'Hörgeräte', 'Wohnzimmerschrank', '14.03.1948']) expect(after).toContain(t);
  const directive = view.getByRole('link', { name: 'Patientenverfügung öffnen (Kopie)' });
  await expect(directive).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(directive).toHaveAttribute('href', /^https:\/\/drive\.google\.com\/file\/d\/1BeispielNurErfunden/);
  await expect(view.getByText('Ziel-Webseite: drive.google.com')).toBeVisible();

  await expectNothingStored(page);
  await expectNothingStored(view);

  // Reloading keeps the data; "Ansicht beenden" clears the page and the address.
  await view.reload();
  await expect(view.getByText('Erika Beispiel (erfunden)')).toBeVisible();
  await view.getByRole('button', { name: 'Ansicht beenden' }).first().click();
  await expect(view.getByText('Ansicht beendet')).toBeVisible();
  expect(new URL(view.url()).hash).toBe('');
  expect(await view.locator('body').innerText()).not.toContain('Erika');
});

test.describe('printed QR code', () => {
  test.use({ deviceScaleFactor: 4 });

test('the printed QR code reads back as the QR link and prints at the size shown', async ({ page, context }) => {
  watchRequests(context);
  const { code } = await createExample(page);
  for (const tpl of ['photo', 'card']) {
    await page.locator(`input[name="template"][value="${tpl}"]`).check();
    const result = page.locator('#template-result');
    await expect(result).toContainText(tpl === 'card' ? 'Karte' : 'Foto-Anhänger');
    const shown = await result.getByText(/QR-Code auf dieser Vorlage/).innerText();
    const shownMm = parseFloat(/: ([\d,]+) mm breit/.exec(shown)![1].replace(',', '.'));

    // The SVG file has the original size in millimetres too.
    const [download] = await Promise.all([page.waitForEvent('download'), result.getByRole('button', { name: 'Als SVG herunterladen' }).click()]);
    const svgText = readFileSync(await download.path(), 'utf8');
    expect(svgText).toContain('width="190mm"');
    expect(svgText).toContain('height="277mm"');
    expect(svgText).toContain('viewBox="0 0 190 277"');
    const svgQrMm = Number(/data-width-mm="([\d.]+)"/.exec(svgText)![1]);
    expect(Math.abs(svgQrMm - shownMm)).toBeLessThan(0.051);

    const printed = await printedQr(page);
    const qrLink = printed.link;
    expect(qrLink).toMatch(/^http:\/\/localhost:4173\/#Q[0-9A-Z]+$/);
    expect(qrLink).not.toContain(code.replace(/-/g, ''));
    expect(Math.abs(printed.widthMm - shownMm)).toBeLessThan(0.06);
    expect(Math.abs(printed.lineMm - 50)).toBeLessThan(0.05);
    expect(printed.moduleMm).toBeGreaterThanOrEqual(tpl === 'card' ? 0.4 : 0.33);

    // The QR link opens the view and says that more is on the chip.
    const view = await context.newPage();
    await view.goto(qrLink);
    await expect(view.getByText('Erika Beispiel (erfunden)')).toBeVisible();
    await expect(view.getByText('Weitere Angaben sind auf dem NFC-Chip gespeichert.')).toBeVisible();
    await view.getByLabel('Code vom Anhänger eingeben').fill(code);
    await view.getByRole('button', { name: 'Geschützte Angaben anzeigen' }).click();
    await expect(view.getByRole('link', { name: 'Patientenverfügung öffnen (Kopie)' })).toBeVisible({ timeout: 20000 });
    await view.close();
  }
});

});

test.describe('editing', () => {
  test.use({ deviceScaleFactor: 4 });

test('editing: the QR link is refused, the NFC link restores all fields', async ({ page, context }) => {
  watchRequests(context);
  const { code, link } = await createExample(page);
  await page.locator('input[name="template"][value="card"]').check();
  const qrLink = (await printedQr(page)).link;
  expect(qrLink).toContain('#Q');

  const edit = await context.newPage();
  await edit.goto('/erstellen.html');
  await edit.locator('#edit-panel summary').click();
  await edit.getByLabel('NFC-Link').fill(qrLink);
  await edit.getByLabel('Code vom Anhänger').fill(code);
  await edit.getByRole('button', { name: 'Angaben laden' }).click();
  await expect(edit.locator('#edit-status')).toContainText('Link aus dem QR-Code');
  await expect(edit.locator('#f-diagnoses')).toHaveValue('');

  await edit.getByLabel('NFC-Link').fill(link);
  await edit.getByRole('button', { name: 'Angaben laden' }).click();
  await expect(edit.locator('#edit-status')).toContainText('Alle Angaben wurden geladen', { timeout: 20000 });
  await expect(edit.locator('#f-diagnoses')).toHaveValue(/Herzschrittmacher/);
  await expect(edit.locator('#f-name')).toHaveValue('Erika Beispiel (erfunden)');
  await expect(edit.locator('input[name="vis-name"][value="open"]')).toBeChecked();
  await expect(edit.locator('input[name="vis-diagnoses"][value="code"]')).toBeChecked();
  await expect(edit.locator('#reuse-code')).toBeChecked();
});

});

test('clear messages for damaged links, switched-off JavaScript and the start page', async ({ page, browser }) => {
  watchRequests(page.context());
  await page.goto('/#NAQAB');
  await expect(page.getByRole('heading', { name: 'Link beschädigt' })).toBeVisible();
  await page.goto('/#Qxyz');
  await expect(page.getByRole('heading', { name: 'Link beschädigt' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Anhänger erstellen' })).toBeVisible();
  await expect(page.getByText('Testversion – nur erfundene Daten eingeben')).toBeVisible();
  for (const p of ['/', '/erstellen.html', '/hilfe.html', '/impressum.html']) {
    await page.goto(p);
    await expect(page.locator('.test-banner')).toHaveText('Testversion – nur erfundene Daten eingeben');
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    await expect(page.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute('content', /connect-src 'none'/);
  }
  const noJs = await browser.newContext({ javaScriptEnabled: false });
  watchRequests(noJs);
  const p2 = await noJs.newPage();
  await p2.goto(ORIGIN + '/#NAQAB');
  await expect(p2.getByRole('heading', { name: 'JavaScript ist ausgeschaltet' })).toBeVisible();
  await noJs.close();
});

test('long inputs: every printed text stays inside its piece in the real browser rendering', async ({ page, context }) => {
  watchRequests(context);
  await createExample(page);
  await page.locator('#kw-1').fill('WWWWWWWWWWWW WWWWWWWWWWW');
  await page.locator('#kw-2').fill('ÄÖÜ-ÄÖÜ-ÄÖÜ-ÄÖÜ-ÄÖÜ-ÄÖÜ');
  await page.locator('#print-directive').check();
  await page.locator('#print-phone').check();
  await page.locator('#f-contact1-phone').fill('+49 (0) 30 23125 101 / 0171 999 888 777');
  await page.getByRole('button', { name: 'Anhänger erstellen' }).click();
  await expect(page.locator('#code-display')).toBeVisible({ timeout: 30000 });
  for (const tpl of ['photo', 'round', 'card']) {
    await page.locator(`input[name="template"][value="${tpl}"]`).check();
    const sheet = page.locator('#template-result svg.sheet');
    await expect(sheet).toBeVisible();
    const problems = await sheet.evaluate((svg: SVGSVGElement) => {
      const out: string[] = [];
      for (const g of Array.from(svg.querySelectorAll('g[data-piece]'))) {
        const piece = g.querySelector('.cut-line') as SVGGraphicsElement;
        const pb = piece.getBBox();
        for (const t of Array.from(g.querySelectorAll('text'))) {
          const b = (t as SVGTextElement).getBBox();
          // getBBox includes the font's full line height; allow for that above and below.
          const slack = parseFloat(t.getAttribute('font-size') || '0') * 0.25;
          if (b.x < pb.x - 0.01 || b.x + b.width > pb.x + pb.width + 0.01 || b.y < pb.y - slack || b.y + b.height > pb.y + pb.height + slack) {
            out.push(`${g.getAttribute('data-piece')}: "${t.textContent}"`);
          }
        }
      }
      return out;
    });
    expect(problems, tpl).toEqual([]);
    const errors = await page.locator('#template-result .template-error').count();
    if (errors > 0) await expect(page.locator('#btn-print')).toBeDisabled();
  }
});

test('form: safe defaults, warnings, preview and the chip limit', async ({ page }) => {
  watchRequests(page.context());
  await page.goto('/erstellen.html');
  // Everything starts as "Nur mit Code".
  expect(await page.locator('input[name^="vis-"][value="code"]:checked').count()).toBe(13);
  expect(await page.locator('input[name^="vis-"][value="open"]:checked').count()).toBe(0);

  // Showing the cloud link at once gives a warning, but is allowed.
  await page.locator('#f-cloudLink').fill('https://example.org/x.pdf');
  await expect(page.locator('#cloud-open-warn')).toBeHidden();
  await page.locator('input[name="vis-cloudLink"][value="open"]').check();
  await expect(page.locator('#cloud-open-warn')).toBeVisible();
  await expect(page.locator('#btn-create')).toBeEnabled();

  // A postal address gives a warning.
  await page.locator('#f-note').fill('Bitte laut sprechen');
  await expect(page.locator('#addr-note')).toBeHidden();
  await page.locator('#f-note').fill('Schlüssel in der Musterstraße 12');
  await expect(page.locator('#addr-note')).toBeVisible();
  await page.locator('#f-directive-location').fill('12345 Musterstadt');
  await expect(page.locator('#addr-directive')).toBeVisible();

  // The preview shows protected entries only on the tab "Mit Code".
  await expect(page.locator('#preview')).toContainText('Weitere Angaben sind geschützt');
  await expect(page.locator('#preview')).not.toContainText('Musterstraße');
  await page.getByRole('tab', { name: 'Mit Code' }).click();
  await expect(page.locator('#preview')).toContainText('Musterstraße');

  // Too much for the chip: creating is blocked and the biggest entry is named.
let seed = 7;
  const random = Array.from({ length: 950 }, () => ((seed = (seed * 48271) % 2147483647) % 36).toString(36)).join('');
  await page.locator('#f-medications').fill(random + random.toUpperCase().slice(0, 40));
  await page.locator('#f-diagnoses').fill(random.split('').reverse().join('').slice(0, 400));
  await expect(page.locator('#nfc-over')).toContainText('Medikamente');
  await expect(page.locator('#btn-create')).toBeDisabled();
});

test('markup in the data is shown as plain text, never interpreted', async ({ page, context }) => {
  watchRequests(context);
  const evil = '<b class="evil">fett</b><img class="evil" src="x">';
  await page.goto('/erstellen.html');
  for (const id of ['name', 'allergies', 'note', 'contact1-name', 'directive-location']) await page.locator(`#f-${id}`).fill(evil);
  await page.locator('input[name="vis-name"][value="open"]').check();
  await page.getByRole('button', { name: 'Anhänger erstellen' }).click();
  await expect(page.locator('#code-display')).toBeVisible({ timeout: 30000 });
  const code = await page.locator('#code-display').innerText();
  const view = await context.newPage();
  await view.goto(await page.locator('#nfc-link').inputValue());
  await view.getByLabel('Code vom Anhänger eingeben').fill(code);
  await view.getByRole('button', { name: 'Geschützte Angaben anzeigen' }).click();
  await expect(view.locator('.unlocked')).toBeVisible({ timeout: 20000 });
  await expect(view.locator('.person-name')).toHaveText(evil);
  await expect(view.locator('.note .text-block')).toHaveText(evil);
  await expect(view.locator('.evil')).toHaveCount(0);
  await expect(page.locator('.evil')).toHaveCount(0);
});

test('after creating, all print templates can be switched back and forth without changing the tag', async ({ page }) => {
  watchRequests(page.context());
  const { code, link } = await createExample(page);
  const choice = page.getByRole('group', { name: 'Druckvorlage wählen' });
  const result = page.locator('#template-result');
  await expect(choice.getByRole('radio')).toHaveCount(3);
  await expect(choice.getByRole('radio', { name: 'Foto-Anhänger' })).toBeChecked();
  for (const [name, id, title] of [
    ['Karte', 'card', 'Karte 85,6'],
    ['Foto-Anhänger', 'photo', 'Foto-Anhänger zum Selbstbefüllen'],
    ['Rund, 30 mm', 'round', '30 mm rund'],
    ['Foto-Anhänger', 'photo', 'Foto-Anhänger zum Selbstbefüllen'],
  ]) {
    await choice.getByRole('radio', { name }).check();
    await expect(result.locator('h3')).toContainText(title);
    await expect(page.locator(`input[name="template"][value="${id}"]`)).toBeChecked();
    // Same tag: neither the code nor the link changed.
    expect((await page.locator('#code-display').innerText()).trim()).toBe(code);
    expect(await page.locator('#nfc-link').inputValue()).toBe(link);
    await expect(page.locator('#result-photo-size')).toBeVisible({ visible: id === 'photo' });
  }
  // With the arrow keys: the focus stays on the choice.
  await choice.getByRole('radio', { name: 'Foto-Anhänger' }).focus();
  await page.keyboard.press('ArrowRight');
  await expect(choice.getByRole('radio', { name: 'Rund, 30 mm' })).toBeFocused();
  await expect(result.locator('h3')).toContainText('30 mm rund');
  // The choice in the form above changes the result too.
  await page.locator('input[name="template"][value="photo"]').check();
  await expect(choice.getByRole('radio', { name: 'Foto-Anhänger' })).toBeChecked();
  // The size can be changed here as well, in step with the form.
  await page.locator('#result-photo-w').fill('40');
  await expect(result.locator('h3')).toContainText('40,0 × 50,0 mm');
  await expect(page.locator('#photo-w')).toHaveValue('40');
  expect(await page.locator('#nfc-link').inputValue()).toBe(link);
});

test('a jump mark in the address is not mistaken for a tag link', async ({ page }) => {
  watchRequests(page.context());
  await page.goto('/erstellen.html#status-title');
  await expect(page.locator('#btn-create')).toBeVisible();
  await expect(page.locator('#edit-link')).toHaveValue('');
  await expect(page.locator('#edit-panel')).not.toHaveAttribute('open', '');
  await page.goto('/#x'); // leave the page, so that the next address is loaded anew
  await page.goto('/erstellen.html#NABC');
  await expect(page.locator('#edit-link')).toHaveValue(/#NABC$/);
});

test('the help link is once in the header of every page, but not in the paramedic view', async ({ page, context }) => {
  watchRequests(context);
  for (const p of ['/', '/erstellen.html', '/impressum.html', '/hilfe.html']) {
    await page.goto(p);
    await expect(page.locator('main h1').first()).toBeVisible();
    const links = page.locator('a[href*="hilfe.html"]:visible');
    await expect(links).toHaveCount(p === '/hilfe.html' ? 0 : 1);
    if (p !== '/hilfe.html') await expect(page.locator('.site-header a[href*="hilfe.html"]')).toBeVisible();
  }
  const { link } = await createExample(page);
  const view = await context.newPage();
  await view.goto(link);
  await expect(view.locator('.person-name')).toBeVisible();
  await expect(view.locator('a[href*="hilfe.html"]:visible')).toHaveCount(0);
  await view.locator('#end-view').click();
  await expect(view.locator('#help-link')).toBeVisible();
  await expect(view.locator('#end-view')).toBeHidden();
});

test('the form shows the help in a window that closes without losing any input', async ({ page, context }) => {
  watchRequests(context);
  await page.goto('/hilfe.html');
  const text = (s: string) => page.locator(s).evaluate((el) => Array.from(el.querySelectorAll('section'), (x) => x.textContent!.replace(/\s+/g, ' ')).join(''));
  const onPage = await text('main');
  expect(onPage).toContain('Freigabelink');

  await page.goto('/');
  await page.goto('/erstellen.html');
  await page.locator('#f-name').fill('Erika Beispiel (erfunden)');
  const dialog = page.getByRole('dialog', { name: 'Hilfe' });
  const url = page.url();
  const close: [string, () => Promise<unknown>][] = [
    ['button', () => dialog.getByRole('button', { name: 'Schließen' }).click()],
    ['Escape key', () => page.keyboard.press('Escape')],
    ['click next to the window', () => page.mouse.click(3, 300)],
    ['back button', () => page.goBack()],
  ];
  for (const [how, action] of close) {
    await expect(dialog, how).toBeHidden();
    await page.locator('#help-link').click();
    await expect(dialog, how).toBeVisible();
    // The same help as on the help page; its table of contents scrolls inside the window.
    expect(await text('#help-body')).toBe(onPage);
    await expect(dialog.locator('#drucken')).not.toBeInViewport();
    await dialog.getByRole('link', { name: 'Richtig drucken' }).click();
    await expect(dialog.locator('#drucken h2')).toBeInViewport();
    await action();
    await expect(dialog, how).toBeHidden();
    await expect(page.locator('#f-name')).toHaveValue('Erika Beispiel (erfunden)');
    await expect.poll(() => page.evaluate(() => history.state), how).toBeNull();
    expect(page.url()).toBe(url);
  }
  expect(context.pages()).toHaveLength(1);
  // No history entries are left behind: one step back leads to the page before the form.
  await page.goBack();
  expect(new URL(page.url()).pathname).toBe('/');
});
