import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import jsQR from 'jsqr';
import { beforeAll, describe, expect, it } from 'vitest';
import { prepareZXingModule, readBarcodesFromImageData } from 'zxing-wasm/reader';
import { MODULE_MM_STANDARD, QUIET_ZONE, qrForQrLink, qrForText, qrWidthMm, type QrMatrix } from '../../src/core/qr';
import { buildRecord, makeLink, recordInput } from '../../src/core/record';
import { layoutTemplate, shapeBox } from '../../src/print/layout';
import { printContent } from '../../src/editor/sizes';
import { CODE, sampleProfile } from '../helpers';

const BASE = 'https://dr-nerdlove.github.io/emergency-keyring/';

// Test-only decoder: ZXing-C++ (as WebAssembly), the reading library behind many scanner apps.
beforeAll(async () => {
  const wasm = createRequire(import.meta.url).resolve('zxing-wasm/reader/zxing_reader.wasm');
  await prepareZXingModule({ overrides: { wasmBinary: readFileSync(wasm).buffer as ArrayBuffer }, fireImmediately: true });
});

async function decodePhoto(p: { data: Uint8ClampedArray; w: number; h: number }): Promise<string | undefined> {
  const image = { data: p.data, width: p.w, height: p.h, colorSpace: 'srgb' } as ImageData;
  const res = await readBarcodesFromImageData(image, { formats: ['QRCode'], tryHarder: true, maxNumberOfSymbols: 1 });
  return res[0]?.text;
}

/** A sharp, straight render for checking the segment modes with jsQR. */
function cleanImage(m: QrMatrix) {
  const s = 6;
  const n = m.size + 2 * QUIET_ZONE;
  const W = n * s;
  const data = new Uint8ClampedArray(W * W * 4);
  for (let y = 0; y < W; y++)
    for (let x = 0; x < W; x++) {
      const r = Math.floor(y / s) - QUIET_ZONE;
      const c = Math.floor(x / s) - QUIET_ZONE;
      const v = r >= 0 && c >= 0 && r < m.size && c < m.size && m.dark[r][c] ? 0 : 255;
      data.set([v, v, v, 255], 4 * (y * W + x));
    }
  return { data, w: W, h: W };
}

/** Deterministic pseudo-random numbers. */
function prng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** Homography mapping the unit square corners to the four given points. */
function homography(pts: [number, number][]): number[] {
  const src = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = pts[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  // Gaussian elimination
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    [b[c], b[p]] = [b[p], b[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k];
      b[r] -= f * b[c];
    }
  }
  return b.map((x, i) => x / A[i][i]);
}

function invert3(m: number[]): number[] {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map((x) => x / det);
}

/**
 * Renders the QR code like a phone photo: tilted in perspective, blurred, unevenly lit and noisy.
 * Returns RGBA pixels for jsQR.
 */
