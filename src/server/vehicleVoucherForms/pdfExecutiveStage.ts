/**
 * Executive look — one stage of a voucher (mockup A): the heading with its
 * "n of m recorded" counter, the two-column checklist with the chosen answer
 * in a dark pill, the other answers as labelled values, the readings + remarks
 * row, and the acknowledgement + signature panel. The full vehicle-condition
 * block follows (drawn by pdf.ts through `deps`), unchanged in content.
 *
 * Every function draws at `ctx.y` and moves it down; `deps.ensureSpace` may
 * start a continuation page first.
 */
import type { PDFImage, PDFPage, RGB } from 'pdf-lib';
import { fuelLabelFor } from '@/lib/vehicleCondition/compare';
import { fieldIsFlagged, detailVisible, isAnswered } from '@/lib/vehicleVouchers/stages';
import type { VehicleVoucherForm, VoucherField, VoucherSection } from '@/lib/vehicleVouchers/types';
import { CONTENT_W, MARGIN, formatStamp, safeLine, type Fonts } from '@/server/pdf/houseStyle';
import type { ConditionDto } from '@/server/vehicleCondition/rows';
import { wrapText } from './conditionBlock';
import { fitSignatureName } from './pdfDetailsStrip';
import {
  EXEC, HAIRLINE, LABEL_SIZE, drawImageIn, drawLabel, drawRoundedBox, drawRule, drawTracked, drawTrackedRight,
  formatVoucherDate, labelLines, type ExecCtx,
} from './pdfExecutive';
import { isChecklistRow, optionsFor, valueText } from './pdfFieldValues';

export interface ExecStageDeps {
  ensureSpace: (needed: number) => void;
  /** The embedded signature image for a slot, or null (unsigned / unreadable). */
  signatureImage: (slotKey: string) => Promise<PDFImage | null>;
  /** Draws the stage's full vehicle-condition block at the cursor (no-op when there is none). */
  renderCondition: () => void;
  /** True when the stage prints as one "pending" line. */
  pending: boolean;
  renderPending: () => void;
}

/** The stage's dashboard readings, printed only when at least one is known. */
export interface StageReadings {
  odometer: string | null;
  energy: string | null;
}

const BLANK = '-';
const COL_GAP = 27;
const COL_W = (CONTENT_W - COL_GAP) / 2;

const raw = (form: VehicleVoucherForm, section: VoucherSection, field: VoucherField): string =>
  valueText(form.formData[`${section.key}.${field.key}`]).trim();

/* ── Heading ───────────────────────────────────────────────────────────── */

const HEADING_H = 26;

/** Title, subtitle, right-hand note, and a 1.1pt charcoal rule. Used for stages and the photo sheet. */
export function renderExecHeading(
  ctx: ExecCtx,
  ensureSpace: (needed: number) => void,
  title: string,
  subtitle?: string,
  note?: { text: string; done: boolean },
): void {
  ensureSpace(HEADING_H + 40);
  const { page, fonts } = ctx;
  const baseline = ctx.y - 11;
  drawTracked(page, title, MARGIN, baseline, { size: 11, font: fonts.bold, color: EXEC.charcoal, tracking: 0.4 });
  if (subtitle) {
    const titleW = fonts.bold.widthOfTextAtSize(safeLine(title), 11) + 0.4 * title.length;
    drawTracked(page, subtitle, MARGIN + titleW + 9, baseline, { size: 8.5, font: fonts.regular, color: EXEC.muted });
  }
  if (note) {
    drawTrackedRight(page, note.text, MARGIN + CONTENT_W, baseline, {
      size: 8, font: fonts.bold, color: note.done ? EXEC.success : EXEC.goldText,
    });
  }
  drawRule(page, MARGIN, MARGIN + CONTENT_W, baseline - 8, 1.1, EXEC.charcoal);
  ctx.y = baseline - 8;
}

/** `{n} of {m} recorded` for a stage with checklist rows; undefined otherwise. */
export function recordedNote(form: VehicleVoucherForm, section: VoucherSection): { text: string; done: boolean } | undefined {
  const rows = section.fields.filter(isChecklistRow);
  if (rows.length === 0) return undefined;
  const answered = rows.filter((f) => isAnswered(form.formData[`${section.key}.${f.key}`])).length;
  return { text: `${answered} of ${rows.length} recorded`, done: answered === rows.length };
}

/* ── Checklist ─────────────────────────────────────────────────────────── */

