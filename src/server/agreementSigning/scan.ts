import { inflateSync } from 'node:zlib';
import {
  EncryptedPDFError, PDFArray, PDFBool, PDFDict, PDFDocument,
  PDFName, PDFNumber, PDFPage, PDFRawStream, type TransformationMatrix,
} from 'pdf-lib';
import sharp, { type Sharp } from 'sharp';
import { z } from 'zod';

const messages = {
  NOT_PDF: 'This file is not a PDF.',
  ENCRYPTED: "Password-protected PDFs can't be signed.",
  HAS_SIGNATURES: 'This PDF already has digital signatures.',
  TOO_MANY_PAGES: "PDFs over 30 pages can't be signed.",
  UNREADABLE: "This PDF can't be read.",
};

// Match the decoded image budget in server/media/validateUpload.
const MAX_INPUT_PIXELS = 40_000_000;
const MAX_CONTENT_BYTES = 4 * 1024 * 1024;
const MAX_PREVIEW_PIXELS = 4_000_000;
const MAX_PREVIEW_SIDE = 8000;
const MAX_PAGE_ASPECT = 10;
const bytesSchema = z.instanceof(Uint8Array);
const pageSchema = z.object({
  width: z.number().positive(), height: z.number().positive(),
  cropX: z.number(), cropY: z.number(), rotate: z.literal([0, 90, 180, 270]),
});
type PageInfo = z.infer<typeof pageSchema>;
type Failure = { ok: false; code: keyof typeof messages; message: string };
export type PdfInspection =
  | { ok: true; pageCount: number; scanned: boolean; pages: PageInfo[] }
  | Failure;

const name = PDFName.of;
const failure = (code: Failure['code']): Failure => ({ ok: false, code, message: messages[code] });

function hasSignatures(doc: PDFDocument) {
  const fields = doc.catalog.lookupMaybe(name('AcroForm'), PDFDict)?.lookupMaybe(name('Fields'), PDFArray);
  const pending = fields ? [fields] : [];
  const visited = new Set<PDFArray>();
  while (pending.length) {
    const list = pending.pop()!;
    if (visited.has(list)) continue;
    visited.add(list);
    for (let i = 0; i < list.size(); i++) {
      const field = list.lookupMaybe(i, PDFDict);
      if (!field) continue;
      if (field.lookup(name('FT')) === name('Sig')) return true;
      const children = field.lookupMaybe(name('Kids'), PDFArray);
      if (children) pending.push(children);
    }
  }
  return false;
}

function pageInfo(page: PDFPage): PageInfo {
  const { x, y, width, height } = page.getCropBox();
  const rotate = ((page.getRotation().angle % 360) + 360) % 360;
  return pageSchema.parse({ width, height, cropX: x, cropY: y, rotate });
}

function streamFilter(dict: PDFDict) {
  const filters = dict.lookup(name('Filter'));
  return filters instanceof PDFArray && filters.size() === 1 ? filters.lookup(0) : filters;
}

function decodeContent(stream: PDFRawStream, remaining: number) {
  const filter = streamFilter(stream.dict);
  if (filter !== undefined && filter !== PDFName.FlateDecode) throw new Error('Unsupported content filter');
  const raw = stream.getContents();
  const bytes = filter ? inflateSync(raw, { maxOutputLength: remaining + 1 }) : raw;
  if (bytes.length > remaining) throw new Error('Page content exceeds 4 MiB');
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('latin1');
}

function contentText(page: PDFPage) {
  const contents = page.node.Contents();
  if (!contents) return '';
  const count = contents instanceof PDFArray ? contents.size() : 1;
  const decoded = new Map<PDFRawStream, string>();
  const parts: string[] = [];
  let remaining = MAX_CONTENT_BYTES;
  for (let i = 0; i < count; i++) {
    const stream = contents instanceof PDFArray ? contents.lookup(i) : contents;
    if (!(stream instanceof PDFRawStream)) throw new Error('Invalid content stream');
    // Latin-1 preserves one character per byte. Charge each use, even on cache hits.
    const text = decoded.get(stream) ?? decodeContent(stream, remaining);
    remaining -= text.length;
    if (remaining < 0) throw new Error('Page content exceeds 4 MiB');
    decoded.set(stream, text);
    if (text) parts.push(text);
  }
  return parts.join('\n');
}

