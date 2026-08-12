/**
 * Voucher PDF renderer — paints a {@link VehicleVoucherForm} onto the layout
 * described by its {@link VoucherTemplate}, reproducing the printed Goldbell
 * voucher: header band, per-section field grid, the full option scales with the
 * chosen one emphasised (what the CCR circles on paper), acknowledgement copy,
 * embedded signatures, and the footnotes.
 *
 * Pure: no module state, no DB. Signature bytes come from an injected loader so
 * the renderer stays testable; the default resolves app-relative `/uploads/…`
 * paths off disk (see {@link defaultVoucherImageLoader}).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from 'pdf-lib';
import {
  EV_LEVELS,
  FUEL_LEVELS,
  type VehicleVoucherForm,
  type VoucherField,
  type VoucherFieldValue,
  type VoucherSection,
  type VoucherTemplate,
} from '@/lib/vehicleVouchers/types';

/* ── Geometry ──────────────────────────────────────────────────────────── */

const PAGE_W = 595.28;
const PAGE_H = 841.89;
const MARGIN = 40;
const CONTENT_W = PAGE_W - MARGIN * 2;
const COL_GAP = 16;
const COL_W = (CONTENT_W - COL_GAP) / 2;
/** Start a new page once the cursor drops below this. */
const BOTTOM_LIMIT = 90;
const HEADER_H = 74;
const HEADER_CONT_H = 34;

const ADDRESS =
  'Goldbell Car Rental Pte Ltd · 10 Raeburn Park #02-01 Singapore 088702 · Tel +65 6838 6300 · www.gbcr.com.sg';

/* ── Palette (mirrors the design tokens in globals.css) ────────────────── */

const CHARCOAL = rgb(0.11, 0.11, 0.12);
const GOLD = rgb(0.961, 0.651, 0.137);
const WHITE = rgb(1, 1, 1);
const INK = rgb(0.1, 0.1, 0.1);
const MUTED = rgb(0.45, 0.45, 0.45);
const FAINT = rgb(0.62, 0.62, 0.62);
const BAR_FILL = rgb(0.93, 0.92, 0.9);
const BORDER = rgb(0.82, 0.8, 0.78);

/* ── Text safety ───────────────────────────────────────────────────────── */

/** Characters the standard WinAnsi fonts cannot encode, mapped to look-alikes. */
const REPLACEMENTS: Record<string, string> = {
  '‘': "'", '’': "'", '‚': "'", '‛': "'",
  '“': '"', '”': '"', '„': '"',
  '–': '-', '—': '-', '−': '-',
  '•': '*', '…': '...', ' ': ' ',
};

/** Make one line safe to draw: strip control chars, transliterate the rest. */
function safeLine(text: string): string {
  let out = '';
  for (const ch of text.replace(/[\r\n\t]+/g, ' ')) {
    const mapped = REPLACEMENTS[ch];
    if (mapped !== undefined) {
      out += mapped;
      continue;
    }
    const code = ch.codePointAt(0) ?? 0;
    out += code >= 0x20 && code <= 0xff ? ch : '?';
  }
  return out;
}

/* ── Styled text runs ──────────────────────────────────────────────────── */

interface Run {
  text: string;
  bold?: boolean;
  color?: RGB;
}

interface Fonts {
  regular: PDFFont;
  bold: PDFFont;
}

interface LineItem {
  text: string;
  font: PDFFont;
  color: RGB;
  width: number;
}

function fontFor(run: Run, fonts: Fonts): PDFFont {
  return run.bold ? fonts.bold : fonts.regular;
}

/**
 * Greedy word wrap across styled runs. Runs keep their styling when a line
 * breaks inside them; a single word longer than `maxWidth` gets its own line.
 */
