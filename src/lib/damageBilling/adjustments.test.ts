import { describe, expect, it } from 'vitest';
import {
  applyAdjustments, canSign, DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD, EMPTY_OPTIONS, hasUnapprovedRaise, lineKeyOf, statusAfterSave, totalsOf,
  type AssessmentOptions,
} from './adjustments';
import { DEFAULT_RATES } from './defaultRates';
import { priceAssessment } from './engine';
import { saveAssessmentSchema } from './assessmentSchemas';
import type { EngineLine } from './engine';

const line = (over: Partial<EngineLine>): EngineLine => ({
  kind: 'SCRATCH', label: 'Scratch repair (2 panels)', markIds: ['m1', 'm2'], panelIds: ['bonnet', 'roof'],
  quantity: 2, unitRate: 100, amount: 200, ...over,
});
const SCRATCH = line({});
const FUEL = line({ kind: 'FUEL', label: 'Fuel top-up (2/8 tank)', markIds: [], panelIds: [], quantity: 2, unitRate: 10, amount: 20 });
const CLEANING_NULL = line({ kind: 'CLEANING', label: 'Cleaning', markIds: [], panelIds: [], quantity: 1, unitRate: null, amount: null });
const KEY = line({ kind: 'KEYS', label: 'Missing: Remote key set', markIds: [], panelIds: [], quantity: 1, unitRate: 80, amount: 80 });
const opts = (o: Partial<AssessmentOptions>): AssessmentOptions => ({ ...EMPTY_OPTIONS, ...o });

describe('lineKeyOf', () => {
  it('one-per-assessment kinds key by kind (survive a panel count change)', () => {
    expect(lineKeyOf(SCRATCH)).toBe('SCRATCH');
    expect(lineKeyOf({ ...SCRATCH, label: 'Scratch repair (3 panels)', markIds: ['m1', 'm2', 'm3'] })).toBe('SCRATCH');
  });
  it('mark lines key by sorted mark ids, item lines by label', () => {
    expect(lineKeyOf(line({ kind: 'WORKSHOP_QUOTE', markIds: ['b', 'a'] }))).toBe('WORKSHOP_QUOTE:a,b');
    expect(lineKeyOf(KEY)).toBe('KEYS:Missing: Remote key set');
  });
});

