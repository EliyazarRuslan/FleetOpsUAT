/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import RecoveryRow, { type RecoveryListItem } from './RecoveryRow';

afterEach(() => {
  cleanup();
});

const rec = (over: Partial<RecoveryListItem> = {}): RecoveryListItem => ({
  id: 'r1',
  vehicleNumber: 'SGL1',
  vehiclePlate: 'SGL1234A',
  vehicleModel: 'Hilux',
  summary: 'Engine will not start',
  location: '10 Tuas Avenue 2',
  severity: 'HIGH',
  urgency: 'URGENT',
  status: 'OPEN',
  towRequired: true,
  reportedAt: new Date().toISOString(),
  detailId: 'CRSR0001',
  customerName: 'ACME Pte Ltd',
  ...over,
});

describe('RecoveryRow', () => {
  it('shows ONE urgency signal instead of separate URGENT + High badges', () => {
    render(<RecoveryRow recovery={rec()} onClick={vi.fn()} />);
    // Outside the collapsed "Job details" (and the badge's screen-reader
    // explanation), exactly one urgency/severity signal is visible.
    const visible = (re: RegExp) =>
      screen.queryAllByText(re).filter((el) => !el.closest('details') && !el.closest('.sr-only'));
    expect(visible(/urgent/i)).toHaveLength(1);
    expect(visible(/high/i)).toHaveLength(0);
    expect(screen.getByText('Urgent')).toBeInTheDocument();
    // Tow is a neutral fact, not a competing badge.
    expect(screen.getByText('Tow required')).toBeInTheDocument();
  });

  it('pool rows: Accept claims without opening the card', () => {
    const onClick = vi.fn();
    const onAccept = vi.fn();
    render(<RecoveryRow recovery={rec()} onClick={onClick} onAccept={onAccept} />);
    expect(screen.getByText(/^Open pool/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Accept job' }));
    expect(onAccept).toHaveBeenCalledOnce();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('the plate opens the recovery', () => {
    const onClick = vi.fn();
    render(<RecoveryRow recovery={rec()} onClick={onClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'SGL1234A, open recovery' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('my job shows Yours + field progress', () => {
    render(<RecoveryRow recovery={rec({ mine: true, assigneeName: 'Me', recoveryStatus: 'ONSITE' })} onClick={vi.fn()} />);
    expect(screen.getByText('Yours')).toBeInTheDocument();
    expect(screen.getByText('Step 2 of 3: On site')).toBeInTheDocument();
  });

  it("someone else's job says who holds it", () => {
    render(<RecoveryRow recovery={rec({ assigneeName: 'Ken' })} onClick={vi.fn()} />);
    expect(screen.getByText('Taken by Ken')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Accept job' })).toBeNull();
  });

  it('references and customer sit behind Job details', () => {
    render(<RecoveryRow recovery={rec()} onClick={vi.fn()} />);
    const details = screen.getByText('Job details').closest('details');
    expect(details).not.toHaveAttribute('open');
    expect(details).toHaveTextContent('CRSR0001');
    expect(details).toHaveTextContent('ACME Pte Ltd');
  });

  it('a pended job shows the hold, not a red urgency badge', () => {
    render(<RecoveryRow recovery={rec({ holdStatus: 'PENDED', holdReason: 'Waiting for parts' })} onClick={vi.fn()} />);
    expect(screen.getByText('Pended')).toBeInTheDocument();
    expect(screen.getByText('Waiting for parts')).toBeInTheDocument();
    expect(screen.queryByText('Urgent')).toBeNull();
  });
});
