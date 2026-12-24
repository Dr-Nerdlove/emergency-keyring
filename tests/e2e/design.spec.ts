// Light and dark design: both follow the setting of the device, and all texts meet WCAG AA in both.
import { expect, test, type Page } from '@playwright/test';

/** Texts and controls whose contrast is below WCAG AA (4.5, large text 3; borders of input fields 3). */
async function lowContrast(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const parse = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
    const lum = ([r, g, b]: number[]) => {
      const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    };
    const ratio = (a: number[], b: number[]) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
    const background = (el: Element | null): number[] => {
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c.length === 3 || c[3] === 1) return c.slice(0, 3);
      }
      return parse(getComputedStyle(document.documentElement).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches ? 'rgb(18,18,18)' : 'rgb(255,255,255)');
    };
    const out: string[] = [];
    let checked = 0;
    for (const el of Array.from(document.body.querySelectorAll('*'))) {
      if (el.closest('svg, noscript, .sr-only, #print-area') || !(el as HTMLElement).offsetParent || (el as HTMLButtonElement).disabled) continue;
      const s = getComputedStyle(el);
      const field = el.matches('textarea, select, input:not([type=radio]):not([type=checkbox])');
      const text = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent!.trim() !== '');
      if (!field && !text) continue;
      checked++;
      const size = parseFloat(s.fontSize);
      const need = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700) ? 3 : 4.5;
      const bg = background(el);
      const r = ratio(parse(s.color), bg);
      const label = `${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
      if (r < need) out.push(`${label}: ${r.toFixed(2)}`);
      if (field && ratio(parse(s.borderTopColor), background(el.parentElement)) < 3) out.push(`${label}: border`);
    }
    if (checked < 5) out.push(`only ${checked} texts checked`);
    return out;
  });
}

const brightness = (page: Page, selector: string) =>
  page.locator(selector).first().evaluate((el) => (getComputedStyle(el).backgroundColor.match(/\d+/g) ?? []).slice(0, 3).reduce((s, v) => s + Number(v), 0) / 3);

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} design`, () => {
    test.use({ colorScheme: scheme });

    test('start, help, form, result and paramedic view are readable', async ({ page, context }) => {
      for (const p of ['/', '/hilfe.html', '/impressum.html', '/#NAQAB']) {
        await page.goto('/hilfe.html');
        await page.goto(p);
        await expect(page.locator('main')).toBeVisible();
        expect(await lowContrast(page), p).toEqual([]);
      }

      await page.goto('/erstellen.html');
      // The device setting decides.
      const card = await brightness(page, '.card');
      if (scheme === 'dark') expect(card).toBeLessThan(60);
      else expect(card).toBeGreaterThan(240);

      await page.locator('#help-link').click();
      await expect(page.locator('#help-dialog')).toBeVisible();
      expect(await lowContrast(page), 'help window').toEqual([]);
      await page.locator('#help-close').click();

      await page.locator('#edit-panel summary').click();
      await page.getByRole('button', { name: 'Angaben laden' }).click();
      await expect(page.locator('#edit-status')).toHaveClass(/status-error/);
      await page.getByRole('button', { name: 'Mit Beispieldaten füllen' }).click();
      await page.getByRole('button', { name: 'Empfehlung übernehmen' }).click();
      await page.locator('input[name="vis-cloudLink"][value="open"]').check();
      await page.locator('#f-note').fill('Musterstraße 12');
      await expect(page.locator('#addr-note')).toBeVisible();
      await expect(page.locator('#mini-status')).toContainText('NFC');
      await page.getByRole('button', { name: 'Anhänger erstellen' }).click();
      await expect(page.locator('#code-display')).toBeVisible({ timeout: 30000 });
      expect(await lowContrast(page), 'form and result').toEqual([]);

      // The print sheet and its QR code are black on white in both designs.
      expect(await brightness(page, '.sheet-wrap')).toBe(255);
      await expect(page.locator('#template-result g.qr rect').first()).toHaveCSS('fill', 'rgb(255, 255, 255)');
      await expect(page.locator('#template-result g.qr path').first()).toHaveCSS('fill', 'rgb(0, 0, 0)');

      const view = await context.newPage();
      await view.clock.setFixedTime(new Date(Date.now() + 500 * 86400000)); // also shows the warning for old data
      await view.goto(await page.locator('#nfc-link').inputValue());
      await expect(view.getByText('älter als 12 Monate')).toBeVisible();
      await view.getByLabel('Code vom Anhänger eingeben').fill('ABC');
      await view.getByRole('button', { name: 'Geschützte Angaben anzeigen' }).click();
      await expect(view.locator('.status-error')).toBeVisible();
      expect(await lowContrast(view), 'view, locked').toEqual([]);
      await view.getByLabel('Code vom Anhänger eingeben').fill(await page.locator('#code-display').innerText());
      await view.getByRole('button', { name: 'Geschützte Angaben anzeigen' }).click();
      await expect(view.locator('.unlocked')).toBeVisible({ timeout: 20000 });
      expect(await lowContrast(view), 'view, unlocked').toEqual([]);
      // Allergies stand out from the other entries.
      const color = (s: string) => view.locator(s).evaluate((el) => getComputedStyle(el).backgroundColor);
      expect(await color('.allergies')).not.toBe(await color('.medications'));
    });
  });
}

test('printing uses the light colours, also on a device with the dark design', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark', media: 'print' });
  await page.goto('/hilfe.html');
  expect(await brightness(page, '.card')).toBe(255);
});