describe('applyAdjustments', () => {
  it('no edits → engine lines as-is', () => {
    const r = applyAdjustments([SCRATCH, FUEL], EMPTY_OPTIONS);
    expect(r.issues).toEqual([]);
    expect(r.lines.map((l) => [l.lineKey, l.amount, l.engineAmount, l.raised])).toEqual([
      ['SCRATCH', 200, 200, false], ['FUEL', 20, 20, false],
    ]);
  });

  it('lowering needs a reason', () => {
    expect(applyAdjustments([SCRATCH], opts({ lineEdits: [{ lineKey: 'SCRATCH', amount: 150 }] })).issues).toHaveLength(1);
    const ok = applyAdjustments([SCRATCH], opts({ lineEdits: [{ lineKey: 'SCRATCH', amount: 150, reason: ' goodwill ' }] }));
    expect(ok.issues).toEqual([]);
    expect(ok.lines[0]).toMatchObject({ amount: 150, engineAmount: 200, adjustReason: 'goodwill', raised: false });
  });

  it('raising an engine-priced line is a raise (and needs a reason)', () => {
    expect(applyAdjustments([SCRATCH], opts({ lineEdits: [{ lineKey: 'SCRATCH', amount: 250 }] })).issues).toHaveLength(1);
    const r = applyAdjustments([SCRATCH], opts({ lineEdits: [{ lineKey: 'SCRATCH', amount: 250, reason: 'deep' }] }));
    expect(r.lines[0]).toMatchObject({ amount: 250, raised: true, approved: false });
    expect(hasUnapprovedRaise(r.lines)).toBe(true);
  });

  it('pricing a "price needed" line is NOT a raise and needs no reason', () => {
    const r = applyAdjustments([CLEANING_NULL], opts({ lineEdits: [{ lineKey: 'CLEANING', amount: 90 }] }));
    expect(r.issues).toEqual([]);
    expect(r.lines[0]).toMatchObject({ amount: 90, engineAmount: null, raised: false });
  });

  it('a manual line above $0 is a raise (else remove + re-add by hand skips the manager); it needs a label and a reason', () => {
    const r = applyAdjustments([], opts({ manualLines: [{ id: 'ml1', label: 'Towing', amount: 300, reason: 'tow to yard' }] }));
    expect(r.issues).toEqual([]);
    expect(r.lines[0]).toMatchObject({ kind: 'MANUAL', lineKey: 'manual:ml1', amount: 300, raised: true, approved: false, manual: true });
    expect(applyAdjustments([], opts({ manualLines: [{ id: 'ml1', label: 'Note', amount: 0, reason: 'no charge' }] })).lines[0]).toMatchObject({ raised: false });
    expect(applyAdjustments([], opts({ manualLines: [{ id: 'ml1', label: 'Towing', amount: 300, reason: ' ' }] })).issues).toHaveLength(1);
  });

  it('an approved manual line stays approved up to the approved amount', () => {
    const withAmount = (amount: number) => opts({ manualLines: [{ id: 'ml1', label: 'Towing', amount, reason: 'tow' }], approvedRaises: { 'manual:ml1': 300 } });
    expect(applyAdjustments([], withAmount(300)).lines[0]).toMatchObject({ raised: true, approved: true });
    expect(applyAdjustments([], withAmount(350)).lines[0]).toMatchObject({ raised: true, approved: false });
  });

  it("removing an approved manual line never hands its approval to the next one", () => {
    const r = applyAdjustments([], opts({
      manualLines: [{ id: 'ml2', label: 'Wheel cap', amount: 400, reason: 'missing' }],
      approvedRaises: { 'manual:ml1': 500 },
    }));
    expect(r.lines[0]).toMatchObject({ lineKey: 'manual:ml2', raised: true, approved: false });
  });

  it('removing an engine line needs a reason; removed lines leave the totals', () => {
    expect(applyAdjustments([SCRATCH], opts({ removedLines: [{ lineKey: 'SCRATCH', reason: '' }] })).issues).toHaveLength(1);
    const r = applyAdjustments([SCRATCH, FUEL], opts({ removedLines: [{ lineKey: 'SCRATCH', reason: 'pre-existing' }] }));
    expect(r.lines.map((l) => l.lineKey)).toEqual(['FUEL']);
    expect(r.removed[0]).toMatchObject({ lineKey: 'SCRATCH', removeReason: 'pre-existing' });
  });

  it('an approved raise stays approved up to the approved amount', () => {
    const edit = (amount: number) => opts({ lineEdits: [{ lineKey: 'SCRATCH', amount, reason: 'x' }], approvedRaises: { SCRATCH: 250 } });
    expect(applyAdjustments([SCRATCH], edit(240)).lines[0]).toMatchObject({ raised: true, approved: true });
    expect(applyAdjustments([SCRATCH], edit(260)).lines[0]).toMatchObject({ raised: true, approved: false });
  });

  it('edits for lines that no longer exist are dropped and reported', () => {
    const r = applyAdjustments([FUEL], opts({ lineEdits: [{ lineKey: 'SCRATCH', amount: 1, reason: 'x' }] }));
    expect(r.droppedKeys).toEqual(['SCRATCH']);
    expect(r.issues).toEqual([]);
  });

  it('an invalid amount is an issue', () => {
    expect(applyAdjustments([FUEL], opts({ lineEdits: [{ lineKey: 'FUEL', amount: 1.234, reason: 'x' }] })).issues).toHaveLength(1);
  });

  it('null edit amount keeps the engine amount', () => {
    expect(applyAdjustments([FUEL], opts({ lineEdits: [{ lineKey: 'FUEL', amount: null }] })).lines[0].amount).toBe(20);
  });
});

