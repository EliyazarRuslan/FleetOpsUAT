import { describe, expect, it } from 'vitest';
import { getVoucherTemplate } from './registry';
import {
  detailVisible, earlierAnswer, fieldIsFlagged, isAnswered, readingsMissingAtIssueMessage, readingsNeededMessage, requiredBlanks,
  STAGE_INCOMPLETE_CODE, stageBlock, stageGate, stageLabel,
} from './stages';

const t = getVoucherTemplate('rental-lt-passenger');
const [, open, close] = t.sections;
const f = (key: string) => close.fields.find((x) => x.key === key)!;

describe('fieldIsFlagged', () => {
  it('flags only the listed choices', () => {
    expect(fieldIsFlagged(f('carJackTools'), 'No')).toBe(true);
    expect(fieldIsFlagged(f('carJackTools'), 'Yes')).toBe(false);
    expect(fieldIsFlagged(f('rcam'), 'N/A')).toBe(false);
    expect(fieldIsFlagged(f('carJackTools'), undefined)).toBe(false);
  });
  it('treats a field with no flagged list as never flagged', () => {
    const warn = { key: 'warn', label: 'Warning Lights on Dashboard', kind: 'selectDetail', options: ['NONE', 'ON'] } as const;
    expect(fieldIsFlagged(warn, 'ON')).toBe(false);
  });
});

describe('detailVisible', () => {
  it('shows the detail blank only on a flagged choice', () => {
    expect(detailVisible(f('carJackTools'), 'Yes')).toBe(false);
    expect(detailVisible(f('carJackTools'), 'No')).toBe(true);
    expect(detailVisible(f('rcam'), 'Broken')).toBe(false);
  });
  it('always shows the detail on a selectDetail with no detailOn', () => {
    const warn = { key: 'warn', label: 'Warning Lights on Dashboard', kind: 'selectDetail', options: ['NONE', 'ON'] } as const;
    expect(detailVisible(warn, undefined)).toBe(true);
    expect(detailVisible(warn, 'NONE')).toBe(true);
  });
});

describe('requiredBlanks', () => {
  it('lists required blanks; remarks are never among them', () => {
    const blanks = requiredBlanks(open, { 'open.date': '2026-11-16', 'open.ack': false }).map((x) => x.key);
    expect(blanks).toEqual(expect.arrayContaining(['time', 'ack', 'staff', 'remoteKeySet']));
    expect(blanks).not.toContain('date');
    expect(blanks).not.toContain('remarks');
    // date, time, 31 rows (no cargo rows on a passenger car), ack, staff
    expect(requiredBlanks(open, {})).toHaveLength(35);
  });
});

describe('long-term passenger: the gate follows the template (no orphan cargo rows)', () => {
  const answerAll = (stage: typeof open, template = t) =>
    Object.fromEntries(
      template.sections
        .filter((s) => s.key === 'details' || s.key === stage.key)
        .flatMap((s) => s.fields.filter((x) => x.required).map((x) => [`${s.key}.${x.key}`, x.kind === 'checkbox' ? true : 'x'])),
    );

  it('every visible required answer in → the stage can be signed, with no cargo answer anywhere', () => {
    const data = answerAll(open);
    expect(Object.keys(data).some((k) => /\.(board|lpanel|rpanel)$/.test(k))).toBe(false);
    expect(stageBlock(t, 'open', data)).toBeNull();
    expect(stageBlock(t, 'close', answerAll(close))).toBeNull();
  });

  it('commercial still asks for the cargo rows', () => {
    const commercial = getVoucherTemplate('rental-lt-commercial');
    const data = { ...answerAll(open), 'details.hirer': 'x' };
    expect(stageGate(commercial, 'open', data)).toMatch(/Rear cargo board, Left cargo side panel, Right cargo side panel/);
  });
});

describe('earlierAnswer', () => {
  it('says what was recorded at open when the close answer differs', () => {
    expect(earlierAnswer(t, close, f('carJackTools'), { 'open.carJackTools': 'Yes', 'close.carJackTools': 'No' })).toEqual({ text: 'At open: Yes', flagged: true });
    expect(earlierAnswer(t, close, f('remoteKeySet'), { 'open.remoteKeySet': 'Qty 2', 'close.remoteKeySet': 'Qty 1' })).toEqual({ text: 'At open: Qty 2', flagged: false });
    expect(earlierAnswer(t, close, f('carJackTools'), { 'open.carJackTools': 'Yes', 'close.carJackTools': 'Yes' })).toBeNull();
    expect(earlierAnswer(t, close, f('carJackTools'), { 'close.carJackTools': 'No' })).toBeNull();
    expect(earlierAnswer(t, open, open.fields[2], { 'open.remoteKeySet': 'Qty 1' })).toBeNull();
  });
});

