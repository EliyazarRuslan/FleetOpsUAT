import { beforeEach, describe, expect, it, vi } from 'vitest';
const m = vi.hoisted(() => ({ emit: vi.fn(), bridge: vi.fn() }));
vi.mock('./socket', () => ({ emitEvent: m.emit }));
vi.mock('./workflow/notify', () => ({ notifyWorkflow: m.bridge }));
import { pushJobUpdated, pushRunnerUpdate, pushStatusChanged, pushTimesheetUpdated } from './events';

beforeEach(() => { vi.clearAllMocks(); m.emit.mockReturnValue(false); });
describe('events between web and socket processes', () => {
  it('bridges operational events when no local socket is initialized', () => {
    pushJobUpdated({ id: 'job' });
    pushStatusChanged({ vehicleId: 'vehicle', from: 'AVAILABLE', to: 'WORKSHOP' });
    expect(m.bridge).toHaveBeenCalledWith('job:updated', { id: 'job' });
    expect(m.bridge).toHaveBeenCalledWith('status:changed', expect.objectContaining({ to: 'WORKSHOP' }));
  });
  it('does not broadcast runner bearer tokens to subscribers', () => {
    pushRunnerUpdate({ jobId: 'job', token: 'secret-runner-token', status: 'COMPLETED', createdAt: 'now' });
    expect(m.bridge).toHaveBeenCalledWith('runner:update', { jobId: 'job', status: 'COMPLETED', createdAt: 'now' });
  });
  it('emits exactly once when running in the socket process', () => {
    m.emit.mockReturnValue(true);
    pushTimesheetUpdated({ email: null, month: '2026-09' });
    expect(m.emit).toHaveBeenCalledOnce();
    expect(m.bridge).not.toHaveBeenCalled();
  });
});
