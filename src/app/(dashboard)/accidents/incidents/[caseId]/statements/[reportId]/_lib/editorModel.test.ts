import { describe, expect, it, vi } from 'vitest';
import { IncidentApiError } from '@/app/(dashboard)/accidents/_lib/incidentApi';
import type { Issue } from '@/lib/accidents/mobile/steps';
import {
  isLocked, loadErrorText, mergeIssues, saveFailure, saveLabel, serverIssues, signFailure, signFormData, stepForPath,
} from './editorModel';
import { saveDraftOnce, type DraftSnapshot } from './saveDraft';

describe('saveFailure', () => {
  it('asks for a reload on a stale revision or a locked statement', () => {
    expect(saveFailure(new IncidentApiError(409, 'x', 'CONFLICT')).state).toBe('conflict');
    expect(saveFailure(new IncidentApiError(409, 'x', 'NOT_DRAFT')).message).toMatch(/signed or cancelled/);
  });
  it('offers a retry for anything else', () => {
    expect(saveFailure(new IncidentApiError(500, 'Database down', null))).toEqual({ state: 'error', message: 'Database down' });
    expect(saveFailure(new IncidentApiError(403, 'no', 'FORBIDDEN')).message).toBe("You don't have permission to fill statements.");
    expect(saveFailure('boom').message).toBe("Couldn't save the statement.");
  });
  it('labels each state', () => {
    expect(saveLabel('saving')).toBe('Saving…');
    expect(saveLabel('saved')).toBe('Saved');
    expect(saveLabel('idle')).toBe('');
  });
});

describe('loadErrorText', () => {
  it('words 403 and 404', () => {
    expect(loadErrorText(new IncidentApiError(403, 'Forbidden', null))).toBe("You don't have permission to fill statements.");
    expect(loadErrorText(new IncidentApiError(404, 'Not found', null))).toMatch(/not found/);
    expect(loadErrorText(new IncidentApiError(500, 'Oops', null))).toBe('Oops');
  });
});

describe('server issues → steps', () => {
  it('maps a zod path to its wizard step', () => {
    expect(stepForPath('driver.nric')).toBe('driver');
    expect(stepForPath('parties.thirdParties.0.driverNric')).toBe('parties');
    expect(stepForPath('checklist.remarks')).toBe('photos');
    expect(stepForPath('declaration.pdpaAcknowledged')).toBe('review');
    expect(stepForPath('')).toBe('review');
  });
  it('keeps local issues and adds only new server paths', () => {
    const local: Issue[] = [{ step: 'driver', path: 'driver.nric', message: 'Answer this' }];
    const server = serverIssues([{ path: 'driver.nric', message: 'Required' }, { path: 'sketch.url', message: 'Required' }]);
    expect(mergeIssues(local, server)).toEqual([...local, { step: 'sketch', path: 'sketch.url', message: 'Required' }]);
  });
  it('turns a 400 with issues into a message and step issues', () => {
    const out = signFailure(new IncidentApiError(400, 'The statement is incomplete', 'INVALID', [{ path: 'accident.location', message: 'Required' }]));
    expect(out.message).toMatch(/^The statement is incomplete/);
    expect(out.issues).toEqual([{ step: 'accident', path: 'accident.location', message: 'Required' }]);
    expect(signFailure(new Error('Network')).issues).toEqual([]);
  });
});

describe('signFormData / isLocked', () => {
  it('sends the driver and, when present, the policyholder PNG', () => {
    const png = new Blob(['x'], { type: 'image/png' });
    expect([...signFormData(png, null).keys()]).toEqual(['driver']);
    expect([...signFormData(png, png).keys()]).toEqual(['driver', 'policyholder']);
  });
  it('locks signed, void and just-signed statements', () => {
    expect(isLocked('DRAFT', false)).toBe(false);
    expect(isLocked(undefined, false)).toBe(false);
    expect(isLocked('SIGNED', false)).toBe(true);
    expect(isLocked('VOID', false)).toBe(true);
    expect(isLocked('DRAFT', true)).toBe(true);
  });
});

describe('saveDraftOnce', () => {
  const setup = (snap: Partial<DraftSnapshot>, autosave: () => Promise<{ revision: number }>) => {
    let state: DraftSnapshot = { form: {}, masks: {}, revision: 3, blocked: false, ...snap };
    const report = vi.fn();
    const deps = { read: () => state, write: (n: Partial<DraftSnapshot>) => { state = { ...state, ...n }; }, report, autosave: vi.fn(autosave) };
    return { deps, report, get: () => state };
  };

  it('sends the typed NRIC once, then keeps only its mask', async () => {
    const t = setup({ form: { driver: { name: 'Tan', nric: 'S1234567D' } } }, async () => ({ revision: 4 }));
    await expect(saveDraftOnce(t.deps)).resolves.toBe(true);
    expect(t.deps.autosave).toHaveBeenCalledWith({ driver: { name: 'Tan', nric: 'S1234567D' } }, 3);
    expect(t.get().form.driver).toEqual({ name: 'Tan' });
    expect(t.get().masks.driver).toMatch(/^S\*+/);
    expect(t.get().revision).toBe(4);
    expect(t.report).toHaveBeenLastCalledWith({ state: 'saved', message: '' });
  });

  it('keeps an NRIC that changed while the save was in flight', async () => {
    const t = setup({ form: { driver: { nric: 'S1234567D' } } }, async () => {
      t.deps.write({ form: { driver: { nric: 'S7654321' } } });
      return { revision: 4 };
    });
    await saveDraftOnce(t.deps);
    expect(t.get().form.driver?.nric).toBe('S7654321');
  });

  it('blocks further saves after a conflict', async () => {
    const t = setup({}, async () => { throw new IncidentApiError(409, 'stale', 'CONFLICT'); });
    await expect(saveDraftOnce(t.deps)).resolves.toBe(false);
    expect(t.get().blocked).toBe(true);
    await saveDraftOnce(t.deps);
    expect(t.deps.autosave).toHaveBeenCalledTimes(1);
  });

  it('reports a retryable error without blocking', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const t = setup({}, async () => { throw new IncidentApiError(500, 'Down', null); });
    await expect(saveDraftOnce(t.deps)).resolves.toBe(false);
    expect(t.get().blocked).toBe(false);
    expect(t.report).toHaveBeenLastCalledWith({ state: 'error', message: 'Down' });
    expect(spy.mock.calls.flat().join(' ')).not.toMatch(/S\d{7}/);
    spy.mockRestore();
  });
});