function phonePhoto(m: QrMatrix, seed: number): { data: Uint8ClampedArray; w: number; h: number } {
  const n = m.size + 2 * QUIET_ZONE;
  const dark = (x: number, y: number) => {
    const c = Math.floor(x * n) - QUIET_ZONE;
    const r = Math.floor(y * n) - QUIET_ZONE;
    return r >= 0 && c >= 0 && r < m.size && c < m.size && m.dark[r][c];
  };
  const W = Math.round(n * 7); // about 5 px per module: a rather small QR code in the photo
  const H = W;
  const rand = prng(seed);
  const j = () => (rand() - 0.5) * 0.08 * W;
  // Slightly tilted (perspective) and rotated about 6 degrees.
  const pts: [number, number][] = [
    [0.12 * W + j(), 0.1 * W + j()],
    [0.88 * W + j(), 0.16 * W + j()],
    [0.84 * W + j(), 0.9 * W + j()],
    [0.1 * W + j(), 0.86 * W + j()],
  ];
  const Hm = homography(pts);
  const inv = invert3([Hm[0], Hm[1], Hm[2], Hm[3], Hm[4], Hm[5], Hm[6], Hm[7], 1]);
  let gray = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // 2x2 supersampling
      let s = 0;
      for (const [ox, oy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ]) {
        const X = x + ox;
        const Y = y + oy;
        const zz = inv[6] * X + inv[7] * Y + inv[8];
        const u = (inv[0] * X + inv[1] * Y + inv[2]) / zz;
        const v = (inv[3] * X + inv[4] * Y + inv[5]) / zz;
        const inside = u >= 0 && u < 1 && v >= 0 && v < 1;
        s += inside ? (dark(u, v) ? 40 : 225) : 150;
      }
      gray[y * W + x] = s / 4;
    }
  }
  // Uneven lighting and sensor noise, then the blur of the lens and of the camera's processing.
  for (let i = 0; i < W * H; i++) gray[i] = gray[i] * (0.8 + 0.3 * ((i % W) / W)) + (rand() - 0.5) * 80;
  // Blur: three box blur passes of radius 1 (roughly Gaussian).
  for (let pass = 0; pass < 3; pass++) {
    const out = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let s = 0;
        let c = 0;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            const yy = y + dy;
            if (xx >= 0 && yy >= 0 && xx < W && yy < H) {
              s += gray[yy * W + xx];
              c++;
            }
          }
        out[y * W + x] = s / c;
      }
    }
    gray = out;
  }
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = gray[i] + (rand() - 0.5) * 16; // remaining noise after processing
    data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = v;
    data[4 * i + 3] = 255;
  }
  return { data, w: W, h: H };
}

async function qrLinkFor(open: Parameters<typeof sampleProfile>[0] = undefined) {
  return makeLink(BASE, 'qr', await buildRecord(recordInput(sampleProfile(open), 'qr'), CODE));
}

describe('QR code', () => {
  it('uses a byte segment for the address and an alphanumeric segment for the data', async () => {
    const link = await qrLinkFor();
    const m = qrForQrLink(link);
    const clean = cleanImage(m);
    const res = jsQR(clean.data, clean.w, clean.h);
    expect(res?.data).toBe(link);
    const modes = res!.chunks.map((c) => c.type);
    expect(modes).toEqual(['byte', 'alphanumeric']);
    // Byte mode for everything would need a bigger code.
    expect(m.size).toBeLessThan(qrForText(link).size);
  });

  it('reads back exactly the link from simulated phone photos (tilted, blurred, noisy)', async () => {
    const links = [await qrLinkFor(), await qrLinkFor(['name', 'contact1'])];
    // A larger record: everything in the QR code.
    const p = sampleProfile();
    for (const k of Object.keys(p.qr) as (keyof typeof p.qr)[]) p.qr[k] = true;
    links.push(makeLink(BASE, 'qr', await buildRecord(recordInput(p, 'qr'), CODE)));
    for (const link of links) {
      const m = qrForQrLink(link);
      for (const seed of [11, 22, 33]) {
        expect(await decodePhoto(phonePhoto(m, seed)), `version ${m.version}, seed ${seed}`).toBe(link);
      }
    }
  });

  it('prints at exactly the size that is shown', async () => {
    const link = await qrLinkFor();
    const m = qrForQrLink(link);
    for (const id of ['photo', 'card'] as const) {
      const t = layoutTemplate(id, printContent(sampleProfile(), 'K7Q2-M9XV-4HRT', m));
      const shape = t.back.shapes.find((s) => s.t === 'qr')!;
      expect(t.qr).not.toBeNull();
      expect(shapeBox(shape).w).toBeCloseTo(t.qr!.widthMm, 9);
      expect(t.qr!.widthMm).toBeCloseTo((m.size + 8) * t.qr!.moduleMm, 9);
    }
    expect(qrWidthMm(21, MODULE_MM_STANDARD)).toBeCloseTo(11.6, 9);
  });
});
