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