// pdf-lib emits separate cm operations for translation, rotation, scaling and skew.
function concatenate([a, b, c, d, e, f]: TransformationMatrix, [u, v, w, h, x, y]: number[]): TransformationMatrix {
  return [
    a * u + c * v, b * u + d * v,
    a * w + c * h, b * w + d * h,
    a * x + c * y + e, b * x + d * y + f,
  ];
}

// Skip text operands without treating OCR words, escapes or '%' inside a
// literal as commands or comments. PDF strings can nest and touch operators.
function* contentTokens(content: string) {
  const tokens = /%[^\r\n]*|<[\da-fA-F\s]*>|\/?[^\s/()[\]<>%]+|[^\s]/g;
  let match;
  while ((match = tokens.exec(content))) {
    const token = match[0];
    if (token.startsWith('%') || token === '[' || token === ']' || token.endsWith('>')) continue;
    if (token !== '(') {
      yield token;
      continue;
    }
    let depth = 1;
    while (depth && tokens.lastIndex < content.length) {
      const char = content[tokens.lastIndex++];
      if (char === '\\') tokens.lastIndex++;
      else if (char === '(') depth++;
      else if (char === ')') depth--;
    }
    if (depth) throw new Error('Unterminated PDF string');
  }
}

const textShows = new Set(['Tj', 'TJ', "'", '"']);
const nonPainting = new Set([
  'gs', 're', 'W', 'W*', 'n', 'BMC', 'EMC',
  'BT', 'ET', 'Tf', 'Tc', 'Tw', 'Tz', 'TL', 'Ts', 'Td', 'TD', 'Tm', 'T*',
]);

function singleDraw(page: PDFPage) {
  let matrix: TransformationMatrix = [1, 0, 0, 1, 0, 0];
  // Text rendering mode persists across BT/ET and is part of the q/Q state.
  let renderMode = 0;
  const stack: { matrix: TransformationMatrix; renderMode: number }[] = [];
  let draw: { key: PDFName; matrix: TransformationMatrix } | undefined;
  let operands: string[] = [];
  let text: string;
  // Over-budget or unsupported content is not scanner output: leave it as a plain attachment.
  try { text = contentText(page); } catch { return; }
  for (const token of contentTokens(text)) {
    if (token === 'q') stack.push({ matrix, renderMode });
    else if (token === 'Q') {
      const saved = stack.pop();
      if (!saved) return;
      ({ matrix, renderMode } = saved);
    } else if (token === 'Tr') {
      if (operands.length !== 1) return;
      renderMode = Number(operands[0]);
    } else if (textShows.has(token)) {
      if (renderMode !== 3) return;
    } else if (token === 'cm') {
      if (operands.length !== 6) return;
      matrix = concatenate(matrix, operands.map(Number));
    } else if (token === 'Do') {
      if (draw || operands.length !== 1 || !operands[0].startsWith('/')) return;
      draw = { key: name(operands[0].slice(1)), matrix };
    } else if (token.startsWith('/') || Number.isFinite(Number(token))) {
      operands.push(token);
      continue;
    } else if (!nonPainting.has(token)) {
      return;
    }
    operands = [];
  }
  return draw;
}

