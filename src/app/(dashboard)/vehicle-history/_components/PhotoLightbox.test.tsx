// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PhotoLightbox from './PhotoLightbox';

afterEach(cleanup);

const photos = ['/uploads/a.jpg', '/uploads/b.jpg'];

function renderLightbox() {
  const onClose = vi.fn();
  const onIndexChange = vi.fn();
  render(<PhotoLightbox photos={photos} index={0} onIndexChange={onIndexChange} onClose={onClose} label="Check-in" />);
  return { onClose, onIndexChange };
}

describe('PhotoLightbox', () => {
  it('has a visible close button', () => {
    const { onClose } = renderLightbox();
    fireEvent.click(screen.getByRole('button', { name: 'Close photo viewer' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('closes on Escape', () => {
    const { onClose } = renderLightbox();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Close photo viewer' }), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('closes on a backdrop click', () => {
    const { onClose } = renderLightbox();
    fireEvent.click(screen.getByRole('dialog').parentElement as HTMLElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
  it('steps with the arrow keys even while a button inside has focus', () => {
    const { onIndexChange } = renderLightbox();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Next photo' }), { key: 'ArrowRight' });
    expect(onIndexChange).toHaveBeenCalledWith(1);
  });
});
