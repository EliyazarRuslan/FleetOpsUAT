import { describe, expect, it } from 'vitest';
import { joinContacts, splitContacts, telHref } from './contacts';

describe('contacts', () => {
  it('splits on / , ; and newlines', () => {
    expect(splitContacts('91234567 / 81234567')).toEqual(['91234567', '81234567']);
    expect(splitContacts('9123 4567,+65 8123 4567;6123')).toEqual(['9123 4567', '+65 8123 4567', '6123']);
    expect(splitContacts('')).toEqual([]);
    expect(splitContacts(null)).toEqual([]);
  });
  it('joins, trims, dedupes and caps at five', () => {
    expect(joinContacts(['91234567', ' ', '81234567', '91234567'])).toBe('91234567 / 81234567');
    expect(joinContacts(['1', '2', '3', '4', '5', '6'])).toBe('1 / 2 / 3 / 4 / 5');
    expect(joinContacts([])).toBe('');
  });
  it('round-trips', () => {
    const s = '91234567 / +65 8123 4567';
    expect(joinContacts(splitContacts(s))).toBe(s);
  });
  it('builds tel hrefs', () => {
    expect(telHref('+65 9123-4567')).toBe('tel:+6591234567');
  });
});
