import { describe, expect, it } from 'vitest';
import { VIEW } from '../../_components/assessment/assessmentFixtures';
import { parseEmails, sendDraftErrors } from './settle';
import {
  approvedRaisesOf, changeKindOf, draftFromView, draftReducer, engineLinesOf, parseAllowance, parseAmount, previewOf,
  reasonRequired, repriceNeeded, sameDraft, saveBodyOf,
} from './draft';
import { billableSummary, dentedPanelsOf, groupLines, markRefs, photoCaption, pickerMarksOf, unassignedCoarseMarks } from './format';
import { assessHref, assessStateFromParams, listFilterOf, tabItemsOf } from './urlState';
import type { AssessmentView } from './types';

const ID = '1b4e28ba-2fa1-41d2-883f-0016d3cca427';

describe('draft', () => {
  it('edits, reverts and removes immutably', () => {
    const base = draftFromView(VIEW);
    const edited = draftReducer(base, { type: 'editLine', lineKey: 'FUEL', engineAmount: 30, amount: 20, reason: ' Goodwill ' });
    expect(edited.lineEdits).toEqual([{ lineKey: 'FUEL', amount: 20, reason: 'Goodwill' }]);
    expect(base.lineEdits).toEqual([]);
    expect(sameDraft(base, edited)).toBe(false);
    const reverted = draftReducer(edited, { type: 'editLine', lineKey: 'FUEL', engineAmount: 30, amount: 30, reason: '' });
    expect(reverted.lineEdits).toEqual([]);
    expect(sameDraft(base, reverted)).toBe(true);
    const removed = draftReducer(edited, { type: 'removeLine', lineKey: 'FUEL', reason: 'No' });
    expect(removed.lineEdits).toEqual([]);
    expect(removed.removedLines).toEqual([{ lineKey: 'FUEL', reason: 'No' }]);
    expect(draftReducer(removed, { type: 'restoreLine', lineKey: 'FUEL' }).removedLines).toEqual([]);
  });

  it('panel choices flag a re-price; line edits do not', () => {
    const base = draftFromView(VIEW);
    const withPanel = draftReducer(base, { type: 'panelOverride', markId: 'm3', panelId: 'roof' });
    expect(repriceNeeded(base, withPanel)).toBe(true);
    expect(draftReducer(withPanel, { type: 'panelOverride', markId: 'm3', panelId: null }).panelOverrides).toEqual({});
    const beat = draftReducer(base, { type: 'panelBeating', panelId: 'front-door-l', on: true });
    expect(beat.panelBeatingPanelIds).toEqual(['front-door-l']);
    expect(repriceNeeded(base, draftReducer(base, { type: 'allowance', value: 300 }))).toBe(true);
    expect(repriceNeeded(base, draftReducer(base, { type: 'editLine', lineKey: 'FUEL', engineAmount: 30, amount: 1, reason: 'x' }))).toBe(false);
  });

  it('save body is the full desired state with the rowVersion', () => {
    const d = draftReducer(draftFromView(VIEW), { type: 'addManual', line: { id: 'ml1', label: 'Seat', amount: 40, reason: 'Torn' } });
    expect(saveBodyOf(d, '0x00000000000007D1')).toEqual({
      rowVersion: '0x00000000000007D1', priceTable: 'ASIAN', mileageAllowanceKm: null, panelBeatingPanelIds: [], panelOverrides: {},
      lineEdits: [], manualLines: [{ id: 'ml1', label: 'Seat', amount: 40, reason: 'Torn' }], removedLines: [], stickerPanels: null,
    });
  });

  it('preview replays edits on the engine lines with the server rules', () => {
    const d = draftReducer(draftFromView(VIEW), { type: 'editLine', lineKey: 'DENT', engineAmount: 200, amount: 250, reason: 'Deep' });
    const p = previewOf(VIEW, d);
    const dent = p.result.lines.find((l) => l.lineKey === 'DENT');
    expect(dent).toMatchObject({ amount: 250, raised: true, approved: false });
    expect(p.totals).toEqual({ subtotal: 380, gst: 34.2, total: 414.2, priceNeeded: true });
    const manual = previewOf(VIEW, draftReducer(d, { type: 'addManual', line: { id: 'ml1', label: 'Seat', amount: 40, reason: 'Torn' } }));
    expect(manual.result.lines.at(-1)).toMatchObject({ manual: true, raised: true, lineKey: 'manual:ml1' });
  });

  it('engine lines come back in key order, removed lines included', () => {
    const view: AssessmentView = {
      ...VIEW,
      recomputed: {
        ...VIEW.recomputed,
        lines: [{ ...VIEW.recomputed.lines[0], lineKey: 'MANUAL:Missing#2', markIds: [], kind: 'MANUAL', label: 'Missing', amount: 5, engineAmount: null }],
        removed: [{ ...VIEW.recomputed.lines[0], lineKey: 'MANUAL:Missing', markIds: [], kind: 'MANUAL', label: 'Missing', removeReason: 'x' }],
      },
    };
    expect(engineLinesOf(view).map((l) => l.amount)).toEqual([100, null]);
    expect(previewOf(view, draftFromView(view)).result.lines.map((l) => l.lineKey)).toEqual(['MANUAL:Missing', 'MANUAL:Missing#2']);
  });

  it('approved raises use the current amount as the floor', () => {
    const view = { ...VIEW, recomputed: { ...VIEW.recomputed, lines: [{ ...VIEW.recomputed.lines[1], amount: 260, raised: true, approved: true }] } };
    expect(approvedRaisesOf(view)).toEqual({ DENT: 260 });
  });

  it('change kinds and reasons', () => {
    expect(changeKindOf(30, 20)).toBe('lower');
    expect(changeKindOf(30, 40)).toBe('raise');
    expect(changeKindOf(null, 40)).toBe('price');
    expect(changeKindOf(30, 30)).toBe('same');
    expect(changeKindOf(30, null)).toBe('clear');
    expect(reasonRequired('lower')).toBe(true);
    expect(reasonRequired('raise')).toBe(true);
    expect(reasonRequired('price')).toBe(false);
  });

  it('parses amounts and allowances', () => {
    expect(parseAmount(' $1,234.5 ')).toBe(1234.5);
    expect(parseAmount('')).toBeNull();
    expect(parseAmount('1.234')).toBeUndefined();
    expect(parseAmount('-1')).toBeUndefined();
    expect(parseAmount('100001')).toBeUndefined();
    expect(parseAllowance('1,500')).toBe(1500);
    expect(parseAllowance('')).toBeNull();
    expect(parseAllowance('1.5')).toBeUndefined();
  });
});