const ROW_PAD = 6.5;
const ROW_LABEL_SIZE = 9.5;
const ROW_LINE_H = 11.5;
const DETAIL_SIZE = 8;
const DETAIL_LINE_H = 10;
const OPT_SIZE = 8;
const PILL_PAD_X = 6;
const PILL_H = 13;
const OPT_GAP = 4.5;

interface OptionMark { text: string; chosen: boolean; flagged: boolean; width: number }
interface RowLayout { field: VoucherField; labels: string[]; detail: string[]; options: OptionMark[]; optionsW: number; height: number }

function optionMarks(fonts: Fonts, field: VoucherField, chosen: string): OptionMark[] {
  return optionsFor(field).map((option) => {
    const picked = chosen !== '' && option.toLowerCase() === chosen.toLowerCase();
    const text = safeLine(option);
    const width = picked ? fonts.bold.widthOfTextAtSize(text, OPT_SIZE) + PILL_PAD_X * 2 : fonts.regular.widthOfTextAtSize(text, OPT_SIZE);
    return { text, chosen: picked, flagged: picked && fieldIsFlagged(field, option), width };
  });
}

function rowLayout(ctx: ExecCtx, section: VoucherSection, field: VoucherField): RowLayout {
  const { fonts, form } = ctx;
  const chosen = raw(form, section, field);
  const options = optionMarks(fonts, field, chosen);
  const optionsW = options.reduce((sum, o) => sum + o.width, 0) + OPT_GAP * Math.max(0, options.length - 1);
  const labelW = Math.max(60, COL_W - optionsW - 10);
  const labels = wrapText(field.label, fonts.regular, ROW_LABEL_SIZE, labelW);
  const detailText = valueText(form.formData[`${section.key}.${field.key}.detail`]).trim();
  const showDetail = field.kind === 'selectDetail' && detailText !== '' && detailVisible(field, form.formData[`${section.key}.${field.key}`]);
  const detail = showDetail
    ? wrapText(`${field.detailLabel ? `${field.detailLabel}: ` : ''}${detailText}`, fonts.regular, DETAIL_SIZE, labelW)
    : [];
  const height = ROW_PAD * 2 + labels.length * ROW_LINE_H + detail.length * DETAIL_LINE_H;
  return { field, labels, detail, options, optionsW, height };
}

function drawOptions(page: PDFPage, fonts: Fonts, row: RowLayout, right: number, centreY: number): void {
  let x = right - row.optionsW;
  for (const option of row.options) {
    const baseline = centreY - OPT_SIZE * 0.35;
    if (option.chosen) {
      drawRoundedBox(page, x, centreY - PILL_H / 2, option.width, PILL_H, { fill: EXEC.charcoal, radius: 3 });
      page.drawText(option.text, { x: x + PILL_PAD_X, y: baseline, size: OPT_SIZE, font: fonts.bold, color: EXEC.white });
      if (option.flagged) {
        // A chosen problem answer is underlined too, so it reads on a grey-scale copy.
        drawRule(page, x + PILL_PAD_X, x + option.width - PILL_PAD_X, baseline - 1.5, 0.6, EXEC.white);
      }
    } else {
      page.drawText(option.text, { x, y: baseline, size: OPT_SIZE, font: fonts.regular, color: EXEC.faint });
    }
    x += option.width + OPT_GAP;
  }
}

function drawRow(ctx: ExecCtx, row: RowLayout, x: number, top: number, ruled: boolean): void {
  const { page, fonts } = ctx;
  const firstBaseline = top - ROW_PAD - ROW_LABEL_SIZE * 0.8;
  row.labels.forEach((line, i) => {
    page.drawText(line, { x, y: firstBaseline - i * ROW_LINE_H, size: ROW_LABEL_SIZE, font: fonts.regular, color: EXEC.ink2 });
  });
  const detailTop = firstBaseline - row.labels.length * ROW_LINE_H + 1.5;
  row.detail.forEach((line, i) => {
    page.drawText(line, { x, y: detailTop - i * DETAIL_LINE_H, size: DETAIL_SIZE, font: fonts.regular, color: EXEC.charcoal });
  });
  drawOptions(page, fonts, row, x + COL_W, firstBaseline + ROW_LABEL_SIZE * 0.3);
  if (ruled) drawRule(page, x, x + COL_W, top - row.height, HAIRLINE, EXEC.rowRule);
}

