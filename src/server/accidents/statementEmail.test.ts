import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/db', async () => (await import('./__fixtures__/fakeDb')).dbModule);
const m = vi.hoisted(() => ({ sendMail: vi.fn() }));
vi.mock('@/lib/mailer', () => ({ sendMail: m.sendMail }));
import { callsMatching, resetDb } from './__fixtures__/fakeDb';
import { AccidentError } from './errors';
import { checkRecipients, composeStatementEmail, emailStatementCopy } from './statementEmail';

beforeEach(() => {
  resetDb();
  m.sendMail.mockResolvedValue({ accepted: ['a'], rejected: [] });
});
afterEach(() => vi.unstubAllEnvs());

describe('checkRecipients', () => {
  it('allows the driver’s own email and company domains, de-duplicated and lower-cased', () => {
    expect(checkRecipients(['Driver@Example.com', 'ops@goldbellcorp.com', 'ops@goldbellcorp.com'], 'driver@example.com'))
      .toEqual(['driver@example.com', 'ops@goldbellcorp.com']);
  });

  it('refuses anyone else (the PDF carries full NRICs)', () => {
    expect(() => checkRecipients(['someone@gmail.com'], 'driver@example.com')).toThrow(AccidentError);
    expect(() => checkRecipients(['x@goldbellcorp.com.evil.io'], undefined)).toThrow(/cannot receive/);
  });

  it('a full-NRIC copy goes to company domains only — never the driver', () => {
    expect(() => checkRecipients(['driver@example.com'], 'driver@example.com', { full: true })).toThrow(/company address/);
    expect(checkRecipients(['ops@goldbellcorp.com'], 'driver@example.com', { full: true })).toEqual(['ops@goldbellcorp.com']);
  });

  it('domains come from ACCIDENT_EMAIL_DOMAINS', () => {
    vi.stubEnv('ACCIDENT_EMAIL_DOMAINS', 'gbcr.com.sg, msig.com.sg');
    expect(checkRecipients(['claims@msig.com.sg'], undefined)).toEqual(['claims@msig.com.sg']);
    expect(() => checkRecipients(['a@goldbellcorp.com'], undefined)).toThrow(AccidentError);
  });
});

describe('composeStatementEmail', () => {
  it('strips header injection and escapes the note', () => {
    const mail = composeStatementEmail('ACC-2026-00001\r\nBcc: x@y.z', 'SBA1234A', '<b>hi</b>');
    expect(mail.subject).not.toMatch(/[\r\n]/);
    expect(mail.html).toContain('&lt;b&gt;hi&lt;/b&gt;');
    expect(mail.text).toContain('PDPA');
  });

  it('says whether NRICs are masked', () => {
    expect(composeStatementEmail('ACC-1', 'SBA1234A', undefined, 'MASKED').text).toMatch(/NRIC numbers are masked/);
    expect(composeStatementEmail('ACC-1', 'SBA1234A', undefined, 'FULL').text).toMatch(/including NRIC numbers/);
  });
});

describe('emailStatementCopy', () => {
  it('sends the PDF and audits recipients only', async () => {
    await emailStatementCopy({ caseId: 'a1', ref: 'ACC-2026-00001', plate: 'SBA1234A', pdf: Buffer.from('%PDF-secret'), to: ['ops@goldbellcorp.com'], actor: { mobileUserId: 'mu-1' }, variant: 'MASKED' });
    expect(m.sendMail.mock.calls[0][0].attachments[0]).toMatchObject({ filename: 'ACC-2026-00001.pdf', contentType: 'application/pdf' });
    const ev = callsMatching(/INSERT INTO fc_accident_events/)[0].inputs;
    expect(ev).toMatchObject({ kind: 'REPORT', to_value: 'EMAILED', note: 'Emailed (NRICs masked) to ops@goldbellcorp.com', actor_mobile_user_id: 'mu-1' });
    expect(JSON.stringify(ev)).not.toContain('secret');
  });
});