describe('totals, status and signing', () => {
  it('totals in cents with GST; null lines count 0 and flag price needed', () => {
    expect(totalsOf([{ amount: 100.1 }, { amount: 0.2 }], 0.09)).toEqual({ subtotal: 100.3, gst: 9.03, total: 109.33, priceNeeded: false });
    expect(totalsOf([{ amount: null }], 0.09).priceNeeded).toBe(true);
  });

  it('statusAfterSave', () => {
    expect(statusAfterSave('DRAFT', true, true)).toBe('PENDING_MANAGER');
    expect(statusAfterSave('READY', true, true)).toBe('PENDING_MANAGER');
    expect(statusAfterSave('PENDING_MANAGER', false, true)).toBe('DRAFT');
    expect(statusAfterSave('READY', false, true)).toBe('DRAFT');
    expect(statusAfterSave('READY', false, false)).toBe('READY');
    expect(statusAfterSave('DRAFT', false, true)).toBe('DRAFT');
  });

  it('canSign: priced, no unapproved raise, not PENDING_MANAGER', () => {
    const priced = [{ amount: 1, raised: false, approved: false }];
    expect(canSign('DRAFT', priced)).toBe(true);
    expect(canSign('READY', priced)).toBe(true);
    expect(canSign('PENDING_MANAGER', priced)).toBe(false);
    expect(canSign('DRAFT', [{ amount: null, raised: false, approved: false }])).toBe(false);
    expect(canSign('DRAFT', [{ amount: 1, raised: true, approved: false }])).toBe(false);
    expect(canSign('READY', [{ amount: 1, raised: true, approved: true }])).toBe(true);
    expect(canSign('SENT', priced)).toBe(false);
  });
});

describe('saveAssessmentSchema', () => {
  const base = { rowVersion: '0x00000000000007D1', priceTable: 'ASIAN', mileageAllowanceKm: null };
  it('fills defaults and rejects bad versions / amounts / extra keys', () => {
    expect(saveAssessmentSchema.parse(base)).toMatchObject({ lineEdits: [], manualLines: [], removedLines: [], panelOverrides: {} });
    expect(saveAssessmentSchema.safeParse({ ...base, rowVersion: '1' }).success).toBe(false);
    expect(saveAssessmentSchema.safeParse({ ...base, lineEdits: [{ lineKey: 'FUEL', amount: -1 }] }).success).toBe(false);
    expect(saveAssessmentSchema.safeParse({ ...base, extra: 1 }).success).toBe(false);
    expect(saveAssessmentSchema.safeParse({ ...base, panelOverrides: { m1: 'Bonnet; DROP' } }).success).toBe(false);
  });
});

