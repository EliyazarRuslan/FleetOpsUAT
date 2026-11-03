/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import PickedPhotoReview from './PickedPhotoReview';

afterEach(() => cleanup());

const photo = { file: new File(['x'], 'a.jpg'), previewUrl: 'blob:a', kind: 'image' as const };

describe('PickedPhotoReview', () => {
  it('offers large Retake / Remove / Keep and states the photo is on this phone', () => {
    const onRetake = vi.fn();
    const onRemove = vi.fn();
    render(<PickedPhotoReview photos={[photo, photo]} index={1} label="Front" onClose={() => undefined} onRemove={onRemove} onRetake={onRetake} />);
    expect(screen.getByText('On this phone')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retake' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    expect(onRetake).toHaveBeenCalledTimes(1);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Keep' })).toBeInTheDocument();
  });

  it('is review-only while the form is sending', () => {
    render(<PickedPhotoReview photos={[photo]} index={0} label="Front" disabled onClose={() => undefined} onRemove={() => undefined} onRetake={() => undefined} />);
    expect(screen.queryByRole('button', { name: 'Retake' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
  });
});
