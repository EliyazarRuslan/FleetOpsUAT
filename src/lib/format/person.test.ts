import { describe, expect, it } from 'vitest';
import { buildPeopleDirectory, displayPerson, humanisePeopleInText, initialsOf, nameFromEmail, resolvePerson } from './person';

describe('displayPerson', () => {
  it('prefers the first non-empty candidate', () => {
    expect(displayPerson('Shirleen Chiu', 'SHIRLEENCHIUXY')).toBe('Shirleen Chiu');
    expect(displayPerson(null, '  ', 'SHIRLEENCHIUXY')).toBe('SHIRLEENCHIUXY');
  });
  it('falls back to a dash', () => {
    expect(displayPerson(undefined, null)).toBe('—');
  });
});

const directory = buildPeopleDirectory([
  { name: 'Shirleen Chiu', email: 'Shirleen.Chiu@goldbellcorp.com', code: 'SHIRLEENCHIUXY' },
  { name: 'Ahmad Rizal', email: 'ahmad@goldbellcorp.com' },
  { name: '  ', email: 'blank@goldbellcorp.com' },
]);

describe('nameFromEmail', () => {
  it('turns a dotted local part into a name', () => {
    expect(nameFromEmail('tan.ah.kow@goldbellcorp.com')).toBe('Tan Ah Kow');
    expect(nameFromEmail('jdoe@x.com')).toBe('Jdoe');
  });
});

describe('resolvePerson', () => {
  it('maps emails and codes to display names, case-insensitively', () => {
    expect(resolvePerson('shirleen.chiu@goldbellcorp.com', directory)).toBe('Shirleen Chiu');
    expect(resolvePerson('SHIRLEENCHIUXY', directory)).toBe('Shirleen Chiu');
    expect(resolvePerson('shirleenchiuxy', directory)).toBe('Shirleen Chiu');
  });
  it('keeps names, humanises unknown emails, dashes blanks', () => {
    expect(resolvePerson('Ahmad Rizal', directory)).toBe('Ahmad Rizal');
    expect(resolvePerson('someone.new@goldbellcorp.com', directory)).toBe('Someone New');
    expect(resolvePerson('blank@goldbellcorp.com', directory)).toBe('Blank');
    expect(resolvePerson(null, directory)).toBe('—');
    expect(resolvePerson('system')).toBe('System');
  });
  it('works without a directory', () => {
    expect(resolvePerson('ahmad@goldbellcorp.com')).toBe('Ahmad');
  });
});

describe('humanisePeopleInText', () => {
  it('replaces emails inside sentences', () => {
    expect(humanisePeopleInText('Edited by ahmad@goldbellcorp.com', directory)).toBe('Edited by Ahmad Rizal');
    expect(humanisePeopleInText('Moved to 9 Oct by tan.ah.kow@x.com (reason)', directory)).toBe('Moved to 9 Oct by Tan Ah Kow (reason)');
    expect(humanisePeopleInText('No people here', directory)).toBe('No people here');
  });
});

describe('initialsOf', () => {
  it('takes the first and last word', () => {
    expect(initialsOf('Tan Ah Kow')).toBe('TK');
    expect(initialsOf('  shirleen   chiu ')).toBe('SC');
  });
  it('uses the first two letters of a single word', () => {
    expect(initialsOf('Rizal')).toBe('RI');
    expect(initialsOf('J')).toBe('J');
  });
  it('falls back to a question mark when blank', () => {
    expect(initialsOf('')).toBe('?');
    expect(initialsOf('   ')).toBe('?');
    expect(initialsOf(null)).toBe('?');
  });
});
