/**
 * Executive look — one stage of a voucher (mockup A): the heading with its
 * "n of m recorded" counter, the two-column checklist with the chosen answer
 * in a dark pill, the other answers as labelled values, the readings + remarks
 * row, and the acknowledgement + signature panel. The full vehicle-condition
 * block follows (drawn by pdf.ts through `deps`), unchanged in content.
 *
 * Part 2 (2026-12-14) adds what the other forms need: a group heading above a
 * stage (an exchange's "Form 1 · Customer vehicle"), a section with only a few
 * choices printed as full-width choice rows after its values, sections without
 * a signature, and signatures side by side when there is no wording beside them.
 *
 * Every function draws at `ctx.y` and moves it down; `deps.ensureSpace` may
 * start a continuation page first.
 */
import type { PDFImage, PDFPage, RGB } from 'pdf-lib';
import { fuelLabelFor } from '@/lib/vehicleCondition/compare';
import { detailVisible, isAnswered } from '@/lib/vehicleVouchers/stages';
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
  /** Form keys the summary strip already prints; left out of the stage. */
  consumed: ReadonlySet<string>;
  /** Printed under the heading instead of the stage (an old voucher's Close done on another voucher). */
  replacedBy: string | null;
  renderNote: (text: string) => void;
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

const GROUP_H = 20;
const GROUP_SIZE = 7.5;
const GROUP_TRACKING = 1.35;

/** `FORM 1 · CUSTOMER VEHICLE` with a gold hairline to the right edge; kept with the stage heading under it. */
function renderExecGroup(ctx: ExecCtx, ensureSpace: (needed: number) => void, group: string): void {
  ensureSpace(GROUP_H + HEADING_H + 40);
  const { page, fonts } = ctx;
  const text = group.toUpperCase();
  const baseline = ctx.y - GROUP_SIZE;
  const style = { size: GROUP_SIZE, font: fonts.bold, color: EXEC.goldText, tracking: GROUP_TRACKING };
  drawTracked(page, text, MARGIN, baseline, style);
  const textW = fonts.bold.widthOfTextAtSize(safeLine(text), GROUP_SIZE) + GROUP_TRACKING * Math.max(0, text.length - 1);
  drawRule(page, MARGIN + textW + 9, MARGIN + CONTENT_W, baseline + GROUP_SIZE * 0.35, HAIRLINE, EXEC.gold);
  ctx.y -= GROUP_H;
}

/** A section with fewer choice rows than this is not a checklist: its choices print full width, uncounted. */
const CHECKLIST_MIN_ROWS = 4;

const isChecklist = (section: VoucherSection): boolean => section.fields.filter(isChecklistRow).length >= CHECKLIST_MIN_ROWS;