describe('M5 review fixes (client mirror)', () => {
  it('D2: pricing a "price needed" line above the view threshold is a raise in the preview and the edit form', () => {
    expect(changeKindOf(null, 450, 300)).toBe('raise');
    expect(changeKindOf(null, 300, 300)).toBe('price');
    const d = draftReducer(draftFromView(VIEW), { type: 'editLine', lineKey: 'CLEANING', engineAmount: null, amount: 450, reason: 'Heavy' });
    expect(previewOf(VIEW, d).result.lines.find((l) => l.lineKey === 'CLEANING')).toMatchObject({ raised: true, approved: false });
    const low = previewOf({ ...VIEW, priceNeededManagerThreshold: 500 }, d);
    expect(low.result.lines.find((l) => l.lineKey === 'CLEANING')).toMatchObject({ raised: false });
  });

  it('#4: sticker panels are a re-price choice and go into the save body', () => {
    const base = draftFromView(VIEW);
    const d = draftReducer(base, { type: 'stickerPanels', value: 3 });
    expect(repriceNeeded(base, d)).toBe(true);
    expect(saveBodyOf(d, '0x00000000000007D1').stickerPanels).toBe(3);
  });

  it('#7: a hand-set customer code is sent only when set, and makes the draft dirty', () => {
    const base = draftFromView(VIEW);
    expect(saveBodyOf(base, '0x00000000000007D1')).not.toHaveProperty('customerCode');
    const d = draftReducer(base, { type: 'customerCode', value: ' C042 ' });
    expect(saveBodyOf(d, '0x00000000000007D1').customerCode).toBe('C042');
    expect(sameDraft(base, d)).toBe(false);
    expect(draftReducer(d, { type: 'customerCode', value: '' }).customerCode).toBeNull();
  });

  it('#5: engine lines keep their rate code through the preview', () => {
    const key = { ...VIEW.recomputed.lines[3], kind: 'KEYS' as const, label: 'Missing: Renamed key', lineKey: 'KEYS:KEY_REMOTE_SET', code: 'KEY_REMOTE_SET', amount: 80, engineAmount: 80 };
    const view: AssessmentView = { ...VIEW, recomputed: { ...VIEW.recomputed, lines: [key] } };
    expect(engineLinesOf(view)[0].code).toBe('KEY_REMOTE_SET');
    expect(previewOf(view, draftFromView(view)).result.lines[0].lineKey).toBe('KEYS:KEY_REMOTE_SET');
  });

  it('#1: broad marks still without a panel in the draft', () => {
    expect(unassignedCoarseMarks(VIEW, {}).map((m) => m.id)).toEqual(['m3']);
    expect(unassignedCoarseMarks(VIEW, { m3: 'roof' })).toEqual([]);
  });
});

