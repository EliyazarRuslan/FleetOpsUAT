import { describe, expect, it } from 'vitest';
import { plainErrorMessage } from './errorMessage';

describe('plainErrorMessage', () => {
  it('turns network failures into a connection hint', () => {
    expect(plainErrorMessage(new TypeError('Failed to fetch'))).toBe(
      "Can't reach FleetOps. Check your connection, then retry.",
    );
    expect(plainErrorMessage(new Error('NetworkError when attempting to fetch resource.'))).toMatch(/connection/);
  });
  it('explains common HTTP statuses found in the message', () => {
    expect(plainErrorMessage(new Error('Failed to load jobs (403)'))).toBe("Your role doesn't have access to this.");
    expect(plainErrorMessage(new Error('HTTP 401'))).toBe('Your session has ended. Sign in again, then retry.');
    expect(plainErrorMessage(new Error('Request failed: 502'))).toBe('The server had a problem. Retry in a moment.');
  });
  it('keeps a readable server message as-is', () => {
    expect(plainErrorMessage(new Error('From date must be before To date'))).toBe('From date must be before To date');
  });
  it('falls back when there is nothing useful', () => {
    expect(plainErrorMessage(null)).toBe('Something went wrong. Retry in a moment.');
    expect(plainErrorMessage('')).toBe('Something went wrong. Retry in a moment.');
  });
});