function layoutRuns(
  runs: Run[],
  fonts: Fonts,
  size: number,
  maxWidth: number,
): LineItem[][] {
  const lines: LineItem[][] = [];
  let line: LineItem[] = [];
  let lineWidth = 0;

  const push = () => {
    if (line.length > 0) lines.push(line);
    line = [];
    lineWidth = 0;
  };

  for (const run of runs) {
    const font = fontFor(run, fonts);
    const color = run.color ?? INK;
    // Split keeping the spaces so runs can abut without losing separation.
    const tokens = safeLine(run.text).split(/(\s+)/).filter((t) => t !== '');

    for (const token of tokens) {
      const width = font.widthOfTextAtSize(token, size);
      const isSpace = /^\s+$/.test(token);

      if (isSpace) {
        if (line.length === 0) continue; // no leading spaces
        line.push({ text: token, font, color, width });
        lineWidth += width;
        continue;
      }

      if (lineWidth + width > maxWidth && line.length > 0) push();
      line.push({ text: token, font, color, width });
      lineWidth += width;
    }
  }
  push();

  return lines;
}

function drawLines(
  page: PDFPage,
  lines: LineItem[][],
  x: number,
  topY: number,
  size: number,
  lineHeight: number,
): number {
  let y = topY;
  for (const line of lines) {
    let cursor = x;
    for (const item of line) {
      if (item.text.trim() !== '') {
        page.drawText(item.text, {
          x: cursor,
          y,
          size,
          font: item.font,
          color: item.color,
        });
      }
      cursor += item.width;
    }
    y -= lineHeight;
  }
  return topY - y;
}

function rightAlignedX(text: string, font: PDFFont, size: number): number {
  return PAGE_W - MARGIN - font.widthOfTextAtSize(safeLine(text), size);
}

/* ── Values ────────────────────────────────────────────────────────────── */

