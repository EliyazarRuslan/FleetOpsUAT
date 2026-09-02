import { describe, expect, it } from 'vitest';
import { pairIsMine } from './recoveryStartGate';

describe('pairIsMine', () => {
  it('matches on ccr email when present', () => {
    expect(
      pairIsMine(
        { workshop: 'A', scope: 'Tow', ccr: 'Other', ccrEmail: 'srt@example.com' },
        'srt name',
        'srt@example.com',
      ),
    ).toBe(true);
  });

  it('falls back to name when email is absent', () => {
    expect(
      pairIsMine({ workshop: 'A', scope: 'Tow', ccr: 'Farhan' }, 'farhan', ''),
    ).toBe(true);
  });

  it('does not match another SRT', () => {
    expect(
      pairIsMine(
        { workshop: 'A', scope: 'Tow', ccr: 'Ken', ccrEmail: 'ken@example.com' },
        'farhan',
        'farhan@example.com',
      ),
    ).toBe(false);
  });
});