/** The stage's checklist rows: first half down the left column, the rest down the right. */
function renderChecklist(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): void {
  const rows = section.fields.filter(isChecklistRow).map((field) => rowLayout(ctx, section, field));
  if (rows.length === 0) return;
  const half = Math.ceil(rows.length / 2);
  const left = rows.slice(0, half);
  const right = rows.slice(half);
  for (let i = 0; i < half; i += 1) {
    const pair = [left[i], right[i]].filter((row): row is RowLayout => row !== undefined);
    const height = Math.max(...pair.map((row) => row.height));
    deps.ensureSpace(height);
    drawRow(ctx, left[i], MARGIN, ctx.y, i < half - 1);
    if (right[i]) drawRow(ctx, right[i], MARGIN + COL_W + COL_GAP, ctx.y, i < right.length - 1);
    ctx.y -= height;
  }
  ctx.y -= 14;
}

/* ── Labelled values (date, time, sign-off answers) ────────────────────── */

const VALUE_COLS = 4;
const VALUE_GAP = 15;
const VALUE_SIZE = 9.5;

function printedValue(field: VoucherField, value: string): string {
  if (value === '') return BLANK;
  return field.kind === 'date' ? formatVoucherDate(value) : value;
}

/** Fields that are neither checklist rows nor notes, four to a row: label over value. */
function renderValues(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): void {
  const fields = section.fields.filter((f) => !isChecklistRow(f) && f.kind !== 'textarea');
  const cellW = (CONTENT_W - VALUE_GAP * (VALUE_COLS - 1)) / VALUE_COLS;
  const { page, fonts, form } = ctx;
  for (let start = 0; start < fields.length; start += VALUE_COLS) {
    const cells = fields.slice(start, start + VALUE_COLS).map((field) => {
      const value = raw(form, section, field);
      return {
        labels: labelLines(fonts, field.label, cellW),
        values: wrapText(printedValue(field, value), fonts.bold, VALUE_SIZE, cellW),
        blank: value === '',
      };
    });
    const labelH = Math.max(...cells.map((c) => c.labels.length)) * 8.5;
    const height = labelH + 4 + Math.max(...cells.map((c) => c.values.length)) * 11.5 + 8;
    deps.ensureSpace(height);
    cells.forEach((cell, i) => {
      const x = MARGIN + i * (cellW + VALUE_GAP);
      cell.labels.forEach((line, n) => drawLabel(page, fonts, line, x, ctx.y - LABEL_SIZE - n * 8.5));
      cell.values.forEach((line, n) => {
        page.drawText(line, {
          x, y: ctx.y - labelH - 4 - VALUE_SIZE * 0.85 - n * 11.5, size: VALUE_SIZE,
          font: cell.blank ? fonts.regular : fonts.bold, color: cell.blank ? EXEC.faint : EXEC.charcoal,
        });
      });
    });
    ctx.y -= height;
  }
  ctx.y -= 8;
}

/* ── Readings + remarks ────────────────────────────────────────────────── */

const BOX_PAD = 10;
const NOTE_SIZE = 9.4;
const NOTE_LINE_H = 12;
const READINGS_W = CONTENT_W * 0.4;

function noteLines(fonts: Fonts, text: string, width: number): string[] {
  if (text === '') return [BLANK];
  return text.split(/\r?\n/).flatMap((paragraph) => (paragraph.trim() === '' ? [''] : wrapText(paragraph, fonts.regular, NOTE_SIZE, width)));
}

function drawReadingsBox(ctx: ExecCtx, readings: StageReadings, top: number, height: number): void {
  const { page, fonts } = ctx;
  drawRoundedBox(page, MARGIN, top - height, READINGS_W, height, { border: EXEC.border });
  const cellW = (READINGS_W - BOX_PAD * 2) / 2;
  [['Odometer', readings.odometer], ['Fuel / EV', readings.energy]].forEach(([label, value], i) => {
    const x = MARGIN + BOX_PAD + i * cellW;
    drawLabel(page, fonts, label ?? '', x, top - BOX_PAD - LABEL_SIZE + 1);
    page.drawText(safeLine(value ?? BLANK), {
      x, y: top - BOX_PAD - LABEL_SIZE - 16, size: 9.75, font: value ? fonts.bold : fonts.regular, color: value ? EXEC.charcoal : EXEC.faint,
    });
  });
}

