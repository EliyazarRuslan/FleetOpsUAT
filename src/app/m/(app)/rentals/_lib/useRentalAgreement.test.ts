import { describe, expect, it } from 'vitest';
import { agreementView } from '../../assignments/detailing/_lib/agreementTestKit';
import { rentalAgreementToSign } from './useRentalAgreement';

describe('rentalAgreementToSign', () => {
  it('holds the hand-out only when the server copy awaits and nothing is queued', () => {
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting' }), null)).toBe(true);
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting' }), 'sign')).toBe(false);
    expect(rentalAgreementToSign(agreementView({ status: 'awaiting' }), 'unable')).toBe(false);
  });

  it.each(['placing', 'signed', 'unable'] as const)('lets %s through', (status) => {
    expect(rentalAgreementToSign(agreementView({ status }), null)).toBe(false);
  });

  it('lets an unknown or missing agreement through (the server still decides)', () => {
    expect(rentalAgreementToSign(undefined, null)).toBe(false);
    expect(rentalAgreementToSign(null, null)).toBe(false);
  });
});
