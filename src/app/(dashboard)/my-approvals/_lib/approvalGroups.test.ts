import { describe, expect, it } from 'vitest';
import type { PendingItem } from '../_components/ApprovalQueueCard';
import { formatAge, requesterLabel, UNKNOWN_REQUESTER } from '../_components/approvalCard.helpers';
import { countSla, groupByObjectType, humanizeObjectType } from './approvalGroups';

const NOW = Date.parse('2026-10-09T08:00:00Z');

function item(overrides: Partial<PendingItem>): PendingItem {
  return {
    instanceId: 1,
    processId: 1,
    objectType: 'QUOTATION',
    objectId: 'x',
    currentStepKey: 'APPROVAL',
    status: 'pending',
    assignedUserId: null,
    initiatedBy: 7,
    initiatorName: null,
    createdAt: null,
    dueAt: null,
    slaMinutes: null,
    ...overrides,
  };
}

describe('requesterLabel', () => {
  it('prefers the object requester, then the initiator name', () => {
    expect(requesterLabel(item({ requestedBy: 'Ali', initiatorName: 'Bob' }))).toBe('Ali');
    expect(requesterLabel(item({ initiatorName: 'Bob' }))).toBe('Bob');
  });

  it('never shows a raw user id', () => {
    expect(requesterLabel(item({ requestedBy: '42', initiatorName: 'Bob' }))).toBe('Bob');
    expect(requesterLabel(item({ requestedBy: '42', initiatorName: '  ' }))).toBe(UNKNOWN_REQUESTER);
    expect(requesterLabel(item({}))).toBe(UNKNOWN_REQUESTER);
  });
});

describe('formatAge', () => {
  it('uses relative ages, then the shared date format', () => {
    expect(formatAge('2026-10-09T07:30:00Z', NOW)).toBe('30m ago');
    expect(formatAge('2026-09-01T02:00:00Z', NOW)).toBe('1 Sep 2026');
    expect(formatAge(null, NOW)).toBe('—');
  });
});

describe('groupByObjectType', () => {
  it('orders known types first, then unknown alphabetically, in sentence case', () => {
    const groups = groupByObjectType([
      item({ instanceId: 1, objectType: 'ZETA_THING' }),
      item({ instanceId: 2, objectType: 'DETAILING_REOPEN' }),
      item({ instanceId: 3, objectType: 'QUOTATION' }),
      item({ instanceId: 4, objectType: 'DETAILING_REOPEN' }),
    ]);
    expect(groups.map((g) => [g.label, g.items.length])).toEqual([
      ['Quotations', 1],
      ['Job reopens', 2],
      ['Zeta thing', 1],
    ]);
  });

  it('humanizes unknown types', () => {
    expect(humanizeObjectType('CUSTOMER_BILL')).toBe('Customer bill');
  });
});

describe('countSla', () => {
  it('counts overdue and due-soon items', () => {
    const counts = countSla(
      [
        item({ dueAt: '2026-10-09T07:00:00Z', slaMinutes: 60 }),
        item({ dueAt: '2026-10-09T08:05:00Z', slaMinutes: 60 }),
        item({ dueAt: '2026-10-10T08:00:00Z', slaMinutes: 60 }),
      ],
      NOW,
    );
    expect(counts).toEqual({ overdue: 1, dueSoon: 1 });
  });
});
