// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import SigningBadge from './SigningBadge';
import type { BadgeState } from './badgeCopy';

afterEach(cleanup);
const base: BadgeState = { status: 'awaiting', stampStatus: null, signerName: null, unableReason: null };

describe('SigningBadge', () => {
  it.each<[Partial<BadgeState>, string]>([
    [{}, 'Awaiting signature'],
    [{ noOpenVisit: true }, 'Awaiting signature — no open visit'],
    [{ jobFailed: true, noOpenVisit: true }, 'Job failed — not signed'],
    [{ status: 'signed', stampStatus: 'done', signerName: 'Tan Ah Kow' }, 'Signed by Tan Ah Kow'],
    [{ status: 'signed', stampStatus: 'failed', signerName: 'Tan Ah Kow' }, 'Signed — stamping failed (Retry)'],
    [{ status: 'unable', unableReason: 'customer_refused' }, 'Agreement unsigned — Customer refused'],
    [{ status: 'unable', unableReason: 'signatory_absent' }, 'Agreement unsigned — Signatory absent'],
    [{ status: 'voided' }, 'Voided'],
    [{ status: 'replaced' }, 'Replaced'],
    [{ status: 'placing' }, 'Place signature box'],
  ])('%o → %s', (state, label) => {
    render(<SigningBadge state={{ ...base, ...state }} />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });
});

it.each<[Partial<BadgeState>, string, string]>([
  [{ status: 'placing' }, 'Place box', 'Place signature box'],
  [{}, 'Awaiting', 'Awaiting signature'],
  [{ noOpenVisit: true }, 'No open visit', 'Awaiting signature — no open visit'],
  [{ jobFailed: true }, 'Job failed', 'Job failed — not signed'],
  [{ status: 'signed', stampStatus: 'done' }, 'Signed', 'Signed by customer'],
  [{ status: 'signed', stampStatus: 'failed' }, 'Stamp failed', 'Signed — stamping failed (Retry)'],
  [{ status: 'unable', unableReason: 'customer_refused' }, 'Unsigned', 'Agreement unsigned — Customer refused'],
  [{ status: 'voided' }, 'Voided', 'Voided'],
  [{ status: 'replaced' }, 'Replaced', 'Replaced'],
])('fits %o on tiles with full accessible text', (state, short, full) => {
  render(<SigningBadge fit state={{ ...base, ...state }} />);
  const tile = screen.getByTitle(full);
  expect(tile).toHaveAttribute('aria-label', full);
  expect(tile.textContent).toBe(short);
});