/** Readings box (only when the stage has a reading) beside the stage's note boxes. */
function renderReadingsAndNotes(ctx: ExecCtx, section: VoucherSection, readings: StageReadings | null, deps: ExecStageDeps): void {
  const notes = section.fields.filter((f) => f.kind === 'textarea');
  const showReadings = readings !== null && (readings.odometer !== null || readings.energy !== null);
  if (notes.length === 0 && !showReadings) return;
  const { page, fonts, form } = ctx;
  const notesX = showReadings ? MARGIN + READINGS_W + 15 : MARGIN;
  const notesW = MARGIN + CONTENT_W - notesX;
  const boxes = notes.map((field) => {
    const value = raw(form, section, field);
    const lines = noteLines(fonts, value, notesW - BOX_PAD * 2);
    return { field, lines, blank: value === '', height: BOX_PAD * 2 + LABEL_SIZE + 6 + lines.length * NOTE_LINE_H };
  });
  const notesH = boxes.reduce((sum, b) => sum + b.height, 0) + 8 * Math.max(0, boxes.length - 1);
  const readingsH = 44;
  const height = Math.max(notesH, showReadings ? readingsH : 0);
  deps.ensureSpace(height);
  const top = ctx.y;
  if (showReadings) drawReadingsBox(ctx, readings, top, Math.max(readingsH, notes.length > 0 ? notesH : 0));
  let y = top;
  for (const box of boxes) {
    drawRoundedBox(page, notesX, y - box.height, notesW, box.height, { border: EXEC.border });
    drawLabel(page, fonts, box.field.label, notesX + BOX_PAD, y - BOX_PAD - LABEL_SIZE + 1);
    box.lines.forEach((line, n) => {
      page.drawText(line, {
        x: notesX + BOX_PAD, y: y - BOX_PAD - LABEL_SIZE - 6 - NOTE_SIZE * 0.85 - n * NOTE_LINE_H + 2,
        size: NOTE_SIZE, font: fonts.regular, color: box.blank ? EXEC.faint : EXEC.charcoal,
      });
    });
    y -= box.height + 8;
  }
  ctx.y = top - height - 16;
}

/* ── Acknowledgement + signature ───────────────────────────────────────── */

const PANEL_PAD_X = 15;
const PANEL_PAD_Y = 13.5;
const PANEL_GAP = 18;
const ACK_SIZE = 8;
const ACK_LINE_H = 12;
const SIG_AREA_H = 44;
const SIG_TEXT = 7.9;
const SIG_LINE_H = 10.5;
const SIG_GAP = 10;

interface SlotPrint {
  slot: VoucherSection['signatures'][number];
  signature: VehicleVoucherForm['signatures'][number] | undefined;
  image: PDFImage | null;
  /** Slot label wrapped beside the state. */
  labels: string[];
  state: { text: string; color: RGB };
  height: number;
}

/** Signed time when signed; otherwise REQUIRED / NOT SIGNED. */
function slotState(slot: SlotPrint['slot'], signature: SlotPrint['signature']): SlotPrint['state'] {
  if (signature) return { text: formatStamp(signature.signedAt) || 'Signed', color: EXEC.muted };
  return slot.required ? { text: 'REQUIRED', color: EXEC.goldText } : { text: 'NOT SIGNED', color: EXEC.faint };
}

function slotPrint(fonts: Fonts, slot: SlotPrint['slot'], signature: SlotPrint['signature'], image: PDFImage | null, width: number): SlotPrint {
  const state = slotState(slot, signature);
  const stateW = fonts.regular.widthOfTextAtSize(safeLine(state.text), SIG_TEXT);
  const labels = wrapText(slot.label, fonts.bold, SIG_TEXT, Math.max(40, width - stateW - 8));
  return { slot, signature, image, labels, state, height: SIG_AREA_H + 12 + labels.length * SIG_LINE_H };
}

/** Signature over a charcoal line; slot label + signed time; signer name. */
function drawSignatureBlock(ctx: ExecCtx, print: SlotPrint, x: number, top: number, width: number): void {
  const { page, fonts } = ctx;
  const lineY = top - SIG_AREA_H;
  if (print.image) drawImageIn(page, print.image, x, lineY + 3, width * 0.8, SIG_AREA_H - 6, true);
  drawRule(page, x, x + width, lineY, HAIRLINE, EXEC.charcoal);
  const rowY = lineY - 12;
  print.labels.forEach((line, n) => {
    page.drawText(line, { x, y: rowY - n * SIG_LINE_H, size: SIG_TEXT, font: fonts.bold, color: EXEC.charcoal });
  });
  drawTrackedRight(page, print.state.text, x + width, rowY, { size: SIG_TEXT, font: fonts.regular, color: print.state.color });
  const name = fitSignatureName(print.signature?.name || BLANK, fonts.regular, SIG_TEXT, width);
  page.drawText(name.text, { x, y: rowY - print.labels.length * SIG_LINE_H, size: name.size, font: fonts.regular, color: EXEC.muted });
}