describe('whitespace-only answers', () => {
  it('requiredBlanks reports a required text field holding only spaces', () => {
    expect(requiredBlanks(open, { 'open.staff': '   ' }).map((x) => x.key)).toContain('staff');
  });
  it('isAnswered: blank is null/undefined/empty/whitespace/false; 0 and text are answered', () => {
    for (const v of [null, undefined, '', '  ', false]) expect(isAnswered(v)).toBe(false);
    for (const v of [0, 'x', true]) expect(isAnswered(v)).toBe(true);
  });
});

describe('stageGate', () => {
  const gateOpen = t.sections[1];
  const DETAILS = { 'details.hirer': 'Tan', 'details.makeModel': 'Hiace', 'details.vehicleRegNo': 'SNB1' };
  const answered = (skip?: string) => ({
    ...DETAILS,
    ...Object.fromEntries(gateOpen.fields.filter((x) => x.required && x.key !== skip).map((x) => [`open.${x.key}`, x.kind === 'checkbox' ? true : x.options?.[0] ?? 'x'])),
  });

  it('has a stable error code', () => {
    expect(STAGE_INCOMPLETE_CODE).toBe('STAGE_INCOMPLETE');
  });
  it('names the blank details first — they lock with the first signature', () => {
    expect(stageGate(t, 'open', {})).toBe('3 answers still needed in Details: Hirer, Make / model, Vehicle reg no.');
    expect(stageGate(t, 'close', { 'details.hirer': 'Tan', 'details.makeModel': '  ' })).toBe('2 answers still needed in Details: Make / model, Vehicle reg no.');
    expect(stageBlock(t, 'open', {})).toEqual({ sectionKey: 'details', message: '3 answers still needed in Details: Hirer, Make / model, Vehicle reg no.' });
  });
  it('then names what is missing in the stage itself', () => {
    expect(stageGate(t, 'open', DETAILS)).toBe('35 answers still needed in Open rental: Date out, Time out, Remote / key set…');
    expect(stageBlock(t, 'open', DETAILS)?.sectionKey).toBe('open');
  });
  it('skips details that are already locked (they can no longer be changed)', () => {
    expect(stageGate(t, 'close', {}, new Set(['details', 'open']))).toMatch(/^\d+ answers still needed in Close rental: /);
  });
  it('exchange: Company is required before any stage signs; optional details never hold it', () => {
    const ex = getVoucherTemplate('exchange-passenger');
    expect(stageGate(ex, 'repl-out', {})).toBe('1 answer still needed in Details: Company');
    expect(stageGate(ex, 'repl-out', { 'details.companyName': 'Acme' })).toMatch(/still needed in Check-out: Reg no\./);
  });
  it('passes with every required field answered', () => {
    expect(stageGate(t, 'open', answered())).toBeNull();
  });
  it('a flagged choice with the detail left blank still passes', () => {
    expect(stageGate(t, 'open', { ...answered(), 'open.carJackTools': 'No' })).toBeNull();
  });
  it('uses the singular for one', () => {
    expect(stageGate(t, 'open', answered('staff'))).toBe('1 answer still needed in Open rental: Checked out by');
  });
  it('is null for an unknown stage', () => {
    expect(stageGate(t, 'nope', {})).toBeNull();
  });
  it('still reports a required text field holding only spaces', () => {
    expect(stageGate(t, 'open', { ...answered(), 'open.staff': '   ' })).toBe('1 answer still needed in Open rental: Checked out by');
  });
});

describe('stageLabel and the readings messages', () => {
  it('names a stage by its group in force (exchange titles repeat)', () => {
    const ex = getVoucherTemplate('exchange-passenger');
    expect(ex.sections.map((s) => stageLabel(ex, s))).toEqual([
      'Details', 'Form 1 · Customer vehicle · Check-in', 'Form 1 · Customer vehicle · Check-out',
      'Form 2 · Replacement vehicle · Check-out', 'Form 2 · Replacement vehicle · Check-in',
    ]);
    expect(stageLabel(t, close)).toBe('Close rental');
  });
  it('says which readings are needed to sign, and to issue', () => {
    expect(readingsNeededMessage('Open rental')).toBe('Readings still needed in Open rental: odometer and fuel or EV level.');
    expect(readingsMissingAtIssueMessage(['Open rental'])).toBe('Readings are missing for Open rental — open the voucher and complete them.');
    expect(readingsMissingAtIssueMessage(['Open rental', 'Close rental'])).toBe('Readings are missing for Open rental and Close rental — open the voucher and complete them.');
  });
});
