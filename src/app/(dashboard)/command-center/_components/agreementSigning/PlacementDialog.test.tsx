// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PlacementDialog from './PlacementDialog';
import type { Placement, SigningSummary } from './types';

afterEach(cleanup);

const a4 = { width: 595.44, height: 842.4, cropX: 0, cropY: 0, rotate: 0 };
const placement: Placement = {
  pages: [a4, a4],
  pageImageUrls: ['/p/1?v=s1', '/p/2?v=s1'],
  defaultSignPage: 2,
  defaultBox: { x: 318, y: 570, w: 166, h: 110 },
};
const signing = {
  id: 's1', status: 'placing', stampStatus: null, originalUrl: '/api/uploads/p1', originalFilename: 'Agreement.pdf',
  pageCount: 2, signPage: null, box: null, signerName: null, signerDesignation: null, signerId: null, witnessName: null,
  signedAt: null, signedUrl: null, unableReason: null, unableNote: null, voidReason: null, voidedAt: null,
  replacedById: null, createdAt: '2026-12-17T00:00:00Z',
} satisfies SigningSummary;

function setup(overrides: Partial<Parameters<typeof PlacementDialog>[0]> = {}) {
  const props = { onClose: vi.fn(), onConfirm: vi.fn(), onCancelSigning: vi.fn() };
  render(<PlacementDialog open signing={signing} placement={placement} {...props} {...overrides} />);
  return props;
}

describe('PlacementDialog', () => {
  it('starts on the last page with the default Hirer box and confirms it', () => {
    const { onConfirm } = setup();
    expect(screen.getByRole('button', { name: 'Page 2' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 318, y: 570, w: 166, h: 110 } });
  });

  it('moves the box 2 pt per arrow key and 10 with Shift', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    fireEvent.keyDown(box, { key: 'ArrowRight' });
    fireEvent.keyDown(box, { key: 'ArrowDown', shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 320, y: 560, w: 166, h: 110 } });
  });

  it('keeps the box on the page', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    for (let i = 0; i < 30; i += 1) fireEvent.keyDown(box, { key: 'ArrowRight', shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm.mock.calls[0][0].box.x).toBeCloseTo(595.44 - 166);
  });

  it('Reset to default restores the Hirer box', () => {
    const { onConfirm } = setup();
    fireEvent.keyDown(screen.getByTestId('signature-box'), { key: 'ArrowLeft', shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 318, y: 570, w: 166, h: 110 } });
  });

  it('signs on another page when staff pick it', () => {
    const { onConfirm } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Page 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm.mock.calls[0][0].signPage).toBe(1);
  });

  it('confirms in stored space on a rotated page', () => {
    const turned = { width: 842.4, height: 595.44, cropX: 0, cropY: 0, rotate: 90 };
    const { onConfirm } = setup({ placement: { ...placement, pages: [a4, turned] } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 162.4, y: 318, w: 110, h: 166 } });
  });

  it('Cancel signing asks the parent to cancel', () => {
    const { onCancelSigning } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel signing' }));
    expect(onCancelSigning).toHaveBeenCalled();
  });
});
