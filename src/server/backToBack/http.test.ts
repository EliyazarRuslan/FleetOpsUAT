import { describe, expect, it } from 'vitest';
import { BACK_TO_BACK_REFUSAL_MESSAGES } from '@/lib/backToBack/scope';
import {
  BACK_TO_BACK_NOT_SET_UP,
  backToBackNotSetUpResponse,
  backToBackRefusalResponse,
  backToBackRefusalStatus,
} from './http';

describe('Back-To-Back HTTP answers', () => {
  it('503 BACK_TO_BACK_NOT_SET_UP while the table is missing', async () => {
    const res = backToBackNotSetUpResponse();
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ success: false, code: BACK_TO_BACK_NOT_SET_UP });
    expect(BACK_TO_BACK_NOT_SET_UP).toBe('BACK_TO_BACK_NOT_SET_UP');
  });

  it('403 when Back-To-Back can never apply to this job or caller, 409 for a state', () => {
    expect(backToBackRefusalStatus('RENTAL_JOB')).toBe(403);
    expect(backToBackRefusalStatus('BREAKDOWN_FORM_JOB')).toBe(403);
    expect(backToBackRefusalStatus('NO_OPEN_VISIT')).toBe(403);
    expect(backToBackRefusalStatus('NOT_RETURN_VISIT')).toBe(409);
    expect(backToBackRefusalStatus('NOT_READY_RETURN')).toBe(409);
    expect(backToBackRefusalStatus('OPEN_BACK_TO_BACK')).toBe(409);
  });

  it('a refusal carries the scope code and its message', async () => {
    const res = backToBackRefusalResponse('NOT_COLLECTED');
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      success: false, code: 'NOT_COLLECTED', error: BACK_TO_BACK_REFUSAL_MESSAGES.NOT_COLLECTED,
    });
  });
});
