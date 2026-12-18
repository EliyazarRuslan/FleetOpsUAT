/**
 * Synthetic PDFs for the run — never a real customer document.
 *  - scan: image-only (one full-page JPEG per page, A4 595.44 × 842.4 pt, the
 *    Apeos shape), with a Hirer block drawn where the default box expects it
 *    and a grey hatch under the signature line, so a white block would show.
 *  - vector: a text PDF (must be refused for signing).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import sharp from 'sharp';
import { FIXTURE_DIR, PREFIX } from './env';

const PAGE_W = 595.44;
const PAGE_H = 842.4;
const PX_W = 1240;
const S = PX_W / PAGE_W; // px per point
const PX_H = Math.round(PAGE_H * S);

/** Point (from the bottom-left, PDF style) to pixel (from the top-left). */
const px = (x: number, y: number) => ({ x: Math.round(x * S), y: Math.round((PAGE_H - y) * S) });

/** The hatched band under the signature box (points): watermark the stamp must not blank. */
export const HATCH = { x: 318, y: 570, w: 166, h: 110 };

function text(x: number, y: number, body: string, size = 10, weight = 400): string {
  const p = px(x, y);
  return `<text x="${p.x}" y="${p.y}" font-family="Helvetica, Arial, sans-serif" font-size="${Math.round(size * S)}" font-weight="${weight}" fill="#222">${body}</text>`;
}

function line(x1: number, y: number, x2: number): string {
  const a = px(x1, y), b = px(x2, y);
  return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#333" stroke-width="${Math.round(0.8 * S)}"/>`;
}

function pageSvg(index: number, total: number, label: string): string {
  const parts: string[] = [];
  parts.push(text(60, 790, `${PREFIX} SYNTHETIC RENTAL AGREEMENT — TEST ONLY (${label})`, 13, 700));
  parts.push(text(60, 770, `Page ${index + 1} of ${total}. Generated for automated testing; not a real contract.`, 9));
  const clauses = index === total - 1 ? 3 : 30;
  for (let i = 0; i < clauses; i++) parts.push(text(60, 740 - i * 14, `${i + 1}. Synthetic clause text for layout only. Lorem ipsum dolor sit amet, consectetur.`, 8));
  // Diagonal watermark across the page.
  const c = px(PAGE_W / 2, PAGE_H / 2);
  parts.push(`<text x="${c.x}" y="${c.y}" text-anchor="middle" transform="rotate(-35 ${c.x} ${c.y})" font-family="Helvetica, Arial" font-size="${Math.round(48 * S)}" fill="#d8d8d8">${PREFIX} TEST</text>`);
  if (index === total - 1) {
    // Hirer block, right half (positions from the default box in the plan).
    const h = px(HATCH.x, HATCH.y + HATCH.h);
    parts.push(`<defs><pattern id="hatch" width="${Math.round(6 * S)}" height="${Math.round(6 * S)}" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="100%" height="100%" fill="#e9e9e9"/><line x1="0" y1="0" x2="0" y2="${Math.round(6 * S)}" stroke="#b5b5b5" stroke-width="${Math.round(1.4 * S)}"/></pattern></defs>`);
    parts.push(`<rect x="${h.x}" y="${h.y}" width="${Math.round(HATCH.w * S)}" height="${Math.round(HATCH.h * S)}" fill="url(#hatch)"/>`);
    parts.push(text(318, 690, 'SIGNED for and on behalf of the Hirer by', 9, 700));
    parts.push(line(318, 572, 484));
    parts.push(text(318, 555, 'Name:', 8)); parts.push(line(350, 553, 484));
    parts.push(text(318, 543, 'Designation:', 8)); parts.push(line(372, 541, 484));
    parts.push(text(318, 531, 'NRIC No:', 8)); parts.push(line(362, 529, 484));
    parts.push(text(318, 505, 'In the presence of (witness):', 8, 700));
    parts.push(text(318, 487, 'Name:', 8)); parts.push(line(354, 485, 484));
    parts.push(text(318, 475, 'NRIC No:', 8)); parts.push(line(362, 473, 484));
    parts.push(text(318, 463, 'Date:', 8)); parts.push(line(354, 461, 484));
    // Owner side, left half (already signed on paper in real life).
    parts.push(text(60, 690, 'SIGNED for and on behalf of the Owner by', 9, 700));
    parts.push(line(60, 572, 230));
    parts.push(text(60, 555, `Name: ${PREFIX} Owner Rep`, 8));
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${PX_W}" height="${PX_H}"><rect width="100%" height="100%" fill="#fff"/>${parts.join('')}</svg>`;
}

async function scanPdf(pages: number, label: string): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(`${PREFIX} synthetic scan`);
  doc.setProducer('E2E-AGR fixture (synthetic)');
  for (let i = 0; i < pages; i++) {
    const jpg = await sharp(Buffer.from(pageSvg(i, pages, label))).jpeg({ quality: 82 }).toBuffer();
    const image = await doc.embedJpg(jpg);
    const page = doc.addPage([PAGE_W, PAGE_H]);
    page.drawImage(image, { x: 0, y: 0, width: PAGE_W, height: PAGE_H });
  }
  return doc.save();
}

async function vectorPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([PAGE_W, PAGE_H]);
  page.drawText(`${PREFIX} SYNTHETIC VECTOR PDF — TEST ONLY`, { x: 60, y: 780, size: 14, font });
  page.drawText('This is a text (vector) PDF. It must not be offered for phone signing.', { x: 60, y: 750, size: 10, font });
  return doc.save();
}

export interface Fixtures { scanA: string; scanB: string; scanC: string; scanD: string; vector: string }

/** Writes the fixtures (distinct content per scan so each upload has its own hash). */
export async function makeFixtures(): Promise<Fixtures> {
  fs.mkdirSync(FIXTURE_DIR, { recursive: true });
  const out = {
    scanA: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v1.pdf'),
    scanB: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v2.pdf'),
    scanC: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v3.pdf'),
    scanD: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v4.pdf'),
    vector: path.join(FIXTURE_DIR, 'e2e-agr-vector-text.pdf'),
  };
  fs.writeFileSync(out.scanA, await scanPdf(2, 'v1'));
  fs.writeFileSync(out.scanB, await scanPdf(2, 'v2'));
  fs.writeFileSync(out.scanC, await scanPdf(2, 'v3'));
  fs.writeFileSync(out.scanD, await scanPdf(2, 'v4'));
  fs.writeFileSync(out.vector, await vectorPdf());
  return out;
}

export function fixturePaths(): Fixtures {
  return {
    scanA: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v1.pdf'),
    scanB: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v2.pdf'),
    scanC: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v3.pdf'),
    scanD: path.join(FIXTURE_DIR, 'e2e-agr-rental-agreement-scan-v4.pdf'),
    vector: path.join(FIXTURE_DIR, 'e2e-agr-vector-text.pdf'),
  };
}
