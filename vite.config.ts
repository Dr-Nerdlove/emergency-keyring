import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import { APP_NAME, TEST_BANNER_TEXT, TEST_MODE } from './src/config.ts';

const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "font-src 'none'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "manifest-src 'none'",
  "media-src 'none'",
  "worker-src 'none'",
].join('; ');

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Fills the placeholders in the HTML files from src/config.ts and adds the security headers. */
function pagePlaceholders(isBuild: boolean): Plugin {
  return {
    name: 'page-placeholders',
    transformIndexHtml(html) {
      const banner = TEST_MODE ? `<div class="test-banner" role="note">${esc(TEST_BANNER_TEXT)}</div>` : '';
      // The dev server injects styles with JavaScript, which a strict policy would block; the policy is
      // therefore only added to the built pages (which the browser tests use).
      const csp = isBuild ? `<meta http-equiv="Content-Security-Policy" content="${CSP}">` : '';
      const help = readFileSync(resolve(import.meta.dirname, 'src/help-content.html'), 'utf8').replace(/^<!--.*?-->\n/, '');
      return html.replace('<!--HELP_CONTENT-->', () => help).replaceAll('%APP_NAME%', esc(APP_NAME)).replace('<!--TEST_BANNER-->', banner).replace('<!--CSP-->', csp);
    },
  };
}

export default defineConfig(({ command }) => ({
  base: './',
  plugins: [pagePlaceholders(command === 'build')],
  build: {
    target: 'es2020',
    sourcemap: false,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        index: resolve(import.meta.dirname, 'index.html'),
        erstellen: resolve(import.meta.dirname, 'erstellen.html'),
        hilfe: resolve(import.meta.dirname, 'hilfe.html'),
        impressum: resolve(import.meta.dirname, 'impressum.html'),
      },
    },
  },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    testTimeout: 60000,
  },
}));
