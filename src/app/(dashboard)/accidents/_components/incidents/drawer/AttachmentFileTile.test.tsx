// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { attachmentSlots } from './attachmentModel';
import AttachmentFileTile from './AttachmentFileTile';

afterEach(cleanup);

it('shows visible progress and prevents a second removal until the request settles', () => {
  const slot = attachmentSlots('C1', [{
    id: 'a1', reportId: null, kind: 'PHOTO', fileName: 'front.jpg', contentType: 'image/jpeg',
    linkUrl: null, hasFile: true, createdAt: '2026-10-20T02:00:00Z',
  }])[0];
  const props = { file: slot.files[0], slotLabel: slot.label, onRemove: vi.fn() };
  const { rerender } = render(<AttachmentFileTile {...props} />);
  fireEvent.click(screen.getByRole('button', { name: 'Remove front.jpg' }));
  rerender(<AttachmentFileTile {...props} removing />);
  const pending = screen.getByRole('button', { name: 'Removing front.jpg' });
  expect(pending.textContent).toContain('Removing…');
  expect(pending.contains(screen.getByRole('status', { name: 'Loading' }))).toBe(true);
  expect(pending.matches(':disabled.touch-hit')).toBe(true);
  expect(screen.getByRole('listitem').getAttribute('aria-busy')).toBe('true');
  fireEvent.click(pending);
  expect(props.onRemove).toHaveBeenCalledTimes(1);
  rerender(<AttachmentFileTile {...props} />);
  expect(screen.getByRole('button', { name: 'Remove front.jpg' }).textContent).toBe('Remove');
});