function imageSource(stream: PDFRawStream) {
  const { dict } = stream;
  if (dict.lookup(name('Subtype')) !== name('Image') || dict.has(name('Mask')) ||
      dict.has(name('SMask')) || dict.lookup(name('ImageMask')) === PDFBool.True) return;
  const color = dict.lookup(name('ColorSpace'));
  const channels = color === name('DeviceRGB') ? 3 : color === name('DeviceGray') ? 1 : undefined;
  if (!channels || dict.lookupMaybe(name('BitsPerComponent'), PDFNumber)?.asNumber() !== 8) return;
  const filter = streamFilter(dict);
  const width = dict.lookup(name('Width'), PDFNumber).asNumber();
  const height = dict.lookup(name('Height'), PDFNumber).asNumber();
  if (![width, height].every((v) => Number.isSafeInteger(v) && v > 0)) return;
  if (width * height > MAX_INPUT_PIXELS) return;
  if (filter === name('DCTDecode')) {
    const jpeg = stream.getContents();
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return;
    return { width, height, input: () => sharp(jpeg, { limitInputPixels: MAX_INPUT_PIXELS }) };
  }
  if (filter !== PDFName.FlateDecode) return;
  const params = dict.lookup(name('DecodeParms'));
  const options = params instanceof PDFArray ? params.lookup(0) : params;
  // Raw inflation does not undo PNG or TIFF predictors.
  if (options instanceof PDFDict && (options.lookupMaybe(name('Predictor'), PDFNumber)?.asNumber() ?? 1) !== 1) return;
  return {
    width, height,
    input: () => {
      const expected = width * height * channels;
      const pixels = inflateSync(stream.getContents(), { maxOutputLength: expected + 1 });
      if (pixels.length !== expected) throw new Error('Invalid scan pixel data');
      return sharp(pixels, { raw: { width, height, channels } });
    },
  };
}

function previewSize(maxWidth: number, availableWidth: number, aspect: number) {
  // Size in display coordinates before allocating pixels or entering the projection loop.
  const width = Math.floor(Math.min(
    maxWidth, availableWidth, MAX_PREVIEW_SIDE, MAX_PREVIEW_SIDE / aspect,
    Math.sqrt(MAX_PREVIEW_PIXELS / aspect),
  ));
  // Rounding the ideal height up can otherwise overshoot the area budget.
  const height = Math.min(Math.max(1, Math.round(width * aspect)), Math.floor(MAX_PREVIEW_PIXELS / width));
  return { width, height };
}

