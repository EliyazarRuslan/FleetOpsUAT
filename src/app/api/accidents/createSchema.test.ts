import { describe, expect, it } from 'vitest';
import { accidentCreateSchema } from './createSchema';

function vehicleNoResult(vehicleNo: unknown) {
  return accidentCreateSchema.safeParse({ vehicleNo });
}

describe('accidentCreateSchema vehicleNo', () => {
  it.each([
    ['SBA1234A', 'SBA1234A'],
    [' sba 1234 a ', 'SBA1234A'],
    ['pd2784y', 'PD2784Y'],
    ['GBM-6834D', 'GBM6834D'],
  ])('accepts %j and stores %s', (input, stored) => {
    const parsed = vehicleNoResult(input);
    expect(parsed.success).toBe(true);
    expect(parsed.data?.vehicleNo).toBe(stored);
  });

  it.each(['<SCRIPT>ALERT(0)</SCRIPT>', 'JLKJLJSDLAFJSLKF', '12345', 'SBA12345A'])(
    'rejects %j with the plate message',
    (input) => {
      const parsed = vehicleNoResult(input);
      expect(parsed.success).toBe(false);
      expect(parsed.error?.issues[0].message).toBe('Enter a valid vehicle plate, e.g. SBA1234A');
    },
  );

  it('still reports a missing plate as required', () => {
    const parsed = vehicleNoResult('   ');
    expect(parsed.error?.issues[0].message).toBe('Vehicle number is required');
  });

  it('keeps the Backlog default section', () => {
    expect(vehicleNoResult('SBA1234A').data?.section).toBe('Active Backlog');
  });
});