describe('format', () => {
  it('groups lines by repair type and labels refs and photos', () => {
    expect(groupLines(VIEW.recomputed.lines).map((g) => [g.title, g.lines.length])).toEqual([
      ['Bodywork', 2], ['Fuel, charging and mileage', 1], ['Cleaning, keys and accessories', 1],
    ]);
    const numbers = new Map([['m1', 1], ['m2', 2]]);
    expect(markRefs(['m2', 'm1', 'zz'], numbers)).toBe('Marks 1, 2');
    expect(markRefs([], numbers)).toBeNull();
    expect(photoCaption({ markId: null, kind: 'WALKAROUND', angle: 'BOOT' }, numbers)).toBe('Walk-around · Boot / cargo');
    expect(photoCaption({ markId: 'm2', kind: 'MARK', angle: null }, numbers)).toBe('Mark 2');
  });

  it('dented panels follow overrides; coarse marks need a panel', () => {
    expect(dentedPanelsOf(VIEW, {})).toEqual([{ panelId: 'front-door-l', label: 'Front door (L)' }]);
    expect(dentedPanelsOf(VIEW, { m1: 'roof' }).map((p) => p.panelId)).toEqual(['roof']);
    expect(pickerMarksOf(VIEW, {}).map((m) => m.id)).toEqual(['m3']);
    expect(pickerMarksOf(VIEW, { m2: 'roof' }).map((m) => m.id)).toEqual(['m2', 'm3']);
  });

  it('billable summary', () => {
    const row = { newMarks: 1, fuelShortfallEighths: null, evShortfallPct: 12, dirty: false, missingItems: true, warningLights: true } as never;
    expect(billableSummary(row)).toBe('1 new mark · −12% battery · Missing items · Warning lights');
  });
});

describe('urlState', () => {
  it('parses tabs and builds hrefs', () => {
    const s = assessStateFromParams(new URLSearchParams(`tab=assessments&scope=all&page=2&assessment=${ID}`));
    expect(s).toEqual({ tab: 'assessments', scope: 'all', page: 2, assessmentId: ID });
    expect(listFilterOf(s)).toBe('all');
    expect(assessHref(s)).toBe(`/vehicle-checks?tab=assessments&scope=all&page=2&assessment=${ID}`);
    expect(assessStateFromParams(new URLSearchParams('tab=x&assessment=../x'))).toEqual({ tab: 'checks', scope: 'open', page: 1, assessmentId: null });
    expect(listFilterOf({ tab: 'checks', scope: 'open' })).toBe('to-assess');
    expect(listFilterOf({ tab: 'needs-manager', scope: 'open' })).toBe('needs-manager');
  });

  it('tabs depend on the actions held', () => {
    const counts = { toAssess: 3, needsManager: 1, open: 4 };
    expect(tabItemsOf(counts, { assess: true, approve: false }).map((t) => t.id)).toEqual(['checks', 'to-assess', 'assessments']);
    expect(tabItemsOf(counts, { assess: false, approve: true }).map((t) => t.id)).toEqual(['checks', 'needs-manager', 'assessments']);
  });
});

describe('settle helpers', () => {
  it('parseEmails splits on commas / semicolons / spaces, dedupes and lower-cases', () => {
    expect(parseEmails('A@x.sg, b@y.sg;a@x.sg  nope')).toEqual({ emails: ['a@x.sg', 'b@y.sg'], invalid: ['nope'] });
  });
  it('sendDraftErrors', () => {
    expect(sendDraftErrors({ to: 'a@x.sg', cc: '', message: '' })).toBeNull();
    expect(sendDraftErrors({ to: '', cc: '', message: '' })).toEqual({ to: 'Add at least one recipient' });
    expect(sendDraftErrors({ to: 'a@x.sg', cc: Array.from({ length: 6 }, (_, i) => `c${i}@x.sg`).join(','), message: 'x'.repeat(2001) }))
      .toEqual({ cc: 'Up to 5 cc', message: 'Message too long' });
  });
});