function scanPage(page: PDFPage, info: PageInfo, maxWidth: number) {
  const { cropX, cropY, width, height, rotate } = info;
  if (Math.max(width / height, height / width) > MAX_PAGE_ASPECT) return;
  const draw = singleDraw(page);
  if (!draw) return;
  const stream = page.node.Resources()?.lookupMaybe(PDFName.XObject, PDFDict)?.lookup(draw.key);
  if (!(stream instanceof PDFRawStream)) return;
  const source = imageSource(stream);
  if (!source) return;

  const [a, b, c, d, e, f] = draw.matrix;
  // Map the CropBox back to the image unit square. PDF y starts at the
  // bottom, while sharp counts rows from the top.
  const det = a * d - b * c;
  if (!Number.isFinite(det) || !det) return;
  const corners = [cropX, cropX + width].flatMap((x) => [cropY, cropY + height].map((y) => ({
    u: ((x - e) * d - (y - f) * c) / det,
    v: 1 - ((y - f) * a - (x - e) * b) / det,
  })));
  const toleranceU = 2 * Math.hypot(c, d) / Math.abs(det) + Number.EPSILON;
  const toleranceV = 2 * Math.hypot(a, b) / Math.abs(det) + Number.EPSILON;
  if (corners.some(({ u, v }) => u < -toleranceU || u > 1 + toleranceU ||
      v < -toleranceV || v > 1 + toleranceV)) return;

  const xs = corners.map(({ u }) => Math.round(source.width * Math.max(0, Math.min(1, u))));
  const ys = corners.map(({ v }) => Math.round(source.height * Math.max(0, Math.min(1, v))));
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const region = { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  const axisAligned = (Math.abs(b) < 1e-8 && Math.abs(c) < 1e-8) ||
    (Math.abs(a) < 1e-8 && Math.abs(d) < 1e-8);
  const angle = rotate - Math.round(Math.atan2(b, a) * 2 / Math.PI) * 90;
  if (!region.width || !region.height) return;
  const aspect = rotate % 180 === 0 ? height / width : width / height;
  const swapped = (axisAligned ? angle : rotate) % 180 !== 0;
  const display = previewSize(maxWidth, swapped ? region.height : region.width, aspect);
  const size = swapped ? { width: display.height, height: display.width } : display;
  return { source, region, angle, flip: det < 0, size, rotate, corners, axisAligned };
}

async function readPdf(bytes: Uint8Array, maxWidth = 800) {
  if (!bytesSchema.safeParse(bytes).success ||
      Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') return failure('NOT_PDF');
  const doc = await PDFDocument.load(bytes, { updateMetadata: false });
  if (hasSignatures(doc)) return failure('HAS_SIGNATURES');
  const pages = doc.getPages();
  if (!pages.length) return failure('UNREADABLE');
  if (pages.length > 30) return failure('TOO_MANY_PAGES');
  const metadata = pages.map(pageInfo);
  const scans = pages.map((page, i) => scanPage(page, metadata[i], maxWidth));
  return { ok: true as const, pages: metadata, scans: scans.every((scan) => scan !== undefined) ? scans : null };
}

export async function inspectPdf(bytes: Uint8Array): Promise<PdfInspection> {
  try {
    const result = await readPdf(bytes);
    if (!result.ok) return result;
    const { pages, scans } = result;
    for (const scan of scans ?? []) await openImage(scan);
    return { ok: true, pageCount: pages.length, scanned: !!scans, pages };
  } catch (error) {
    console.error('[agreement-signing] PDF inspection failed', error);
    // The distributed ES5 build of pdf-lib loses the Error subclass prototype.
    if (error instanceof EncryptedPDFError ||
        (error instanceof Error && error.message === new EncryptedPDFError().message)) return failure('ENCRYPTED');
    return failure('UNREADABLE');
  }
}

type Scan = NonNullable<ReturnType<typeof scanPage>>;

async function openImage({ source }: Scan) {
  const image = source.input();
  const meta = await image.metadata();
  if (meta.width !== source.width || meta.height !== source.height) throw new Error(messages.UNREADABLE);
  return image;
}

// A skewed CropBox in image space cannot be extracted as a rectangle. Sample
// each preview pixel at its corresponding point in the embedded image instead.
async function projectCrop({ corners, rotate, size }: Scan, image: Sharp) {
  const { width, height } = size;
  const [bottomLeft, topLeft, , topRight] = corners;
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  const { channels } = info;
  const pixels = Buffer.alloc(width * height * channels, 255);
  for (let row = 0; row < height; row++) {
    const y = (row + 0.5) / height;
    for (let col = 0; col < width; col++) {
      const x = (col + 0.5) / width;
      const u = topLeft.u + x * (topRight.u - topLeft.u) + y * (bottomLeft.u - topLeft.u);
      const v = topLeft.v + x * (topRight.v - topLeft.v) + y * (bottomLeft.v - topLeft.v);
      if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
      const start = (Math.floor(v * info.height) * info.width + Math.floor(u * info.width)) * channels;
      data.copy(pixels, (row * width + col) * channels, start, start + channels);
    }
  }
  return sharp(pixels, { raw: { width, height, channels } }).rotate(rotate).jpeg().toBuffer();
}

async function preview(scan: Scan) {
  const { region, angle, flip, size, axisAligned } = scan;
  const image = await openImage(scan);
  if (!axisAligned) return projectCrop(scan, image);
  // Crop in source coordinates before sharp applies the final rotation.
  return image.extract(region).resize({ ...size, fit: 'fill' })
    .flip(flip).rotate(angle).jpeg().toBuffer();
}

export async function extractPageImages(bytes: Uint8Array, maxWidth = 800): Promise<Buffer[]> {
  const result = await readPdf(bytes, z.number().int().positive().parse(maxWidth));
  if (!result.ok) throw new Error(result.message);
  if (!result.scans) throw new Error('Only scanned PDFs can be signed on the phone for now.');
  const images: Buffer[] = [];
  // Decode one page at a time to avoid holding a whole document of raw pixels.
  for (const scan of result.scans) images.push(await preview(scan));
  return images;
}
