// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PlacementDialog from './PlacementDialog';
import { textRoom } from './placementMath';
import { stubLoadedImages } from './previewImageStub.testutil';
import type { Placement, SigningSummary } from './types';

let unstub: () => void = () => {};
beforeEach(() => { unstub = stubLoadedImages(); });
afterEach(() => {
  cleanup();
  unstub();
});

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
  replacedById: null, updatedAt: '2026-12-17T00:00:00Z', createdAt: '2026-12-17T00:00:00Z',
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

  it('writes the box position as CSS variables at the preview scale', () => {
    setup();
    const stage = screen.getByTestId('signature-box').parentElement!;
    const scale = 600 / 595.44;
    expect(stage.style.getPropertyValue('--box-x')).toBe(`${Math.round(318 * scale * 10) / 10}px`);
    expect(stage.style.getPropertyValue('--box-w')).toBe(`${Math.round(166 * scale * 10) / 10}px`);
    expect(stage.getAttribute('style')).not.toContain('left:');
  });

  it('drags the box with the pointer (screen y down = page y down)', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    const stage = box.parentElement!;
    const scale = 600 / 595.44;
    fireEvent.pointerDown(box, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 100, clientY: 100 });
    expect(box).toHaveFocus();
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 100 + 20 * scale, clientY: 100 + 10 * scale });
    fireEvent.pointerUp(stage, { pointerId: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 338, y: 560, w: 166, h: 110 } });
  });

  it('resizes from a corner and keeps the opposite corner fixed', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    const handle = box.querySelector('[data-handle="nw"]')!;
    fireEvent.pointerDown(handle, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerMove(box.parentElement!, { pointerId: 1, clientX: 5000, clientY: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 424, y: 570, w: 60, h: 24 } });
  });

  it('stops a resize at the text room under the box', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    fireEvent.pointerDown(box.querySelector('[data-handle="se"]')!, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerMove(box.parentElement!, { pointerId: 1, clientX: 0, clientY: 5000 });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm.mock.calls[0][0].box.y).toBeCloseTo(textRoom(a4), 1);
  });

  it('ignores right clicks and a second pointer', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    const stage = box.parentElement!;
    fireEvent.pointerDown(box, { pointerId: 1, isPrimary: true, button: 2, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 50, clientY: 0 });
    fireEvent.pointerDown(box, { pointerId: 2, isPrimary: false, pointerType: 'touch', clientX: 0, clientY: 0 });
    fireEvent.pointerMove(stage, { pointerId: 2, clientX: 50, clientY: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm).toHaveBeenCalledWith({ signPage: 2, box: { x: 318, y: 570, w: 166, h: 110 } });
  });

  it('ends a drag when pointer capture is lost', () => {
    const { onConfirm } = setup();
    const box = screen.getByTestId('signature-box');
    const stage = box.parentElement!;
    fireEvent.pointerDown(box, { pointerId: 1, isPrimary: true, button: 0, pointerType: 'mouse', clientX: 0, clientY: 0 });
    fireEvent(stage, Object.assign(new Event('lostpointercapture', { bubbles: true }), { pointerId: 1 }));
    fireEvent.pointerMove(stage, { pointerId: 1, clientX: 50, clientY: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(onConfirm.mock.calls[0][0].box.x).toBe(318);
  });

  it('holds the box and Confirm until the preview has loaded', () => {
    unstub();
    setup();
    expect(screen.queryByTestId('signature-box')).not.toBeInTheDocument();
    expect(screen.getByText('Loading the page preview…')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  it('says so when a page preview fails to load', () => {
    setup();
    fireEvent.error(screen.getByAltText('Page 2 of the agreement'));
    expect(screen.getByRole('alert')).toHaveTextContent("This page's preview couldn't be loaded");
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeDisabled();
  });

  it('ignores arrow keys and close while busy', () => {
    const { onConfirm, onClose } = setup({ busy: true });
    fireEvent.keyDown(screen.getByTestId('signature-box'), { key: 'ArrowRight', shiftKey: true });
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('retries a broken preview when staff pick the page again', () => {
    setup();
    fireEvent.error(screen.getByAltText('Page 2 of the agreement'));
    fireEvent.click(screen.getByRole('button', { name: 'Page 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Page 2' }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByTestId('signature-box')).toBeInTheDocument();
  });
});
