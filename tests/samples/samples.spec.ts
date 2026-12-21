// Makes the example print files in docs/samples (run with "npm run samples"). Not part of the normal tests.
// The site is opened on 127.0.0.2, so the editor uses the configured public address (LINK_BASE_URL) for the
// links instead of the local test address: the samples can be scanned once the site is published.
import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from '@playwright/test';
import { prepareZXingModule, readBarcodes } from 'zxing-wasm/reader';
import { LINK_BASE_URL } from '../../src/config';
import { QUIET_ZONE, qrForQrLink, qrPathData } from '../../src/core/qr';

const URL_BASE = 'http://127.0.0.2:4175/';
const OUT = 'docs/samples/';
let server: ChildProcess;

test.skip(!process.env.MAKE_SAMPLES, 'only with npm run samples');
test.use({ deviceScaleFactor: 4, viewport: { width: 1400, height: 1000 } });

test.beforeAll(async () => {
  server = spawn('npx', ['vite', 'preview', '--host', '127.0.0.2', '--port', '4175', '--strictPort', '--bypass-lock'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 2500));
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
  await prepareZXingModule({ overrides: { wasmBinary: readFileSync(wasm).buffer as ArrayBuffer }, fireImmediately: true });
});

test.afterAll(() => {
  server.kill();
});

function qrTestSheet(link: string, code: string): string {
  const m = qrForQrLink(link);
  const n = m.size + 2 * QUIET_ZONE;
  const path = qrPathData(m);
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const font = "font-family=\"Arial, Helvetica, 'Liberation Sans', sans-serif\"";
  const qr = (x: number, y: number, mm: number) =>
    `<g transform="translate(${x} ${y}) scale(${mm})"><rect width="${n}" height="${n}" fill="#fff"/><path d="${path}" fill="#000" shape-rendering="crispEdges"/></g>` +
    `<text x="${x}" y="${y + n * mm + 6}" font-size="3.6" font-weight="bold" ${font}>${String(mm).replace('.', ',')} mm je Modul: ${(n * mm).toFixed(1).replace('.', ',')} mm breit</text>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="190mm" height="277mm" viewBox="0 0 190 277">
<rect width="190" height="277" fill="#fff"/>
<text x="10" y="12" font-size="5" font-weight="bold" ${font}>QR-Testseite (Beispieldaten, erfunden)</text>
<text x="10" y="20" font-size="3.4" ${font}>Mit 100 % drucken, nicht „an Seite anpassen“. Dann beide QR-Codes mit Android und iPhone scannen.</text>
<text x="10" y="26" font-size="3.4" ${font}>Code zum Entsperren: ${esc(code)} – QR-Version ${m.version}, Fehlerkorrektur M</text>
${qr(10, 40, 0.33)}
${qr(105, 40, 0.4)}
<g stroke="#000" stroke-width="0.3"><line x1="10" y1="255" x2="60" y2="255"/><line x1="10" y1="252" x2="10" y2="258"/><line x1="60" y1="252" x2="60" y2="258"/></g>
<text x="65" y="256.2" font-size="3.4" font-weight="bold" ${font}>Prüflinie: genau 50 mm</text>
</svg>
`;
}

test('make example print files', async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(URL_BASE + 'erstellen.html');
  await page.getByRole('button', { name: 'Mit Beispieldaten füllen' }).click();
  await page.getByRole('button', { name: 'Empfehlung übernehmen' }).click();
  await page.locator('#kw-1').fill('PENICILLIN-ALLERGIE');
  await page.locator('#kw-2').fill('DIABETES');
  await page.locator('#print-directive').check();
  await page.locator('#print-phone').check();
  await page.getByRole('button', { name: 'Anhänger erstellen' }).click();
  await expect(page.locator('#code-display')).toBeVisible({ timeout: 30000 });
  const code = (await page.locator('#code-display').innerText()).trim();
  const nfcLink = await page.locator('#nfc-link').inputValue();
  expect(nfcLink.startsWith(LINK_BASE_URL + '#N')).toBe(true);
  const names = { photo: 'foto-anhaenger-35x50.svg', round: 'rund-30mm.svg', card: 'karte-85x54.svg' } as const;
  let qrLink = '';
  for (const t of ['photo', 'round', 'card'] as const) {
    await page.locator(`input[name="template"][value="${t}"]`).check();
    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#btn-svg').click()]);
    writeFileSync(OUT + names[t], readFileSync(await dl.path()));
    if (t === 'card') {
      const rect = page.locator('#template-result g.qr rect').first();
      await rect.scrollIntoViewIfNeeded();
      const b = (await rect.boundingBox())!;
      const png = await page.screenshot({ clip: { x: b.x - 12, y: b.y - 12, width: b.width + 24, height: b.height + 24 }, scale: 'device' });
      qrLink = (await readBarcodes(new Uint8Array(png), { formats: ['QRCode'], tryHarder: true }))[0].text;
    }
  }
  expect(qrLink.startsWith(LINK_BASE_URL + '#Q')).toBe(true);
  writeFileSync(OUT + 'qr-testseite.svg', qrTestSheet(qrLink, code));
  writeFileSync(
    OUT + 'links.txt',
    `Example tag with invented data. Code: ${code}\n\nNFC link (write this to the chip):\n${nfcLink}\n\nQR link:\n${qrLink}\n`,
  );
});
