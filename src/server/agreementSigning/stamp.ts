import { createHash } from 'node:crypto';
import {
  beginText, BlendMode, degrees, endText, PDFDocument, type PDFImage, type PDFPage,
  popGraphicsState, pushGraphicsState, setCharacterSqueeze,
} from 'pdf-lib';
import { z } from 'zod';
import {
  CHARCOAL, CONTENT_W, GOLD, GOLD_RULE_H, INK, MARGIN, MUTED, PAGE_H, PAGE_W, WARM_BORDER, WHITE,
  drawBrandMarkOn, embedBrandMark, embedHouseFonts, plateY, safeLine, type Fonts,
} from '@/server/pdf/houseStyle';
import { clampBox, valueOffsets, type Box } from './defaultBox';
import { formatSigningTime, maskNric, type NricInput } from './format';

export type StampInput = {
  original: Uint8Array;
  /** One-based page number in the original scan. */
  signPage: number;
  box: Box;
  signaturePng: Uint8Array;
  signer: { name: string; designation: string; nric: NricInput };
  witnessName: string;
  signedAt: Date;
  receivedAt: Date;
  record: {
    jobId: string; plate: string; filename: string;
    originalSha256: string; signatureSha256: string;
  };
};

// The stored rectangle is CropBox-relative. A viewer rotates it clockwise.
function displayedBox({ x, y, w, h }: Box, width: number, height: number, angle: number): Box {
  switch (angle) {
    case 90: return { x: y, y: width - x - w, w: h, h: w };
    case 180: return { x: width - x - w, y: height - y - h, w, h };
    case 270: return { x: height - y - h, y: x, w: h, h: w };
    default: return { x, y, w, h };
  }
}

function placement(page: PDFPage, requested: Box) {
  const crop = page.getCropBox();
  const { width, height } = crop;
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const display = angle === 90 || angle === 270 ? { width: height, height: width } : { width, height };
  const box = clampBox(displayedBox(requested, width, height, angle), display);

  // Map each displayed anchor back to PDF space, then add the CropBox origin.
  function point(dx: number, dy: number) {
    const x = box.x + dx;
    const y = box.y + dy;
    switch (angle) {
      case 90: return { x: crop.x + (width - y), y: crop.y + x };
      case 180: return { x: crop.x + (width - x), y: crop.y + (height - y) };
      case 270: return { x: crop.x + y, y: crop.y + (height - x) };
      default: return { x: crop.x + x, y: crop.y + y };
    }
  }
  return {
    point, room: display.width - box.x, rotate: degrees(angle),
    offsets: valueOffsets(box, display), width: box.w, height: box.h,
  };
}

function drawHirer(page: PDFPage, image: PDFImage, fonts: Fonts, box: Box, values: string[]) {
  const { point, room, rotate, offsets, width, height } = placement(page, box);
  const fit = image.scaleToFit(width, height);
  page.drawImage(image, {
    ...point((width - fit.width) / 2, (height - fit.height) / 2), ...fit,
    rotate, blendMode: BlendMode.Multiply,
  });
  offsets.forEach(({ dx, dy }, i) => {
    const text = safeLine(values[i]);
    const available = room - dx;
    // A single Tj does not apply kerning. Keep long values on the 9 pt baseline.
    const length = Array.from(text).reduce((sum, ch) => sum + fonts.regular.widthOfTextAtSize(ch, 9), 0);
    const compress = available > 0 && length > available;
    if (compress) {
      page.pushOperators(pushGraphicsState(), beginText(), setCharacterSqueeze(100 * available / length), endText());
    }
    page.drawText(text, { ...point(dx, dy), rotate, font: fonts.regular, size: 9 });
    if (compress) page.pushOperators(popGraphicsState());
  });
}

// Prefer a space, but allow long filenames and other single tokens to span lines.
function recordLines(value: string, fonts: Fonts, width: number) {
  const lines: string[] = [];
  let remaining = safeLine(value);
  while (remaining) {
    let used = 0;
    let end = 0;
    while (end < remaining.length) {
      used += fonts.regular.widthOfTextAtSize(remaining[end], 9);
      if (used > width) break;
      end++;
    }
    if (end === remaining.length) break;
    const space = remaining.lastIndexOf(' ', end);
    const cut = space > 0 ? space : Math.max(1, end);
    lines.push(remaining.slice(0, cut).trimEnd());
    remaining = remaining.slice(cut).trimStart();
  }
  if (remaining || !lines.length) lines.push(remaining);
  return lines;
}

