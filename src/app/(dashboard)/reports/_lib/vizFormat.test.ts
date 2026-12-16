import { describe, it, expect } from 'vitest';
import {
  cellText,
  compactNumber,
  foldSeries,
  formatAxisValue,
  formatValue,
  tallyBy,
  toNumber,
  valueFormatter,
} from './vizFormat';

describe('toNumber', () => {
  it('passes finite numbers through', () => {
    expect(toNumber(42)).toBe(42);
    expect(toNumber(-3.5)).toBe(-3.5);
    expect(toNumber(0)).toBe(0);
  });

  it('parses numeric strings, including grouped DECIMAL text', () => {
    expect(toNumber('42')).toBe(42);
    expect(toNumber('1,234.56')).toBe(1234.56);
    expect(toNumber('  7 ')).toBe(7);
  });

  it('reads unparseable cells as zero rather than NaN', () => {
    expect(toNumber(null)).toBe(0);
    expect(toNumber(undefined)).toBe(0);
    expect(toNumber('n/a')).toBe(0);
    expect(toNumber({})).toBe(0);
    expect(toNumber(Number.NaN)).toBe(0);
    expect(toNumber(Number.POSITIVE_INFINITY)).toBe(0);
  });

  it('treats booleans as 1 and 0', () => {
    expect(toNumber(true)).toBe(1);
    expect(toNumber(false)).toBe(0);
  });
});

describe('formatValue', () => {
  it('formats int with thousands separators and no decimals', () => {
    expect(formatValue(0, 'int')).toBe('0');
    expect(formatValue(1234, 'int')).toBe('1,234');
    expect(formatValue(1234567, 'int')).toBe('1,234,567');
    expect(formatValue(12.6, 'int')).toBe('13');
  });

  it('defaults to int when no format is given', () => {
    expect(formatValue(1234)).toBe('1,234');
  });

  it('formats pct from an already-scaled 0-100 value', () => {
    expect(formatValue(85.5, 'pct')).toBe('85.5%');
    expect(formatValue(100, 'pct')).toBe('100%');
    expect(formatValue(0, 'pct')).toBe('0%');
    expect(formatValue(33.333, 'pct')).toBe('33.3%');
  });

  it('formats sgd with the money convention — 2 decimals, never cents', () => {
    expect(formatValue(1234.5, 'sgd')).toBe('SGD 1,234.50');
    expect(formatValue(0, 'sgd')).toBe('SGD 0.00');
    expect(formatValue(99, 'sgd')).toBe('SGD 99.00');
    expect(formatValue(-250.25, 'sgd')).toBe('-SGD 250.25');
  });

  it('formats hours as whole hours and minutes', () => {
    expect(formatValue(12.5, 'hours')).toBe('12h 30m');
    expect(formatValue(12, 'hours')).toBe('12h');
    expect(formatValue(0.75, 'hours')).toBe('45m');
    expect(formatValue(0, 'hours')).toBe('0m');
    expect(formatValue(-1.5, 'hours')).toBe('-1h 30m');
  });

  it('exposes a bound formatter for chart props', () => {
    expect(valueFormatter('sgd')(10)).toBe('SGD 10.00');
    expect(valueFormatter()(1000)).toBe('1,000');
  });
});

describe('formatAxisValue', () => {
  it('compacts counts and money for tick labels', () => {
    expect(formatAxisValue(1200, 'int')).toBe('1.2k');
    expect(formatAxisValue(950, 'int')).toBe('950');
    expect(formatAxisValue(2_400_000, 'sgd')).toBe('SGD 2.40M');
    expect(formatAxisValue(-1250, 'sgd')).toBe('-SGD 1.3k');
  });

  it('keeps pct and shortens hours to one decimal', () => {
    expect(formatAxisValue(85.5, 'pct')).toBe('85.5%');
    expect(formatAxisValue(12.5, 'hours')).toBe('12.5h');
  });
});

describe('compactNumber', () => {
  it('suffixes at thousand and million boundaries', () => {
    expect(compactNumber(999)).toBe('999');
    expect(compactNumber(1000)).toBe('1k');
    expect(compactNumber(1240)).toBe('1.2k');
    expect(compactNumber(1_000_000)).toBe('1M');
    expect(compactNumber(-1500)).toBe('-1.5k');
  });
});

describe('foldSeries', () => {
  const datum = (label: string, count: number) => ({ label, count });

  it('ranks categories high to low', () => {
    const folded = foldSeries([datum('a', 1), datum('b', 9), datum('c', 5)]);
    expect(folded.map((d) => d.label)).toEqual(['b', 'c', 'a']);
  });

  it('keeps everything at or under the palette width', () => {
    const six = [10, 9, 8, 7, 6, 5].map((n, i) => datum(`s${i}`, n));
    expect(foldSeries(six)).toHaveLength(6);
    expect(foldSeries(six).some((d) => d.label === 'Other')).toBe(false);
  });

  it('folds the smallest categories past six into one Other bucket', () => {
    const nine = [10, 9, 8, 7, 6, 5, 4, 3, 2].map((n, i) => datum(`s${i}`, n));
    const folded = foldSeries(nine);
    expect(folded).toHaveLength(7);
    expect(folded[6]).toEqual({ label: 'Other', count: 9 });
    expect(folded.slice(0, 6).map((d) => d.count)).toEqual([10, 9, 8, 7, 6, 5]);
  });

  it('honours a caller-supplied cap', () => {
    const five = [5, 4, 3, 2, 1].map((n, i) => datum(`s${i}`, n));
    const folded = foldSeries(five, 3);
    expect(folded).toHaveLength(4);
    expect(folded[3]).toEqual({ label: 'Other', count: 3 });
  });

  it('does not mutate the input', () => {
    const input = [datum('a', 1), datum('b', 9)];
    foldSeries(input);
    expect(input.map((d) => d.label)).toEqual(['a', 'b']);
  });

  it('handles an empty list', () => {
    expect(foldSeries([])).toEqual([]);
  });
});

describe('tallyBy', () => {
  const rows = [
    { driver: 'Aisyah', jobs: 3 },
    { driver: 'Bala', jobs: 5 },
    { driver: 'Aisyah', jobs: 2 },
  ];

  it('sums a value column per label', () => {
    expect(tallyBy(rows, 'driver', 'jobs')).toEqual([
      { label: 'Aisyah', count: 5 },
      { label: 'Bala', count: 5 },
    ]);
  });

  it('counts rows when no value column is given', () => {
    expect(tallyBy(rows, 'driver', null)).toEqual([
      { label: 'Aisyah', count: 2 },
      { label: 'Bala', count: 1 },
    ]);
  });

  it('buckets blank labels under an em dash', () => {
    expect(tallyBy([{ driver: null, jobs: 1 }], 'driver', 'jobs')).toEqual([{ label: '—', count: 1 }]);
  });
});

describe('cellText', () => {
  it('keeps decimals on numbers so money is not rounded away', () => {
    expect(cellText(1234.5)).toBe('1,234.5');
    expect(cellText(1234)).toBe('1,234');
  });

  it('renders blanks and booleans readably', () => {
    expect(cellText(null)).toBe('');
    expect(cellText(undefined)).toBe('');
    expect(cellText(true)).toBe('Yes');
    expect(cellText(false)).toBe('No');
  });
});
