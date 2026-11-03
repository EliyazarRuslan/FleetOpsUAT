import { describe, expect, it } from 'vitest';
import { cleanCellText, isSpreadsheetErrorLiteral, withoutSpreadsheetError } from './spreadsheetErrors';

describe('isSpreadsheetErrorLiteral', () => {
  it.each(['#N/A', '#n/a', '  #N/A  ', '#REF!', '#VALUE!', '#NAME?', '#DIV/0!', '#NULL!', '#NUM!', '#SPILL!', '#CALC!', '#ERROR!'])(
    'treats %j as a spreadsheet error',
    (value) => expect(isSpreadsheetErrorLiteral(value)).toBe(true),
  );

  it.each(['N/A', 'NA', 'n/a', '#N/A pending', 'Van #N/A', '#1', 'SBA1234A', '', '   ', 0, null, undefined, false])(
    'leaves %j alone',
    (value) => expect(isSpreadsheetErrorLiteral(value)).toBe(false),
  );
});

describe('withoutSpreadsheetError', () => {
  it('maps an error token to null', () => {
    expect(withoutSpreadsheetError('#N/A')).toBeNull();
    expect(withoutSpreadsheetError(' #ref! ')).toBeNull();
  });

  it('returns every other value unchanged', () => {
    expect(withoutSpreadsheetError('Van')).toBe('Van');
    expect(withoutSpreadsheetError('N/A')).toBe('N/A');
    expect(withoutSpreadsheetError(42)).toBe(42);
    expect(withoutSpreadsheetError(null)).toBeNull();
  });
});

describe('cleanCellText', () => {
  it('trims text and maps blank, "NULL" and error literals to null', () => {
    expect(cleanCellText('  Van ')).toBe('Van');
    expect(cleanCellText(1234)).toBe('1234');
    expect(cleanCellText('   ')).toBeNull();
    expect(cleanCellText('null')).toBeNull();
    expect(cleanCellText('#N/A')).toBeNull();
    expect(cleanCellText(undefined)).toBeNull();
    expect(cleanCellText('N/A')).toBe('N/A');
  });
});
