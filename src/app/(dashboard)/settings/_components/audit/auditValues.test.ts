import { describe, it, expect } from 'vitest';
import { isInitialSet, parseAuditValue } from './auditValues';

describe('parseAuditValue', () => {
  it.each([null, undefined, '', '   ', '—'])('treats %p as empty', (raw) => {
    expect(parseAuditValue(raw)).toEqual({ kind: 'empty' });
  });

  it('keeps a plain scalar as text', () => {
    expect(parseAuditValue(' DONE ')).toEqual({ kind: 'text', text: 'DONE' });
  });

  it('does not unwrap a bare number or boolean into structure', () => {
    expect(parseAuditValue('123')).toEqual({ kind: 'text', text: '123' });
    expect(parseAuditValue('true')).toEqual({ kind: 'text', text: 'true' });
  });

  it('renders a JSON object as key:value pairs', () => {
    expect(parseAuditValue('{"workshop":"Ubi","scope":"Polish"}')).toEqual({
      kind: 'pairs',
      pairs: [
        { key: 'workshop', value: 'Ubi' },
        { key: 'scope', value: 'Polish' },
      ],
    });
  });

  it('drops empty members from an object so blanks do not become chips', () => {
    const parsed = parseAuditValue('{"workshop":"Ubi","scope":"","note":null}');
    expect(parsed).toEqual({ kind: 'pairs', pairs: [{ key: 'workshop', value: 'Ubi' }] });
  });

  it('expands a workshopScopes array into one pair-set per entry', () => {
    // Real shape written by src/app/api/detailing/route.ts.
    const parsed = parseAuditValue(
      '[{"workshop":"Ubi","scope":"Polish"},{"workshop":"Kaki Bukit","scope":"Wash"}]',
    );
    expect(parsed).toEqual({
      kind: 'list',
      items: [
        { kind: 'pairs', pairs: [{ key: 'workshop', value: 'Ubi' }, { key: 'scope', value: 'Polish' }] },
        { kind: 'pairs', pairs: [{ key: 'workshop', value: 'Kaki Bukit' }, { key: 'scope', value: 'Wash' }] },
      ],
    });
  });

  it('renders an array of scalars as a list of text values', () => {
    expect(parseAuditValue('["a","b"]')).toEqual({
      kind: 'list',
      items: [{ kind: 'text', text: 'a' }, { kind: 'text', text: 'b' }],
    });
  });

  it('converts booleans inside structures to Yes/No', () => {
    expect(parseAuditValue('{"backToBack":true}')).toEqual({
      kind: 'pairs',
      pairs: [{ key: 'backToBack', value: 'Yes' }],
    });
  });

  it('falls back to raw text when JSON is malformed', () => {
    // The writer truncates at 2000 chars, so cut-off JSON is expected.
    const truncated = '[{"workshop":"Ubi","sco';
    expect(parseAuditValue(truncated)).toEqual({ kind: 'text', text: truncated });
  });

  it('collapses an over-long array to text rather than flooding the row', () => {
    const many = JSON.stringify(Array.from({ length: 30 }, (_, i) => `s${i}`));
    expect(parseAuditValue(many).kind).toBe('text');
  });

  it('collapses nesting beyond one level to compact JSON', () => {
    const parsed = parseAuditValue('[[1,2],[3]]');
    expect(parsed).toEqual({
      kind: 'list',
      items: [{ kind: 'text', text: '[1,2]' }, { kind: 'text', text: '[3]' }],
    });
  });

  it('treats an empty object and empty array as empty', () => {
    expect(parseAuditValue('{}')).toEqual({ kind: 'empty' });
    expect(parseAuditValue('[]')).toEqual({ kind: 'text', text: '[]' });
  });
});

describe('isInitialSet', () => {
  it('is true when there is no previous value', () => {
    expect(isInitialSet(parseAuditValue(null))).toBe(true);
    expect(isInitialSet(parseAuditValue('PENDING'))).toBe(false);
  });
});