/** Warm panel: acknowledgement wording left, one signature block per slot right. */
async function renderAckAndSignatures(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): Promise<void> {
  const ack = section.acknowledgement ?? '';
  if (ack === '' && section.signatures.length === 0) return;
  const innerW = CONTENT_W - PANEL_PAD_X * 2 - PANEL_GAP;
  const leftW = (innerW * 1.25) / 2.25;
  const rightW = innerW - leftW;
  const ackLines = ack === '' ? [] : wrapText(ack, ctx.fonts.regular, ACK_SIZE, section.signatures.length > 0 ? leftW : innerW + PANEL_GAP);
  const bySlot = new Map(ctx.form.signatures.map((s) => [s.slotKey, s]));
  const prints: SlotPrint[] = [];
  for (const slot of section.signatures) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- images resolve from the renderVoucherPdf prefetch cache; embeds must follow layout order on the shared pdf-lib doc
    const image = await deps.signatureImage(slot.key);
    prints.push(slotPrint(ctx.fonts, slot, bySlot.get(slot.key), image, rightW));
  }
  const slotsH = prints.reduce((sum, p) => sum + p.height, 0) + SIG_GAP * Math.max(0, prints.length - 1);
  const height = PANEL_PAD_Y * 2 + Math.max(ackLines.length * ACK_LINE_H, slotsH);
  deps.ensureSpace(height);
  const top = ctx.y;
  drawRoundedBox(ctx.page, MARGIN, top - height, CONTENT_W, height, { fill: EXEC.panel });
  ackLines.forEach((line, n) => {
    ctx.page.drawText(line, {
      x: MARGIN + PANEL_PAD_X, y: top - PANEL_PAD_Y - ACK_SIZE - n * ACK_LINE_H + 1, size: ACK_SIZE, font: ctx.fonts.regular, color: EXEC.ink2,
    });
  });
  let slotTop = top - PANEL_PAD_Y;
  for (const print of prints) {
    drawSignatureBlock(ctx, print, MARGIN + PANEL_PAD_X + leftW + PANEL_GAP, slotTop, rightW);
    slotTop -= print.height + SIG_GAP;
  }
  ctx.y = top - height - 18;
}

/* ── The stage ─────────────────────────────────────────────────────────── */

/**
 * Heading, then (unless pending) checklist, labelled values, readings + notes,
 * acknowledgement + signatures, and the full condition block last.
 */
export async function renderExecutiveSection(
  ctx: ExecCtx,
  section: VoucherSection,
  readings: StageReadings | null,
  deps: ExecStageDeps,
): Promise<void> {
  renderExecHeading(ctx, deps.ensureSpace, section.title, section.subtitle, recordedNote(ctx.form, section));
  ctx.y -= 4;
  if (deps.pending) {
    deps.renderPending();
    return;
  }
  renderChecklist(ctx, section, deps);
  renderValues(ctx, section, deps);
  renderReadingsAndNotes(ctx, section, readings, deps);
  await renderAckAndSignatures(ctx, section, deps);
  deps.renderCondition();
}

/**
 * Each stage's readings from its own condition row — the odometer and fuel /
 * EV the sign gate requires before the stage is signed (ruling: the PDF's
 * inputs carry no separate dashboard reading, so the stage's condition is the
 * source). A stage without a reading is absent and prints no readings box.
 */
export function stageReadingsOf(conditions: readonly ConditionDto[]): Map<string, StageReadings> {
  const out = new Map<string, StageReadings>();
  for (const c of conditions) {
    const odometer = c.odometerKm === null ? null : `${c.odometerKm.toLocaleString('en-SG')} km`;
    const energy = c.energy === 'FUEL' && c.fuelEighths !== null
      ? fuelLabelFor(c.fuelEighths)
      : c.energy === 'EV' && c.batteryPct !== null ? `${c.batteryPct}%` : null;
    if (odometer !== null || energy !== null) out.set(c.sectionKey, { odometer, energy });
  }
  return out;
}