describe('M5 review fixes', () => {
  it('D2: pricing a "price needed" line above the threshold is a raise (needs a reason + manager); at or below is not', () => {
    const at = applyAdjustments([CLEANING_NULL], opts({ lineEdits: [{ lineKey: 'CLEANING', amount: 300 }] }), 300);
    expect(at.issues).toEqual([]);
    expect(at.lines[0]).toMatchObject({ amount: 300, raised: false });
    expect(applyAdjustments([CLEANING_NULL], opts({ lineEdits: [{ lineKey: 'CLEANING', amount: 300.01 }] }), 300).issues).toHaveLength(1);
    const above = applyAdjustments([CLEANING_NULL], opts({ lineEdits: [{ lineKey: 'CLEANING', amount: 450, reason: 'heavy soiling' }] }), 300);
    expect(above.lines[0]).toMatchObject({ amount: 450, engineAmount: null, raised: true, approved: false });
    expect(hasUnapprovedRaise(above.lines)).toBe(true);
    const approved = applyAdjustments([CLEANING_NULL], opts({
      lineEdits: [{ lineKey: 'CLEANING', amount: 450, reason: 'heavy soiling' }], approvedRaises: { CLEANING: 450 },
    }), 300);
    expect(approved.lines[0]).toMatchObject({ raised: true, approved: true });
  });

  it('D2: the threshold defaults to $300', () => {
    expect(DEFAULT_PRICE_NEEDED_MANAGER_THRESHOLD).toBe(300);
    expect(applyAdjustments([CLEANING_NULL], opts({ lineEdits: [{ lineKey: 'CLEANING', amount: 301, reason: 'x' }] })).lines[0].raised).toBe(true);
  });

  it('#5: missing-item lines key by their rate code, so renaming the rate label keeps edits, removals and approvals', () => {
    const rates = DEFAULT_RATES.map((r) => (r.code === 'KEY_REMOTE_SET' ? { ...r, rate: 80 } : r));
    const run = (label: string) => priceAssessment({
      marks: [], diagramType: 'CAR', compare: { fuelShortfallEighths: null, hasBaseline: true, evGivenPct: null, evReturnedPct: null, kmDriven: null, energy: 'FUEL' },
      checklist: { cleanliness: null, missingItems: ['remoteKeySet', 'spareTyre'], warningLights: false },
      rates: rates.map((r) => (r.code === 'KEY_REMOTE_SET' ? { ...r, label } : r)),
      priceTable: 'ASIAN', mileageAllowanceKm: null, panelBeatingPanelIds: [],
    }).lines;
    const before = run('Remote key set');
    const after = run('Remote / smart key (renamed)');
    expect(before.map(lineKeyOf)).toEqual(['KEYS:KEY_REMOTE_SET', 'ACCESSORY:ACC_SPARE_TYRE']);
    expect(after.map(lineKeyOf)).toEqual(before.map(lineKeyOf));
    const o = opts({
      lineEdits: [{ lineKey: 'KEYS:KEY_REMOTE_SET', amount: 120, reason: 'two fobs' }],
      removedLines: [{ lineKey: 'ACCESSORY:ACC_SPARE_TYRE', reason: 'found in boot' }],
      approvedRaises: { 'KEYS:KEY_REMOTE_SET': 120 },
    });
    const r = applyAdjustments(after, o);
    expect(r.droppedKeys).toEqual([]);
    expect(r.lines).toHaveLength(1);
    expect(r.lines[0]).toMatchObject({ label: 'Missing: Remote / smart key (renamed)', amount: 120, raised: true, approved: true });
    expect(r.removed.map((l) => l.lineKey)).toEqual(['ACCESSORY:ACC_SPARE_TYRE']);
  });

  it('#5: lines without a code keep the old keys (marks, then label)', () => {
    expect(lineKeyOf(line({ kind: 'MANUAL', label: 'Missing item: torch', markIds: [], code: undefined }))).toBe('MANUAL:Missing item: torch');
    expect(lineKeyOf(line({ kind: 'WORKSHOP_QUOTE', markIds: ['b', 'a'] }))).toBe('WORKSHOP_QUOTE:a,b');
  });

  it('#1: canSign is false while coarse marks have no panel', () => {
    const priced = [{ amount: 1, raised: false, approved: false }];
    expect(canSign('READY', priced, ['m9'])).toBe(false);
    expect(canSign('READY', priced, [])).toBe(true);
  });

  it('#4: stickerPanels is part of the save body (0–99, nullable, default null)', () => {
    const base = { rowVersion: '0x00000000000007D1', priceTable: 'ASIAN', mileageAllowanceKm: null };
    expect(saveAssessmentSchema.parse(base).stickerPanels).toBeNull();
    expect(saveAssessmentSchema.parse({ ...base, stickerPanels: 7 }).stickerPanels).toBe(7);
    expect(saveAssessmentSchema.safeParse({ ...base, stickerPanels: -1 }).success).toBe(false);
    expect(saveAssessmentSchema.safeParse({ ...base, stickerPanels: 1.5 }).success).toBe(false);
  });

  it('#7: the save body may carry a customer code (validated shape)', () => {
    const base = { rowVersion: '0x00000000000007D1', priceTable: 'ASIAN', mileageAllowanceKm: null };
    expect(saveAssessmentSchema.parse({ ...base, customerCode: ' C001 ' }).customerCode).toBe('C001');
    expect(saveAssessmentSchema.safeParse({ ...base, customerCode: "C1'; DROP" }).success).toBe(false);
  });
});
