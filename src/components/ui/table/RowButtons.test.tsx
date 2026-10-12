// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { RowExpandButton, RowOpenButton } from './RowButtons';
import { rowClickProps } from './rowToggle';

afterEach(cleanup);

function Row({ expanded, onToggle }: { expanded: boolean; onToggle: () => void }) {
  return (
    <table>
      <tbody>
        <tr {...rowClickProps(onToggle)} data-testid="row">
          <td>
            <RowExpandButton expanded={expanded} onToggle={onToggle} label="SLA1234A" controls="detail-1">SLA1234A</RowExpandButton>
          </td>
          <td>Customer</td>
        </tr>
      </tbody>
    </table>
  );
}

describe('RowExpandButton', () => {
  it('is a real button announcing its state', () => {
    render(<Row expanded={false} onToggle={vi.fn()} />);
    const btn = screen.getByRole('button', { name: 'Show details for SLA1234A' });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-controls')).toBe('detail-1');
  });
  it('toggles once when clicked inside a clickable row (no double toggle)', () => {
    const onToggle = vi.fn();
    render(<Row expanded onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide details for SLA1234A' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
  it('still lets a mouse user click anywhere on the row', () => {
    const onToggle = vi.fn();
    render(<Row expanded={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByText('Customer'));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe('RowOpenButton', () => {
  it('announces that it opens a dialog and has no expanded state', () => {
    const onOpen = vi.fn();
    render(<RowOpenButton onOpen={onOpen} label="SLA1234A">SLA1234A</RowOpenButton>);
    const btn = screen.getByRole('button', { name: 'Open details for SLA1234A' });
    expect(btn.getAttribute('aria-haspopup')).toBe('dialog');
    expect(btn.hasAttribute('aria-expanded')).toBe(false);
    fireEvent.click(btn);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
