import { describe, expect, it } from 'vitest';
import { Reader, Writer } from '../../src/core/bytes';
import { cloudLinkSize, readCloudLink, safeHttpsUrl, writeCloudLink } from '../../src/core/cloud';

function roundTrip(url: string): string {
  const w = new Writer();
  writeCloudLink(w, url);
  const r = new Reader(w.finish());
  const out = readCloudLink(r);
  r.expectEnd();
  return out;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

describe('cloud link shortening', () => {
  it('stores Google Drive links compactly and expands them to exactly the same link', () => {
    const urls = [
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=drive_link',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view',
      'https://drive.google.com/file/d/0B-_aZ09xyzXYZ0B-_aZ09/preview',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345',
    ];
    for (const u of urls) {
      expect(roundTrip(u)).toBe(u);
    }
    // 33-character id: 1 kind + 1 flags + 1 length + 25 bytes
    expect(cloudLinkSize(urls[0])).toBe(28);
    expect(cloudLinkSize(urls[0])).toBeLessThan(urls[0].length / 2);
  });
  it('round-trips random Drive ids of all lengths', () => {
    for (let len = 10; len <= 100; len++) {
      const b = new Uint8Array(len);
      crypto.getRandomValues(b);
      const id = Array.from(b, (x) => B64[x & 63]).join('');
      const u = `https://drive.google.com/file/d/${id}/view?usp=sharing`;
      expect(roundTrip(u)).toBe(u);
      expect(cloudLinkSize(u)).toBeLessThan(u.length);
    }
  });
  it('keeps the part after # of Proton Drive links', () => {
    const u = 'https://drive.proton.me/urls/AB12CD34EF#xYz987AbC654';
    expect(roundTrip(u)).toBe(u);
    expect(cloudLinkSize(u)).toBeLessThan(u.length - 20);
  });
  it('stores unknown or unusual links unchanged', () => {
    for (const u of [
      'https://example.org/meine-verfuegung.pdf',
      'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing&resourcekey=0-abc',
      'https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWxYz012345',
      'https://DRIVE.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view',
      'https://nextcloud.example.net/s/AbCdEf?x=ä',
    ]) {
      expect(roundTrip(u)).toBe(u);
    }
    expect(cloudLinkSize('https://example.org/x')).toBe(2 + 'https://example.org/x'.length);
  });
  it('accepts only https links without user names for display', () => {
    expect(safeHttpsUrl('https://drive.google.com/x')?.hostname).toBe('drive.google.com');
    expect(safeHttpsUrl('http://drive.google.com/x')).toBeNull();
    expect(safeHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpsUrl('https://user:pw@evil.example/')).toBeNull();
    expect(safeHttpsUrl('nonsense')).toBeNull();
  });
});