/** `{n} of {m} recorded` for a stage with a checklist; undefined otherwise. */
export function recordedNote(form: VehicleVoucherForm, section: VoucherSection): { text: string; done: boolean } | undefined {
  const rows = section.fields.filter(isChecklistRow);
  if (!isChecklist(section)) return undefined;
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

/** Every chosen answer is the same plain charcoal pill (ruling R10, mockup A). */
interface OptionMark { text: string; chosen: boolean; width: number }
interface RowLayout { field: VoucherField; labels: string[]; detail: string[]; options: OptionMark[]; optionsW: number; height: number }

function optionMarks(fonts: Fonts, field: VoucherField, chosen: string): OptionMark[] {
  return optionsFor(field).map((option) => {
    const picked = chosen !== '' && option.toLowerCase() === chosen.toLowerCase();
    const text = safeLine(option);
    const width = picked ? fonts.bold.widthOfTextAtSize(text, OPT_SIZE) + PILL_PAD_X * 2 : fonts.regular.widthOfTextAtSize(text, OPT_SIZE);
    return { text, chosen: picked, width };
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

/** One option at `x`: the chosen one white on its charcoal pill, the others plain grey. */
function drawOption(page: PDFPage, fonts: Fonts, option: OptionMark, x: number, centreY: number): void {
  const baseline = centreY - OPT_SIZE * 0.35;
  if (option.chosen) {
    drawRoundedBox(page, x, centreY - PILL_H / 2, option.width, PILL_H, { fill: EXEC.charcoal, radius: 3 });
    page.drawText(option.text, { x: x + PILL_PAD_X, y: baseline, size: OPT_SIZE, font: fonts.bold, color: EXEC.white });
    return;
  }
  page.drawText(option.text, { x, y: baseline, size: OPT_SIZE, font: fonts.regular, color: EXEC.faint });
}

function drawOptions(page: PDFPage, fonts: Fonts, row: RowLayout, right: number, centreY: number): void {
  let x = right - row.optionsW;
  for (const option of row.options) {
    drawOption(page, fonts, option, x, centreY);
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

/* ── Choice rows (a section with only a few choices) ───────────────────── */

const CHOICE_LABEL_W = 150;
const CHOICE_X = MARGIN + CHOICE_LABEL_W + 12;
const CHOICE_W = MARGIN + CONTENT_W - CHOICE_X;
const CHOICE_LINE_H = PILL_H + 3.5;

interface ChoiceLayout { field: VoucherField; labels: string[]; lines: OptionMark[][]; detail: string[]; height: number }

/** Options in printed order, wrapped to the width right of the label. */
function flowOptions(options: OptionMark[]): OptionMark[][] {
  const lines: OptionMark[][] = [];
  let line: OptionMark[] = [];
  let used = 0;
  for (const option of options) {
    const next = used === 0 ? option.width : used + OPT_GAP * 2 + option.width;
    if (next > CHOICE_W && line.length > 0) {
      lines.push(line);
      line = [option];
      used = option.width;
      continue;
    }
    line.push(option);
    used = next;
  }
  if (line.length > 0) lines.push(line);
  return lines;
}

function choiceLayout(ctx: ExecCtx, section: VoucherSection, field: VoucherField): ChoiceLayout {
  const { fonts, form } = ctx;
  const chosen = raw(form, section, field);
  const marks = optionMarks(fonts, field, chosen);
  // An answer that is not one of the printed options (an old form's wording) is still printed, as the chosen one.
  const known = chosen === '' || marks.some((m) => m.chosen);
  const text = safeLine(chosen);
  const all = known ? marks : [...marks, { text, chosen: true, width: fonts.bold.widthOfTextAtSize(text, OPT_SIZE) + PILL_PAD_X * 2 }];
  const lines = flowOptions(all);
  const labels = wrapText(field.label, fonts.regular, ROW_LABEL_SIZE, CHOICE_LABEL_W);
  const detailText = valueText(form.formData[`${section.key}.${field.key}.detail`]).trim();
  const showDetail = field.kind === 'selectDetail' && detailText !== '' && detailVisible(field, form.formData[`${section.key}.${field.key}`]);
  const detail = showDetail
    ? wrapText(`${field.detailLabel ? `${field.detailLabel}: ` : ''}${detailText}`, fonts.regular, DETAIL_SIZE, CHOICE_W)
    : [];
  const body = Math.max(labels.length * ROW_LINE_H, lines.length * CHOICE_LINE_H + detail.length * DETAIL_LINE_H);
  return { field, labels, lines, detail, height: ROW_PAD * 2 + body };
}

function drawChoice(ctx: ExecCtx, row: ChoiceLayout, top: number, ruled: boolean): void {
  const { page, fonts } = ctx;
  const firstBaseline = top - ROW_PAD - ROW_LABEL_SIZE * 0.8;
  row.labels.forEach((line, i) => {
    page.drawText(line, { x: MARGIN, y: firstBaseline - i * ROW_LINE_H, size: ROW_LABEL_SIZE, font: fonts.regular, color: EXEC.ink2 });
  });
  row.lines.forEach((line, n) => {
    const centreY = firstBaseline + ROW_LABEL_SIZE * 0.3 - n * CHOICE_LINE_H;
    let x = CHOICE_X;
    for (const option of line) {
      drawOption(page, fonts, option, x, centreY);
      x += option.width + OPT_GAP * 2;
    }
  });
  const detailTop = firstBaseline - row.lines.length * CHOICE_LINE_H + 1.5;
  row.detail.forEach((line, i) => {
    page.drawText(line, { x: CHOICE_X, y: detailTop - i * DETAIL_LINE_H, size: DETAIL_SIZE, font: fonts.regular, color: EXEC.charcoal });
  });
  if (ruled) drawRule(page, MARGIN, MARGIN + CONTENT_W, top - row.height, HAIRLINE, EXEC.rowRule);
}

/** Each choice on its own full-width row: label left, every option right of it, the chosen one in its pill. */
function renderChoiceRows(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): void {
  const rows = section.fields.filter(isChecklistRow).map((field) => choiceLayout(ctx, section, field));
  if (rows.length === 0) return;
  rows.forEach((row, index) => {
    deps.ensureSpace(row.height);
    drawChoice(ctx, row, ctx.y, index < rows.length - 1);
    ctx.y -= row.height;
  });
  ctx.y -= 12;
}

/* ── Labelled values (date, time, sign-off answers) ────────────────────── */

interface FieldRun { choices: boolean; fields: VoucherField[] }

/** The section's values and choices as runs in the form's own order (notes print after, with the readings). */
function fieldRuns(section: VoucherSection): FieldRun[] {
  const fields = section.fields.filter((field) => field.kind !== 'textarea');
  // A run starts at the first field and wherever a field is the other kind than the one before it.
  const starts = fields.flatMap((field, i) => (i === 0 || isChecklistRow(field) !== isChecklistRow(fields[i - 1]) ? [i] : []));
  return starts.map((start, n) => ({ choices: isChecklistRow(fields[start]), fields: fields.slice(start, starts[n + 1] ?? fields.length) }));
}

/** A section that is not a checklist: values four to a row and each choice on its own row, in the form's order. */
function renderInOrder(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): void {
  for (const run of fieldRuns(section)) {
    const part: VoucherSection = { ...section, fields: run.fields };
    if (run.choices) renderChoiceRows(ctx, part, deps);
    else renderValues(ctx, part, deps);
  }
}

const VALUE_COLS = 4;
const VALUE_GAP = 15;
const VALUE_SIZE = 9.5;

function printedValue(field: VoucherField, value: string): string {
  if (value === '') return BLANK;
  return field.kind === 'date' ? formatVoucherDate(value) : value;
}

/**
 * Fields that are neither checklist rows nor notes, four to a row: label over
 * value. The last cell of a row that is not full takes the rest of the width,
 * so a lone address or a long answer is not wrapped into a quarter column.
 */
function renderValues(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): void {
  const fields = section.fields.filter((f) => !isChecklistRow(f) && f.kind !== 'textarea');
  if (fields.length === 0) return;
  const cellW = (CONTENT_W - VALUE_GAP * (VALUE_COLS - 1)) / VALUE_COLS;
  const { fonts, form } = ctx;
  for (let start = 0; start < fields.length; start += VALUE_COLS) {
    const inRow = fields.slice(start, start + VALUE_COLS);
    const cells = inRow.map((field, i) => {
      const value = raw(form, section, field);
      const width = i === inRow.length - 1 ? CONTENT_W - i * (cellW + VALUE_GAP) : cellW;
      return {
        labels: labelLines(fonts, field.label, width),
        values: wrapText(printedValue(field, value), fonts.bold, VALUE_SIZE, width),
        blank: value === '',
      };
    });
    const labelH = Math.max(...cells.map((c) => c.labels.length)) * 8.5;
    const height = labelH + 4 + Math.max(...cells.map((c) => c.values.length)) * 11.5 + 8;
    deps.ensureSpace(height);
    // Read after ensureSpace: it may have started a new page.
    const { page } = ctx;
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
  const { fonts, form } = ctx;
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
  // Read after ensureSpace: it may have started a new page.
  const { page } = ctx;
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

/** The section's slots measured for `width`, their images embedded in slot order. */
async function slotPrints(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps, width: number): Promise<SlotPrint[]> {
  const bySlot = new Map(ctx.form.signatures.map((s) => [s.slotKey, s]));
  const prints: SlotPrint[] = [];
  for (const slot of section.signatures) {
    // react-doctor-disable-next-line react-doctor/async-await-in-loop -- images resolve from the renderVoucherPdf prefetch cache; embeds must follow layout order on the shared pdf-lib doc
    const image = await deps.signatureImage(slot.key);
    prints.push(slotPrint(ctx.fonts, slot, bySlot.get(slot.key), image, width));
  }
  return prints;
}

const SIG_COLS = 2;

/** Warm panel with no wording: the signature blocks side by side, two to a row (Done by | Acknowledged by). */
async function renderSignatureRow(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): Promise<void> {
  const width = (CONTENT_W - PANEL_PAD_X * 2 - PANEL_GAP * (SIG_COLS - 1)) / SIG_COLS;
  const prints = await slotPrints(ctx, section, deps, width);
  for (let start = 0; start < prints.length; start += SIG_COLS) {
    const pair = prints.slice(start, start + SIG_COLS);
    const height = PANEL_PAD_Y * 2 + Math.max(...pair.map((print) => print.height));
    deps.ensureSpace(height);
    const top = ctx.y;
    drawRoundedBox(ctx.page, MARGIN, top - height, CONTENT_W, height, { fill: EXEC.panel });
    pair.forEach((print, column) => {
      drawSignatureBlock(ctx, print, MARGIN + PANEL_PAD_X + column * (width + PANEL_GAP), top - PANEL_PAD_Y, width);
    });
    ctx.y = top - height - (start + SIG_COLS < prints.length ? SIG_GAP : 18);
  }
}

/** Warm panel: acknowledgement wording left, one signature block per slot right. */
async function renderAckAndSignatures(ctx: ExecCtx, section: VoucherSection, deps: ExecStageDeps): Promise<void> {
  const ack = section.acknowledgement ?? '';
  if (ack === '' && section.signatures.length === 0) return;
  if (ack === '') {
    await renderSignatureRow(ctx, section, deps);
    return;
  }
  const innerW = CONTENT_W - PANEL_PAD_X * 2 - PANEL_GAP;
  const leftW = (innerW * 1.25) / 2.25;
  const rightW = innerW - leftW;
  const ackLines = wrapText(ack, ctx.fonts.regular, ACK_SIZE, section.signatures.length > 0 ? leftW : innerW + PANEL_GAP);
  const prints = await slotPrints(ctx, section, deps, rightW);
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
 * Group heading (when the section opens a group), heading, then — unless the
 * stage is pending or was done on another voucher — its fields, readings +
 * notes, acknowledgement + signatures, and the full condition block last.
 * A checklist prints first, in two columns; a section with only a few choices
 * prints its values and choices in the form's own order, each choice on a
 * full-width row.
 * Fields the summary strip prints are left out; a section with no signature
 * and nothing left to print is skipped altogether.
 */
export async function renderExecutiveSection(
  ctx: ExecCtx,
  section: VoucherSection,
  readings: StageReadings | null,
  deps: ExecStageDeps,
): Promise<void> {
  const fields = section.fields.filter((field) => !deps.consumed.has(`${section.key}.${field.key}`));
  if (fields.length === 0 && section.signatures.length === 0) return;
  const printed: VoucherSection = fields.length === section.fields.length ? section : { ...section, fields };

  if (section.group) renderExecGroup(ctx, deps.ensureSpace, section.group);
  // A stage that is not filled in on this voucher (pending, or closed on another) has nothing to count.
  const filledHere = deps.replacedBy === null && !deps.pending;
  renderExecHeading(ctx, deps.ensureSpace, section.title, section.subtitle, filledHere ? recordedNote(ctx.form, printed) : undefined);
  ctx.y -= 4;
  if (deps.replacedBy !== null) {
    deps.renderNote(deps.replacedBy);
    return;
  }
  if (deps.pending) {
    deps.renderPending();
    return;
  }
  if (isChecklist(printed)) {
    renderChecklist(ctx, printed, deps);
    renderValues(ctx, printed, deps);
  } else {
    ctx.y -= 6;
    renderInOrder(ctx, printed, deps);
  }
  renderReadingsAndNotes(ctx, printed, readings, deps);
  await renderAckAndSignatures(ctx, printed, deps);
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
