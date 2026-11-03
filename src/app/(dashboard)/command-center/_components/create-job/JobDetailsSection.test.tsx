// @vitest-environment jsdom
import { afterEach, describe, it, expect, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import JobDetailsSection from './JobDetailsSection';

type Pair = { workshop: string; scope: string };

function Harness({ onPairs }: { onPairs: (p: Pair[]) => void }) {
  const [pairs, setPairs] = useState<Pair[]>([{ workshop: '', scope: '' }]);
  useEffect(() => { onPairs(pairs); }, [pairs, onPairs]);
  return (
    <JobDetailsSection
      form={{}}
      set={vi.fn()}
      workshops={['DPS Pandan']}
      jobTypes={['Wash', 'Polish']}
      scopePairs={pairs}
      setScopePairs={setPairs}
    />
  );
}

describe('JobDetailsSection — Add job workshop and job scope', () => {
  afterEach(cleanup);

  it('accepts a job scope typed outside the Job Types list', () => {
    const onPairs = vi.fn();
    render(<Harness onPairs={onPairs} />);
    const input = screen.getByRole('combobox', { name: 'Job scope 1' });
    fireEvent.change(input, { target: { value: 'Damage repair' } });
    fireEvent.click(screen.getByRole('option', { name: "Use 'Damage repair'" }));
    expect(onPairs).toHaveBeenLastCalledWith([{ workshop: '', scope: 'Damage repair' }]);
  });

  it('accepts a workshop typed outside the Workshops list', () => {
    const onPairs = vi.fn();
    render(<Harness onPairs={onPairs} />);
    const input = screen.getByRole('combobox', { name: 'Workshop 1' });
    fireEvent.change(input, { target: { value: 'New Panel Shop' } });
    fireEvent.click(screen.getByRole('option', { name: "Use 'New Panel Shop'" }));
    expect(onPairs).toHaveBeenLastCalledWith([{ workshop: 'New Panel Shop', scope: '' }]);
  });

  it('still offers the master list', () => {
    render(<Harness onPairs={vi.fn()} />);
    const input = screen.getByRole('combobox', { name: 'Job scope 1' });
    fireEvent.change(input, { target: { value: 'Pol' } });
    expect(screen.getByRole('option', { name: 'Polish' })).toBeTruthy();
  });
});