async function appendRecord(doc: PDFDocument, fonts: Fonts, rows: [string, string][]) {
  const page = doc.addPage([PAGE_W, PAGE_H]);
  const logo = await embedBrandMark(doc, 'agreement-signing');
  const band = 84;
  page.drawRectangle({ x: 0, y: PAGE_H - band, width: PAGE_W, height: band, color: CHARCOAL });
  page.drawRectangle({ x: 0, y: PAGE_H - band, width: PAGE_W, height: GOLD_RULE_H, color: GOLD });
  const right = drawBrandMarkOn(page, logo, plateY(band, 56), 48, 56);
  const x = logo ? right + 14 : MARGIN;
  page.drawText(safeLine('GOLDBELL CAR RENTAL'), { x, y: PAGE_H - 31, size: 9, font: fonts.bold, color: GOLD });
  page.drawText(safeLine('Signing record'), { x, y: PAGE_H - 56, size: 19, font: fonts.bold, color: WHITE });

  const valueX = MARGIN + 145;
  const footerY = 40;
  const lineHeight = 13;
  const layout = rows.map(([label, value]) => ({
    label: safeLine(label), lines: recordLines(value, fonts, PAGE_W - MARGIN - valueX),
  }));
  let y = PAGE_H - band - 42;
  // Preserve the 9 pt type and reduce row gaps only if wrapping would reach the footer.
  const textHeight = layout.reduce((sum, row) => sum + row.lines.length * lineHeight, 0);
  const gap = Math.min(29, (y - footerY - 24 - textHeight) / layout.length);
  for (const { label, lines } of layout) {
    page.drawText(label, { x: MARGIN, y, size: 9, font: fonts.bold, color: MUTED });
    for (const line of lines) {
      page.drawText(line, { x: valueX, y, size: 9, font: fonts.regular, color: INK });
      y -= lineHeight;
    }
    page.drawLine({
      start: { x: MARGIN, y: y - 4 }, end: { x: MARGIN + CONTENT_W, y: y - 4 },
      color: WARM_BORDER, thickness: 0.5,
    });
    y -= gap;
  }
  page.drawText(safeLine('Signed electronically on FleetOps CCR app'), {
    x: MARGIN, y: footerY, size: 9, font: fonts.regular, color: MUTED,
  });
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export async function stampAgreement(input: StampInput): Promise<Uint8Array> {
  const { original, signPage, signaturePng, signer, witnessName, record } = input;
  if (sha256(original) !== record.originalSha256.toLowerCase()) {
    throw new Error('AGREEMENT_SIGN_ORIGINAL_HASH_MISMATCH');
  }
  if (sha256(signaturePng) !== record.signatureSha256.toLowerCase()) {
    throw new Error('AGREEMENT_SIGN_SIGNATURE_HASH_MISMATCH');
  }
  const doc = await PDFDocument.load(original);
  const page = doc.getPage(z.number().int().min(1).max(doc.getPageCount()).parse(signPage) - 1);
  const fonts = await embedHouseFonts(doc);
  const signature = await doc.embedPng(signaturePng);
  const id = maskNric(signer.nric);
  const signed = formatSigningTime(input.signedAt);
  drawHirer(page, signature, fonts, input.box, [signer.name, signer.designation, id, witnessName, signed]);
  await appendRecord(doc, fonts, [
    ['Job', record.jobId], ['Plate', record.plate], ['Document', record.filename],
    ['Signed by', signer.name], ['Designation', signer.designation], ['ID', id], ['Witness', witnessName],
    ['Signed on device (SGT)', signed], ['Received by server (SGT)', formatSigningTime(input.receivedAt)],
    ['Original SHA-256', record.originalSha256], ['Signature SHA-256', record.signatureSha256],
  ]);
  return doc.save();
}
