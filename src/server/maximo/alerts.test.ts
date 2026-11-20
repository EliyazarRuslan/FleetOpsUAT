import { beforeEach, describe, expect, it, vi } from 'vitest';
import { HOLD_CODES } from '@/lib/maximo/types';
import type { LinkRow } from './store';
import type { SyncOutcome } from './syncJob';

const m = vi.hoisted(() => ({
  emails: vi.fn(), status: vi.fn(), sendMail: vi.fn(), loadJob: vi.fn(),
}));

vi.mock('./config', () => ({ maximoAlertEmails: m.emails }));
vi.mock('@/lib/mailer', () => ({ getMailerStatus: m.status, sendMail: m.sendMail }));
vi.mock('./jobSnapshot', () => ({ loadJobSnapshot: m.loadJob }));

import { alertForOutcome, alertOutcome, sendMaximoAlert } from './alerts';

const row = { workshopJobId: 'WJ-1', wonum: 'WO100' } as LinkRow;
const job = { plate: 'SGX1234A', workshopName: 'Ace Garage' };
const held: SyncOutcome = { kind: 'HELD', code: 'ASSET_NOT_FOUND', message: 'x', firstAlert: true };
const failed: SyncOutcome = { kind: 'FAILED', message: 'Maximo said no', firstAlert: true };

let errSpy: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.resetAllMocks();
  errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
  m.emails.mockReturnValue(['ops@example.com']);
  m.status.mockReturnValue({ enabled: true });
  m.sendMail.mockResolvedValue({ messageId: 'x' });
});

describe('sendMaximoAlert', () => {
  it('no recipients: false, no mail', async () => {
    m.emails.mockReturnValue([]);
    expect(await sendMaximoAlert('[FleetOps] Maximo sync: s', ['a'])).toBe(false);
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it('mailer not ready: false and one [maximo] error', async () => {
    m.status.mockReturnValue({ enabled: false });
    expect(await sendMaximoAlert('s', ['a'])).toBe(false);
    expect(m.sendMail).not.toHaveBeenCalled();
    expect(errSpy).toHaveBeenCalledTimes(1);
    expect(String(errSpy.mock.calls[0][0])).toContain('[maximo]');
  });
  it('send rejects: false, logged, no throw', async () => {
    m.sendMail.mockRejectedValue(new Error('smtp down'));
    expect(await sendMaximoAlert('s', ['a'])).toBe(false);
    expect(String(errSpy.mock.calls[0][0])).toContain('[maximo]');
  });
  it('sends the text body to all recipients', async () => {
    m.emails.mockReturnValue(['a@x.com', 'b@x.com']);
    expect(await sendMaximoAlert('subj', ['one', 'two'])).toBe(true);
    expect(m.sendMail).toHaveBeenCalledWith({ to: ['a@x.com', 'b@x.com'], subject: 'subj', text: 'one\ntwo' });
  });
});

describe('alertForOutcome', () => {
  it('null for SYNCED and RETRY', () => {
    expect(alertForOutcome(row, { kind: 'SYNCED', action: 'CREATE', wonum: 'W' }, job)).toBeNull();
    expect(alertForOutcome(row, { kind: 'RETRY', message: 'm' }, job)).toBeNull();
  });
  it('held: names plate, workshop, the plain reason and where to retry', () => {
    const a = alertForOutcome(row, held, job)!;
    const text = a.lines.join('\n');
    expect(a.subject.startsWith('[FleetOps] Maximo sync:')).toBe(true);
    expect(text).toContain('SGX1234A');
    expect(text).toContain('Ace Garage');
    expect(text).toContain('No vehicle with this plate was found in Maximo.');
    expect(text).toContain('Settings → Maximo Sync → Retry');
  });
  it('failed: carries the error text; without a job names the job id', () => {
    const a = alertForOutcome(row, failed, null)!;
    const text = a.lines.join('\n');
    expect(text).toContain('Maximo said no');
    expect(text).toContain('WJ-1');
  });
  it('no per-job alert for the gateway being switched off (system-wide; the hourly check lists it)', () => {
    expect(alertForOutcome(row, { kind: 'HELD', code: 'GATEWAY_NOT_CONFIGURED', message: 'm', firstAlert: true }, job)).toBeNull();
  });
  it('never exposes a hold-code identifier', () => {
    for (const code of HOLD_CODES.filter((c) => c !== 'GATEWAY_NOT_CONFIGURED')) {
      const a = alertForOutcome(row, { kind: 'HELD', code, message: code, firstAlert: true }, job)!;
      const all = [a.subject, ...a.lines].join('\n');
      for (const c of HOLD_CODES) expect(all).not.toContain(c);
    }
  });
});

describe('alertOutcome', () => {
  it('loads the job and sends with vendor name preferred', async () => {
    m.loadJob.mockResolvedValue({ plate: 'SGX1234A', workshopName: 'Ace', vendorName: 'Vendor Co' });
    await alertOutcome(row, held);
    expect(m.loadJob).toHaveBeenCalledWith('WJ-1');
    const text = m.sendMail.mock.calls[0][0].text as string;
    expect(text).toContain('Vendor Co');
    expect(text).not.toContain('Ace');
  });
  it('job load rejects: still sends, naming the job id, never throws', async () => {
    m.loadJob.mockRejectedValue(new Error('db'));
    await expect(alertOutcome(row, held)).resolves.toBeUndefined();
    expect(m.sendMail.mock.calls[0][0].text).toContain('WJ-1');
  });
  it('null job: still sends', async () => {
    m.loadJob.mockResolvedValue(null);
    await alertOutcome(row, failed);
    expect(m.sendMail).toHaveBeenCalledTimes(1);
  });
  it('gateway not configured: no job load, no mail', async () => {
    await alertOutcome(row, { kind: 'HELD', code: 'GATEWAY_NOT_CONFIGURED', message: 'm', firstAlert: true });
    expect(m.loadJob).not.toHaveBeenCalled();
    expect(m.sendMail).not.toHaveBeenCalled();
  });
  it('nothing to send for SYNCED', async () => {
    await alertOutcome(row, { kind: 'SYNCED', action: 'CREATE', wonum: 'W' });
    expect(m.sendMail).not.toHaveBeenCalled();
  });
});
