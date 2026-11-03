import { describe, it, expect } from 'vitest';
import { groupAuditEvents, GROUP_WINDOW_MS, type AuditRow } from './groupEvents';

/** Rows arrive newest-first, matching `ORDER BY created_at DESC` in the route. */
function row(over: Partial<AuditRow> & { id: number | string; created_at: string }): AuditRow {
  return {
    user_email: 'ops@gbcr.sg',
    user_name: 'Ops User',
    action: 'UPDATE',
    module: 'detailing',
    record_table: 'fc_detailing',
    record_id: 'ckz1',
    field_name: 'status',
    old_value: null,
    new_value: 'DONE',
    summary: null,
    ...over,
  };
}

const T0 = '2026-07-29T10:00:00.000Z';
function offset(ms: number): string {
  return new Date(new Date(T0).getTime() + ms).toISOString();
}

describe('groupAuditEvents', () => {
  it('returns no events for an empty page', () => {
    expect(groupAuditEvents([])).toEqual([]);
  });

  it('keeps a lone row as a one-change event', () => {
    const events = groupAuditEvents([row({ id: 1, created_at: T0 })]);
    expect(events).toHaveLength(1);
    expect(events[0].key).toBe('1');
    expect(events[0].changes).toHaveLength(1);
    expect(events[0].changes[0].fieldName).toBe('status');
    expect(events[0].at).toBe(T0);
  });

  it('merges one PATCH written as three field rows into a single event', () => {
    // The screenshot pain: logPatchAudit inserts one row per field.
    const events = groupAuditEvents([
      row({ id: 3, created_at: T0, field_name: 'remarks', new_value: 'washed' }),
      row({ id: 2, created_at: offset(-200), field_name: 'jobPic', new_value: 'Siti' }),
      row({ id: 1, created_at: offset(-400), field_name: 'status', new_value: 'DONE' }),
    ]);

    expect(events).toHaveLength(1);
    expect(events[0].changes.map((c) => c.fieldName)).toEqual(['remarks', 'jobPic', 'status']);
    // The event is stamped with its most recent row, which is what the row shows.
    expect(events[0].at).toBe(T0);
  });

  it('splits rows further apart than the 60s window', () => {
    const events = groupAuditEvents([
      row({ id: 2, created_at: T0 }),
      row({ id: 1, created_at: offset(-(GROUP_WINDOW_MS + 1)), field_name: 'remarks' }),
    ]);
    expect(events).toHaveLength(2);
  });

  it('merges a row exactly on the window boundary', () => {
    const events = groupAuditEvents([
      row({ id: 2, created_at: T0 }),
      row({ id: 1, created_at: offset(-GROUP_WINDOW_MS), field_name: 'remarks' }),
    ]);
    expect(events).toHaveLength(1);
  });

  it('measures the window from the group anchor so events cannot chain unbounded', () => {
    // Each row is 40s after the previous — adjacent pairs are inside the window,
    // but the span from the anchor is not, so this must not collapse into one.
    const events = groupAuditEvents([
      row({ id: 3, created_at: T0, field_name: 'a' }),
      row({ id: 2, created_at: offset(-40_000), field_name: 'b' }),
      row({ id: 1, created_at: offset(-80_000), field_name: 'c' }),
    ]);
    expect(events).toHaveLength(2);
    expect(events[0].changes.map((c) => c.fieldName)).toEqual(['a', 'b']);
    expect(events[1].changes.map((c) => c.fieldName)).toEqual(['c']);
  });

  it.each([
    ['user', { user_email: 'other@gbcr.sg' }],
    ['module', { module: 'fleet-listing' }],
    ['record', { record_id: 'ckz9' }],
    ['action', { action: 'CREATE' }],
  ])('never merges rows differing by %s', (_label, difference) => {
    const events = groupAuditEvents([
      row({ id: 2, created_at: T0 }),
      row({ id: 1, created_at: offset(-1000), ...difference }),
    ]);
    expect(events).toHaveLength(2);
  });

  it('does not let a matching row rejoin a group it is not adjacent to', () => {
    // A → B → A must stay three events; merging the two A rows would reorder
    // the list the server sent.
    const events = groupAuditEvents([
      row({ id: 3, created_at: T0, record_id: 'A' }),
      row({ id: 2, created_at: offset(-1000), record_id: 'B' }),
      row({ id: 1, created_at: offset(-2000), record_id: 'A' }),
    ]);
    expect(events).toHaveLength(3);
  });

  it('isolates rows with an unparseable timestamp instead of absorbing them', () => {
    const events = groupAuditEvents([
      row({ id: 2, created_at: 'not-a-date' }),
      row({ id: 1, created_at: T0, field_name: 'remarks' }),
    ]);
    expect(events).toHaveLength(2);
  });

  it('carries the action, module and record identity onto the event', () => {
    const events = groupAuditEvents([
      row({ id: 1, created_at: T0, action: 'DELETE', module: 'accidents', record_id: 'abc', record_table: 'fc_accident_cases' }),
    ]);
    expect(events[0]).toMatchObject({
      action: 'DELETE',
      module: 'accidents',
      recordId: 'abc',
      recordTable: 'fc_accident_cases',
      userName: 'Ops User',
      userEmail: 'ops@gbcr.sg',
    });
  });

  it('adopts the first non-empty summary in the group', () => {
    const events = groupAuditEvents([
      row({ id: 2, created_at: T0, summary: null }),
      row({ id: 1, created_at: offset(-500), field_name: 'remarks', summary: 'Updated remarks' }),
    ]);
    expect(events).toHaveLength(1);
    expect(events[0].summary).toBe('Updated remarks');
  });

  it('treats a legacy "—" field name as no field so CREATE rows fall back to summary', () => {
    const events = groupAuditEvents([
      row({ id: 1, created_at: T0, action: 'CREATE', field_name: '—', summary: 'Created job' }),
    ]);
    expect(events[0].changes[0].fieldName).toBeNull();
  });

  it('defaults a missing action to UPDATE rather than rendering a blank badge', () => {
    const events = groupAuditEvents([row({ id: 1, created_at: T0, action: null })]);
    expect(events[0].action).toBe('UPDATE');
  });

  it('preserves every input row exactly once across all events', () => {
    const rows = [
      row({ id: 5, created_at: T0 }),
      row({ id: 4, created_at: offset(-1000), field_name: 'remarks' }),
      row({ id: 3, created_at: offset(-90_000), module: 'fleet-listing' }),
      row({ id: 2, created_at: offset(-91_000), module: 'fleet-listing', field_name: 'cceOwner' }),
      row({ id: 1, created_at: offset(-500_000), action: 'CREATE' }),
    ];
    const events = groupAuditEvents(rows);
    expect(events.flatMap((e) => e.changes.map((c) => c.rowId))).toEqual([5, 4, 3, 2, 1]);
  });

  it('carries the server-resolved actor name, record label and link', () => {
    const [event] = groupAuditEvents([
      row({ id: 1, created_at: T0, user_name: 'ops@gbcr.sg', user_display_name: 'Ops Lead', record_label: 'SGX1A', record_href: '/vehicle-history?vehicle=SGX1A' }),
    ]);
    expect(event.userDisplayName).toBe('Ops Lead');
    expect(event.recordLabel).toBe('SGX1A');
    expect(event.recordHref).toBe('/vehicle-history?vehicle=SGX1A');
  });

  it('uses the inferred before value when the writer stored no old value', () => {
    const [event] = groupAuditEvents([
      row({ id: 1, created_at: T0, old_value: null, before_value: 'OPEN', before_inferred: 1 }),
    ]);
    expect(event.changes[0].oldValue).toBe('OPEN');
    expect(event.changes[0].beforeInferred).toBe(true);
  });

  it('prefers the stored old value over any inferred one', () => {
    const [event] = groupAuditEvents([
      row({ id: 1, created_at: T0, old_value: 'A', before_value: 'A', before_inferred: 0 }),
    ]);
    expect(event.changes[0].oldValue).toBe('A');
    expect(event.changes[0].beforeInferred).toBe(false);
  });
});
