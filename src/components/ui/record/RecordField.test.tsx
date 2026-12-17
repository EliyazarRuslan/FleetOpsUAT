// @vitest-environment jsdom
import React from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import { FLEET_MISSING_TOKENS } from '@/lib/display';
import { RecordField, RecordFieldGrid } from './RecordField';

afterEach(cleanup);

function renderInGrid(node: React.ReactNode, cols?: 2 | 3) {
  return render(<RecordFieldGrid cols={cols}>{node}</RecordFieldGrid>);
}

describe('RecordFieldGrid', () => {
  it('is a description list with a responsive 1-col base and no fixed column count', () => {
    const { container } = renderInGrid(<RecordField label="Type" value="PV" />, 3);
    const dl = container.querySelector('dl');
    expect(dl).toBeTruthy();
    expect(dl!.className).toContain('grid-cols-1');
    expect(dl!.className).toContain('sm:grid-cols-2');
    expect(dl!.className).toContain('md:grid-cols-3');
    expect(dl!.className).toContain('min-w-0');
    expect(dl!.className).toContain('[&>*]:min-w-0');
  });

  it('two-column grids stop at two columns', () => {
    const { container } = renderInGrid(<RecordField label="Type" value="PV" />, 2);
    expect(container.querySelector('dl')!.className).not.toContain('md:grid-cols-3');
  });
});

describe('RecordField', () => {
  it('pairs the label (dt) with its value (dd)', () => {
    const { container } = renderInGrid(<RecordField label="Fuel Type" value="Diesel" />);
    const dt = container.querySelector('dt');
    const dd = container.querySelector('dd');
    expect(dt?.textContent).toBe('Fuel Type');
    expect(dt?.className).toContain('label-th');
    expect(dd?.textContent).toBe('Diesel');
  });

  it('renders a missing value as an em dash with an accessible "Not recorded" name', () => {
    const { container } = renderInGrid(<RecordField label="COE End" value="" />);
    const dd = container.querySelector('dd')!;
    expect(dd.textContent).toContain('—');
    expect(within(dd).getByText('Not recorded').className).toContain('sr-only');
    expect(within(dd).getByText('—').getAttribute('aria-hidden')).toBe('true');
  });

  it('treats #N/A as missing only when the tokens are passed, and keeps it discoverable', () => {
    renderInGrid(<RecordField label="OBU Number" value="#N/A" missingTokens={FLEET_MISSING_TOKENS} />);
    expect(screen.getByText('Not recorded')).toBeTruthy();
    expect(screen.getByTitle('Source value: #N/A')).toBeTruthy();
    cleanup();
    renderInGrid(<RecordField label="OBU Number" value="#N/A" />);
    expect(screen.getByText('#N/A')).toBeTruthy();
  });

  it('shows N/A, NA and "-" verbatim', () => {
    renderInGrid(
      <>
        <RecordField label="A" value="N/A" missingTokens={FLEET_MISSING_TOKENS} />
        <RecordField label="B" value="NA" missingTokens={FLEET_MISSING_TOKENS} />
        <RecordField label="C" value="-" missingTokens={FLEET_MISSING_TOKENS} />
      </>,
    );
    expect(screen.getByText('N/A')).toBeTruthy();
    expect(screen.getByText('NA')).toBeTruthy();
    expect(screen.getByText('-')).toBeTruthy();
    expect(screen.queryByText('Not recorded')).toBeNull();
  });

  it('hideWhenMissing renders nothing for a missing value', () => {
    const { container } = renderInGrid(<RecordField label="Recall" value="  " hideWhenMissing />);
    expect(container.querySelector('dt')).toBeNull();
  });

  it('formats date and datetime kinds for display', () => {
    renderInGrid(
      <>
        <RecordField label="Reg Date" value="2 Sept 2026" kind="date" />
        <RecordField label="Edited" value="2026-11-02T16:05:00Z" kind="datetime" />
        <RecordField label="Legacy" value="TBC" kind="date" />
      </>,
    );
    expect(screen.getByText('2 Sep 2026')).toBeTruthy();
    expect(screen.getByText('3 Nov 2026, 00:05')).toBeTruthy();
    expect(screen.getByText('TBC')).toBeTruthy();
  });

  it('wraps long text and never truncates', () => {
    const long = 'Ah Hock Motor Workshop & Panel Beating Services (Kaki Bukit Industrial Terrace) Pte Ltd';
    const { container } = renderInGrid(<RecordField label="Workshop" value={long} />);
    const value = container.querySelector('dd > *')!;
    expect(value.textContent).toBe(long);
    expect(value.className).toContain('break-words');
    expect(value.className).toContain('[overflow-wrap:anywhere]');
    expect(container.innerHTML).not.toContain('truncate');
  });

  it('multiline preserves line breaks', () => {
    const { container } = renderInGrid(<RecordField label="Scope" value={'line 1\nline 2'} kind="multiline" />);
    expect(container.querySelector('dd > *')!.className).toContain('whitespace-pre-wrap');
  });

  it('mono adds the mono font', () => {
    const { container } = renderInGrid(<RecordField label="Contact" value="91234567" kind="mono" />);
    expect(container.querySelector('dd > *')!.className).toContain('font-mono');
  });

  it('RecordField read box is 40px and uses the locked shell', () => {
    const { container } = renderInGrid(<RecordField label="Type" value="PV" readOnlyBox />);
    const box = screen.getByText('PV');
    expect(box.classList).toContain('min-h-10');
    expect(box.classList).toContain('bg-muted-bg');
    expect(box.classList).toContain('text-ink');
    const shell = container.querySelector('[data-locked="true"]');
    expect(shell?.classList).not.toContain('@container');
    expect(shell?.querySelector('[data-locked-adornment]')?.parentElement?.classList).toContain('@container');
  });

  it('renders an editor child untouched and ignores value', () => {
    renderInGrid(
      <RecordField label="Workshop" value="ignored">
        <button type="button" aria-label="Edit workshop">Ah Hock</button>
      </RecordField>,
    );
    expect(screen.getByRole('button', { name: 'Edit workshop' }).textContent).toBe('Ah Hock');
    expect(screen.queryByText('ignored')).toBeNull();
  });

  it('applies the span and className', () => {
    const { container } = renderInGrid(<RecordField label="Remarks" value="x" span="full" className="sm:col-start-1" />);
    const cell = container.querySelector('dl > div')!;
    expect(cell.className).toContain('col-span-full');
    expect(cell.className).toContain('sm:col-start-1');
  });

  it('never emits inline styles', () => {
    const { container } = renderInGrid(<RecordField label="X" value="" />);
    expect(container.querySelector('[style]')).toBeNull();
  });

  it('an invalid Date (formats to empty) reads as missing, not an empty box', () => {
    const { container } = renderInGrid(<RecordField label="Due" value={new Date('nope')} kind="date" readOnlyBox />);
    expect(container.querySelector('dd')!.textContent).toBe('—Not recorded');
    cleanup();
    renderInGrid(<RecordField label="Due" value={new Date(Number.NaN)} kind="datetime" hideWhenMissing />);
    expect(screen.queryByText('Due')).toBeNull();
  });
});
