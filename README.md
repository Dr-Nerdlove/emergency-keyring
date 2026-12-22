# Notfall-Anhänger (working title)

A static website that lets patients put their emergency information on a key ring tag: on an **NFC chip**,
with a few printed words for a quick look and a small **QR code** as a fallback. Paramedics scan the tag
and see the information in the browser, without an app and without an account. A living will ("Patienten­verfügung")
stays as a PDF in the patient's own cloud and is only linked.

**The promise: for every entry, the patient decides whether it is visible at once or only with the code
printed on the tag.**

> **Test version.** Every page shows "Testversion – nur erfundene Daten eingeben". Enter invented data only.
> The pages are marked `noindex`.

The user interface is German.

## How it works

- No backend, no database, no accounts, no tracking. All data is in the link after the `#`, which browsers
  never send to the server.
- Entries marked "Nur mit Code" are encrypted in the browser (Web Crypto API): AES-256-GCM with a key and IV
  derived from the code by PBKDF2-SHA-256 with 600,000 iterations and a fresh random salt for every record.
- The NFC chip and the QR code hold separate records (own salt, same code). The QR record contains only the
  entries the patient ticked ("Auch im QR-Code"); the link to the living will is always included.
- The code (`XXXX-XXXX-XXXX`, 12 characters) is printed on the tag. It is never part of a link or QR code.

What the protection can and cannot do is explained honestly on the help page (`hilfe.html`): whoever finds the
tag also has the code; a lost tag cannot be blocked; accesses are not logged.

## Pages

| File | Purpose |
| --- | --- |
| `index.html` | Start page; with data in the link the paramedic view opens at once |
| `erstellen.html` | Create or edit a tag, live preview, print templates, NFC writing, backup sheet |
| `hilfe.html` | Sharing links for Google Drive and Proton Drive, limits of the protection, building the photo tag |
| `impressum.html` | Placeholder for legal notice and privacy policy (**still open**) |

## Link format (version 1)

- NFC: `https://<address>/#N<data in base64url, no padding>` (at most 850 characters, chip NTAG216)
- QR: `https://<address>/#Q<data in base36, only 0-9 and A-Z>`; the QR code has two segments: the address in
  byte mode, the rest in the much denser alphanumeric mode.

Binary data: version byte (1), length of the open part (2 bytes), open part (header byte + entries), and if
there are protected entries: salt (16 bytes) and ciphertext with 16-byte tag. Version byte, length and open
part are the authenticated additional data. Entries are stored as lists in a fixed order; known cloud links
(Google Drive, Proton Drive and others) are stored in a compact form that expands to exactly the same link.
See `src/core/record.ts`, `src/core/codec.ts` and `src/core/cloud.ts`.

**Printed tags must stay readable forever.** A changed format gets a new version number; version 1 stays
readable. `tests/fixtures/v1-links.json` holds fixed version 1 links that the tests must always open.

## The address on the tags

The links on all tags point to `https://dr-nerdlove.github.io/emergency-keyring/` (`LINK_BASE_URL` in
`src/config.ts`, the only place). This address is written onto every chip and QR code and can never be changed
afterwards. The project deliberately stays on this GitHub address instead of an own domain: it costs nothing,
cannot expire and cannot be bought by someone else.

**It depends on the account and repository names, so for printed tags to keep working:**

- never rename the GitHub account `Dr-Nerdlove` or the repository `emergency-keyring`,
- never delete the repository, make it private or switch GitHub Pages off,
- never change `LINK_BASE_URL`.

The site itself also works under an own domain (all paths are relative). If an own domain is ever wanted,
check first that the old address still opens existing tags, and keep a domain renewed for many years: an
expired domain could be bought by someone else, and every tag would then point to their site.

The working title "Notfall-Anhänger" and the test mode (`TEST_MODE`) are also set in `src/config.ts`.

## Publishing on GitHub Pages

1. On GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. Every push to `main` runs `.github/workflows/pages.yml`: unit tests, build, browser tests, then publishing.
   Pull requests run the tests and the build only.

## Development

Requirements: Node.js 22.

```sh
npm ci
npm run dev          # local development server (without the security policy)
npm test             # unit tests (Vitest)
npm run build        # type check and build into dist/
npx playwright install chromium   # once
npm run test:e2e     # browser tests against the built site
npm run samples      # example print files in docs/samples/
```

Tests cover: round trip with umlauts, wrong code, changed open part, damaged links, code normalisation,
cloud link shortening, space limits, the fixed version 1 links, protected entries not readable anywhere in the
links or on the page before the code is entered, every check on untrusted links, markup in the data shown as plain
text, safe defaults and warnings in the form, nothing written to browser storage or the console, the QR code read back from simulated phone photos (tilted,
blurred, noisy) and its printed size, long inputs on all three print templates, editing only with the NFC link,
and that the browser makes no request to any other server.

Every push and pull request is also scanned for secrets (passwords, keys, tokens) with gitleaks
(`.github/workflows/secret-scan.yml`).

**Not tested automatically:** writing NFC chips and scanning real printed tags. See `docs/samples/` for example
print files and the test steps.

## Ideas for later (not in this version)

Server, accounts, PDF upload, access log, blocking a lost tag, native app, more languages.

## Licence

GNU Affero General Public License v3.0, see `LICENSE`.