function valueText(value: VoucherFieldValue | undefined): string {
  if (value === undefined || value === null) return '';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function optionsFor(field: VoucherField): readonly string[] {
  if (field.kind === 'fuel') return FUEL_LEVELS;
  if (field.kind === 'ev') return EV_LEVELS;
  if (field.kind === 'checkbox') return ['Yes', 'No'];
  return field.options ?? [];
}

function isOptionField(field: VoucherField): boolean {
  return (
    field.kind === 'select' ||
    field.kind === 'selectDetail' ||
    field.kind === 'fuel' ||
    field.kind === 'ev' ||
    field.kind === 'checkbox'
  );
}

/**
 * Every printed option, chosen one bold black and the rest light gray — the
 * paper form prints the whole scale and the CCR circles one.
 */
function optionRuns(field: VoucherField, chosen: string): Run[] {
  const options = optionsFor(field);
  if (options.length === 0) return [{ text: chosen || '________', color: chosen ? INK : FAINT }];

  const runs: Run[] = [];
  options.forEach((option, index) => {
    if (index > 0) runs.push({ text: ' / ', color: FAINT });
    const picked = chosen !== '' && option.toLowerCase() === chosen.toLowerCase();
    runs.push({ text: option, bold: picked, color: picked ? INK : FAINT });
  });
  return runs;
}

function fieldRuns(field: VoucherField, form: VehicleVoucherForm, sectionKey: string): Run[] {
  const raw = valueText(form.formData[`${sectionKey}.${field.key}`]);

  if (isOptionField(field)) {
    const runs = optionRuns(field, raw);
    if (field.kind === 'selectDetail') {
      const detail = valueText(form.formData[`${sectionKey}.${field.key}.detail`]);
      if (detail.trim() !== '') {
        const label = field.detailLabel ? `${field.detailLabel}: ` : '';
        runs.push({ text: ` - ${label}${detail}`, color: INK });
      }
    }
    return runs;
  }

  if (raw.trim() === '') return [{ text: '________', color: FAINT }];
  return [{ text: raw, color: INK }];
}

/* ── Render context ────────────────────────────────────────────────────── */

interface Ctx {
  doc: PDFDocument;
  page: PDFPage;
  pages: PDFPage[];
  y: number;
  fonts: Fonts;
  template: VoucherTemplate;
  form: VehicleVoucherForm;
}

function formatStamp(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('en-SG', {
    day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
    timeZone: 'Asia/Singapore',
  });
}

function drawHeader(ctx: Ctx, continuation: boolean): void {
  const { page, fonts, template, form } = ctx;
  const height = continuation ? HEADER_CONT_H : HEADER_H;

  page.drawRectangle({
    x: 0, y: PAGE_H - height, width: PAGE_W, height, color: CHARCOAL,
  });
  page.drawRectangle({
    x: 0, y: PAGE_H - height, width: PAGE_W, height: 2, color: GOLD,
  });

  if (continuation) {
    page.drawText(safeLine(template.title), {
      x: MARGIN, y: PAGE_H - 22, size: 8, font: fonts.bold, color: WHITE,
    });
    page.drawText(safeLine(`${form.voucherNo} (continued)`), {
      x: rightAlignedX(`${form.voucherNo} (continued)`, fonts.regular, 8),
      y: PAGE_H - 22, size: 8, font: fonts.regular, color: GOLD,
    });
    ctx.y = PAGE_H - height - 16;
    return;
  }

  page.drawText('GOLDBELL CAR RENTAL', {
    x: MARGIN, y: PAGE_H - 28, size: 15, font: fonts.bold, color: WHITE,
  });
  page.drawText(safeLine(template.title), {
    x: MARGIN, y: PAGE_H - 43, size: 9, font: fonts.bold, color: GOLD,
  });
  page.drawText(safeLine(ADDRESS), {
    x: MARGIN, y: PAGE_H - 58, size: 6.5, font: fonts.regular, color: rgb(0.75, 0.75, 0.75),
  });

  page.drawText(safeLine(form.voucherNo), {
    x: rightAlignedX(form.voucherNo, fonts.bold, 12),
    y: PAGE_H - 28, size: 12, font: fonts.bold, color: GOLD,
  });
  const stamp = formatStamp(form.createdAt);
  if (stamp !== '') {
    page.drawText(safeLine(stamp), {
      x: rightAlignedX(stamp, fonts.regular, 7),
      y: PAGE_H - 43, size: 7, font: fonts.regular, color: rgb(0.8, 0.8, 0.8),
    });
  }

  // Identity strip: vehicle / company / status, whichever are known.
  const bits = [
    form.vehicleNumber ? `Vehicle ${form.vehicleNumber}` : '',
    form.company ?? '',
    form.jobId ? `Job ${form.jobId}` : '',
  ].filter((b) => b !== '');
  if (bits.length > 0) {
    const strip = bits.join('  ·  ');
    page.drawText(safeLine(strip), {
      x: MARGIN, y: PAGE_H - height - 14, size: 8, font: fonts.bold, color: INK,
    });
    ctx.y = PAGE_H - height - 30;
  } else {
    ctx.y = PAGE_H - height - 16;
  }
}

function addPage(ctx: Ctx, continuation: boolean): void {
  const page = ctx.doc.addPage([PAGE_W, PAGE_H]);
  ctx.page = page;
  ctx.pages.push(page);
  drawHeader(ctx, continuation);
}

function ensureSpace(ctx: Ctx, needed: number): void {
  if (ctx.y - needed < BOTTOM_LIMIT) addPage(ctx, true);
}

/* ── Field cells ───────────────────────────────────────────────────────── */

const LABEL_SIZE = 8;
const VALUE_SIZE = 10;
const VALUE_LINE_H = 12;
const CELL_GAP = 10;

/** Fields that need the full content width rather than one of two columns. */
function isFullWidth(field: VoucherField, fonts: Fonts): boolean {
  if (field.kind === 'textarea') return true;
  if (field.kind === 'fuel' || field.kind === 'ev') return true;
  if (field.half) return false;
  if (!isOptionField(field)) return false;

  // A select whose printed options don't fit a half column gets the full width.
  const width = optionsFor(field).reduce(
    (sum, option) => sum + fonts.regular.widthOfTextAtSize(safeLine(`${option} / `), VALUE_SIZE),
    0,
  );
  return width > COL_W;
}

/**
 * Draw (or, with `draw: false`, only measure) one field cell.
 * Returns the height consumed below `topY`.
 */
function renderField(
  ctx: Ctx,
  field: VoucherField,
  sectionKey: string,
  x: number,
  width: number,
  topY: number,
  draw: boolean,
): number {
  const { page, fonts, form } = ctx;

  if (draw) {
    page.drawText(safeLine(field.label.toUpperCase()), {
      x, y: topY - LABEL_SIZE, size: LABEL_SIZE - 1, font: fonts.bold, color: MUTED,
    });
  }
  const valueTop = topY - LABEL_SIZE - 8;

  if (field.kind === 'textarea') {
    const raw = valueText(form.formData[`${sectionKey}.${field.key}`]);
    const paragraphs = raw === '' ? [''] : raw.split(/\r?\n/);
    const lines = paragraphs.flatMap((paragraph) =>
      paragraph.trim() === ''
        ? [[] as LineItem[]]
        : layoutRuns([{ text: paragraph, color: INK }], fonts, VALUE_SIZE - 0.5, width - 12),
    );
    const boxHeight = Math.max(38, lines.length * 11 + 12);

    if (draw) {
      page.drawRectangle({
        x, y: valueTop - boxHeight + 6, width, height: boxHeight,
        borderColor: BORDER, borderWidth: 0.6,
      });
      drawLines(page, lines, x + 6, valueTop - 6, VALUE_SIZE - 0.5, 11);
    }
    return LABEL_SIZE + 8 + boxHeight - 6 + CELL_GAP;
  }

  const lines = layoutRuns(fieldRuns(field, form, sectionKey), fonts, VALUE_SIZE, width);
  const textHeight = lines.length * VALUE_LINE_H;

  if (draw) {
    drawLines(page, lines, x, valueTop - VALUE_SIZE + 2, VALUE_SIZE, VALUE_LINE_H);
    // Free-entry fields keep the paper form's rule under the value.
    if (!isOptionField(field)) {
      const ruleY = valueTop - textHeight + 1;
      page.drawLine({
        start: { x, y: ruleY },
        end: { x: x + width, y: ruleY },
        thickness: 0.5,
        color: BORDER,
      });
    }
  }

  return LABEL_SIZE + 8 + textHeight + CELL_GAP;
}

function renderFieldRow(
  ctx: Ctx,
  fields: VoucherField[],
  sectionKey: string,
  fullWidth: boolean,
): void {
  const width = fullWidth ? CONTENT_W : COL_W;
  const heights = fields.map((field, index) =>
    renderField(ctx, field, sectionKey, MARGIN + index * (COL_W + COL_GAP), width, ctx.y, false),
  );
  const rowHeight = Math.max(...heights);

  ensureSpace(ctx, rowHeight);
  fields.forEach((field, index) => {
    renderField(ctx, field, sectionKey, MARGIN + index * (COL_W + COL_GAP), width, ctx.y, true);
  });
  ctx.y -= rowHeight;
}

/* ── Signatures ────────────────────────────────────────────────────────── */

export type VoucherImageLoader = (url: string) => Promise<Buffer | null>;

const SIG_BOX_W = COL_W;
const SIG_IMG_W = 180;
const SIG_IMG_H = 60;
const SIG_BLOCK_H = SIG_IMG_H + 34;

async function renderSignatures(
  ctx: Ctx,
  section: VoucherSection,
  loadImage: VoucherImageLoader,
): Promise<void> {
  if (section.signatures.length === 0) return;

  const bySlot = new Map(ctx.form.signatures.map((s) => [s.slotKey, s]));

  for (let index = 0; index < section.signatures.length; index += 2) {
    const pair = section.signatures.slice(index, index + 2);
    ensureSpace(ctx, SIG_BLOCK_H);
    const topY = ctx.y;

    for (const [column, slot] of pair.entries()) {
      const x = MARGIN + column * (SIG_BOX_W + COL_GAP);
      const signature = bySlot.get(slot.key);
      const baselineY = topY - SIG_IMG_H;

      if (signature) {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- resolves from the renderVoucherPdf prefetch cache; embeds must follow layout order on the shared pdf-lib doc
        const bytes = await loadImage(signature.url).catch(() => null);
        if (bytes) {
          try {
            const image = signature.url.toLowerCase().endsWith('.jpg') ||
              signature.url.toLowerCase().endsWith('.jpeg')
              ? await ctx.doc.embedJpg(bytes)
              : await ctx.doc.embedPng(bytes);
            const scale = Math.min(SIG_IMG_W / image.width, SIG_IMG_H / image.height, 1);
            ctx.page.drawImage(image, {
              x,
              y: baselineY + 2,
              width: image.width * scale,
              height: image.height * scale,
            });
          } catch (error) {
            // A corrupt/unsupported signature image must not lose the voucher.
            console.error('[voucher-pdf] signature embed failed:', error);
          }
        }
      }

      ctx.page.drawLine({
        start: { x, y: baselineY },
        end: { x: x + SIG_BOX_W, y: baselineY },
        thickness: 0.8,
        color: BORDER,
      });
      ctx.page.drawText(safeLine(slot.label.toUpperCase()), {
        x, y: baselineY - 10, size: 6.5, font: ctx.fonts.bold, color: MUTED,
      });
      if (signature) {
        ctx.page.drawText(safeLine(signature.name || '-'), {
          x, y: baselineY - 21, size: 8.5, font: ctx.fonts.bold, color: INK,
        });
        const stamp = formatStamp(signature.signedAt);
        if (stamp !== '') {
          ctx.page.drawText(safeLine(stamp), {
            x, y: baselineY - 31, size: 6.5, font: ctx.fonts.regular, color: FAINT,
          });
        }
      } else {
        ctx.page.drawText(slot.required ? 'Not signed (required)' : 'Not signed', {
          x, y: baselineY - 21, size: 7.5, font: ctx.fonts.regular, color: FAINT,
        });
      }
    }

    ctx.y -= SIG_BLOCK_H + 6;
  }
}

/* ── Sections ──────────────────────────────────────────────────────────── */

function renderSectionBar(ctx: Ctx, section: VoucherSection): void {
  ensureSpace(ctx, 44);
  const barY = ctx.y - 17;
  ctx.page.drawRectangle({
    x: MARGIN, y: barY, width: CONTENT_W, height: 17, color: BAR_FILL,
  });
  ctx.page.drawRectangle({ x: MARGIN, y: barY, width: 3, height: 17, color: GOLD });
  ctx.page.drawText(safeLine(section.title.toUpperCase()), {
    x: MARGIN + 10, y: barY + 5, size: 8.5, font: ctx.fonts.bold, color: CHARCOAL,
  });
  ctx.y = barY - 12;
}

function renderAcknowledgement(ctx: Ctx, text: string): void {
  const lines = layoutRuns([{ text, color: rgb(0.3, 0.3, 0.3) }], ctx.fonts, 7.5, CONTENT_W - 16);
  const height = lines.length * 9.5 + 14;
  ensureSpace(ctx, height);
  ctx.page.drawRectangle({
    x: MARGIN, y: ctx.y - height + 6, width: CONTENT_W, height,
    color: rgb(0.975, 0.968, 0.958), borderColor: BORDER, borderWidth: 0.5,
  });
  drawLines(ctx.page, lines, MARGIN + 8, ctx.y - 6, 7.5, 9.5);
  ctx.y -= height + 8;
}

async function renderSection(
  ctx: Ctx,
  section: VoucherSection,
  loadImage: VoucherImageLoader,
): Promise<void> {
  renderSectionBar(ctx, section);

  let pending: VoucherField | null = null;
  for (const field of section.fields) {
    if (isFullWidth(field, ctx.fonts)) {
      if (pending) {
        renderFieldRow(ctx, [pending], section.key, false);
        pending = null;
      }
      renderFieldRow(ctx, [field], section.key, true);
      continue;
    }
    if (!pending) {
      pending = field;
      continue;
    }
    renderFieldRow(ctx, [pending, field], section.key, false);
    pending = null;
  }
  if (pending) renderFieldRow(ctx, [pending], section.key, false);

  if (section.acknowledgement) renderAcknowledgement(ctx, section.acknowledgement);
  await renderSignatures(ctx, section, loadImage);
  ctx.y -= 6;
}

function renderFootnotes(ctx: Ctx, footnotes: string[]): void {
  if (footnotes.length === 0) return;
  const runsPerNote = footnotes.map((note) =>
    layoutRuns([{ text: note, color: MUTED }], ctx.fonts, 6.5, CONTENT_W - 10),
  );
  const height = runsPerNote.reduce((sum, lines) => sum + lines.length * 8, 0) + 14;
  ensureSpace(ctx, height);

  ctx.page.drawLine({
    start: { x: MARGIN, y: ctx.y },
    end: { x: PAGE_W - MARGIN, y: ctx.y },
    thickness: 0.5,
    color: BORDER,
  });
  ctx.y -= 10;
  for (const lines of runsPerNote) {
    const used = drawLines(ctx.page, lines, MARGIN, ctx.y, 6.5, 8);
    ctx.y -= used;
  }
}

function renderPageNumbers(pages: PDFPage[], fonts: Fonts): void {
  pages.forEach((page, index) => {
    const label = `Page ${index + 1} of ${pages.length}`;
    page.drawText(label, {
      x: rightAlignedX(label, fonts.regular, 6.5),
      y: 26, size: 6.5, font: fonts.regular, color: FAINT,
    });
  });
}

/* ── Default signature loader ──────────────────────────────────────────── */

const PUBLIC_UPLOADS = path.join(process.cwd(), 'public');
const STORAGE_ROOT = process.env.FILE_STORAGE_ROOT
  ? path.resolve(process.cwd(), process.env.FILE_STORAGE_ROOT)
  : path.join(process.cwd(), 'storage');

/**
 * Resolve an app-relative `/uploads/…` path to bytes on disk. Only handles the
 * statically served shape written by /api/mobile/photos; `/api/uploads/<id>`
 * needs a DB lookup, so the generate route passes its own loader for that.
 * Returns null (never throws) for anything unresolvable.
 */
export async function defaultVoucherImageLoader(url: string): Promise<Buffer | null> {
  if (!url.startsWith('/uploads/') || url.includes('..')) return null;
  const relative = url.replace(/^\/+/, '');

  for (const root of [PUBLIC_UPLOADS, STORAGE_ROOT]) {
    const resolved = path.resolve(root, relative);
    if (!resolved.startsWith(`${path.resolve(root)}${path.sep}`)) continue;
    try {
      return await fs.readFile(resolved);
    } catch {
      // Try the next root.
    }
  }
  return null;
}

/* ── Entry point ───────────────────────────────────────────────────────── */

/**
 * Render `form` as an A4 PDF laid out by `template`.
 *
 * `loadImage` supplies signature PNG bytes for a `VoucherSignature.url`; it
 * returns null for anything it can't resolve and the slot renders unsigned.
 */
export async function renderVoucherPdf(
  form: VehicleVoucherForm,
  template: VoucherTemplate,
  loadImage: VoucherImageLoader = defaultVoucherImageLoader,
): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const fonts: Fonts = {
    regular: await doc.embedFont(StandardFonts.Helvetica),
    bold: await doc.embedFont(StandardFonts.HelveticaBold),
  };

  doc.setTitle(`${form.voucherNo} ${template.title}`);
  doc.setProducer('FleetOps');
  doc.setCreator('FleetOps');

  const first = doc.addPage([PAGE_W, PAGE_H]);
  const ctx: Ctx = {
    doc, page: first, pages: [first], y: 0, fonts, template, form,
  };
  drawHeader(ctx, false);

  // Fetch every signature image in parallel up front — the layout loop below
  // must stay sequential (shared cursor/page state), but its image awaits then
  // resolve instantly from this cache instead of serialising disk/network I/O.
  const signatureUrls = [...new Set(form.signatures.map((s) => s.url))];
  const prefetched = new Map(
    await Promise.all(
      signatureUrls.map(
        async (url) => [url, await loadImage(url).catch(() => null)] as const,
      ),
    ),
  );
  const cachedLoader: VoucherImageLoader = async (url) =>
    prefetched.has(url) ? (prefetched.get(url) ?? null) : loadImage(url);

  for (const section of template.sections) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- sections mutate shared layout state (cursor y, page breaks); rendering order is inherently sequential and all image I/O is prefetched above
    await renderSection(ctx, section, cachedLoader);
  }

  renderFootnotes(ctx, template.footnotes);
  renderPageNumbers(ctx.pages, fonts);

  return Buffer.from(await doc.save());
}
