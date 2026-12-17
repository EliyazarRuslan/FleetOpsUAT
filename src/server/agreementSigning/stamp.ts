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

// A viewer turns the page clockwise. Map offsets from the visible bottom left
// back to PDF points and turn each drawing counterclockwise by the same angle.
function placement(page: PDFPage, requested: Box) {
  const crop = page.getCropBox();
  const box = clampBox(requested, crop);
  const angle = ((page.getRotation().angle % 360) + 360) % 360;
  const left = crop.x + box.x;
  const bottom = crop.y + box.y;
  const sideways = angle === 90 || angle === 270;
  // Distance from the visible left edge of the box to the right edge of the page.
  const room = [crop.width - box.x, crop.height - box.y, box.x + box.w, box.y + box.h][angle / 90];
  function point(dx: number, dy: number) {
    switch (angle) {
      case 90: return { x: left + box.w - dy, y: bottom + dx };
      case 180: return { x: left + box.w - dx, y: bottom + box.h - dy };
      case 270: return { x: left + dy, y: bottom + box.h - dx };
      default: return { x: left + dx, y: bottom + dy };
    }
  }
  return {
    point, room, rotate: degrees(angle), offsets: valueOffsets(box, crop),
    width: sideways ? box.h : box.w, height: sideways ? box.w : box.h,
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

// Filenames can be a single long token or contain repeated spaces. Preserve both.
function recordLines(value: string, fonts: Fonts, width: number) {
  const lines: string[] = [];
  let line = '';
  let used = 0;
  for (const ch of safeLine(value)) {
    const advance = fonts.regular.widthOfTextAtSize(ch, 9);
    if (used + advance > width) {
      lines.push(line);
      line = '';
      used = 0;
    }
    line += ch;
    used += advance;
  }
  return [...lines, line];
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
  let y = PAGE_H - band - 42;
  for (const [label, value] of rows) {
    page.drawText(safeLine(label), { x: MARGIN, y, size: 9, font: fonts.bold, color: MUTED });
    const lines = recordLines(value, fonts, PAGE_W - MARGIN - valueX);
    for (const line of lines) {
      page.drawText(line, { x: valueX, y, size: 9, font: fonts.regular, color: INK });
      y -= 13;
    }
    page.drawLine({
      start: { x: MARGIN, y: y - 4 }, end: { x: MARGIN + CONTENT_W, y: y - 4 },
      color: WARM_BORDER, thickness: 0.5,
    });
    y -= 29;
  }
  page.drawText(safeLine('Signed electronically on FleetOps CCR app'), {
    x: MARGIN, y: 40, size: 9, font: fonts.regular, color: MUTED,
  });
}

/** The storage layer verifies both hashes against the stored bytes before calling. */
export async function stampAgreement(input: StampInput): Promise<Uint8Array> {
  const { original, signPage, signaturePng, signer, witnessName, record } = input;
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
