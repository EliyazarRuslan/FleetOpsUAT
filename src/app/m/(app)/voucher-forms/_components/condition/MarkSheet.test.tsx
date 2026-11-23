/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MarkSheet, { type MarkSheetProps } from './MarkSheet';
import { mark, uuid } from './conditionTestUtils';
import type { MarkPhoto } from './useMarkPhotos';

afterEach(cleanup);

function setup(over: Partial<MarkSheetProps> = {}) {
  const props: MarkSheetProps = {
    mark: mark(1),
    number: 3,
    diagramType: 'CAR',
    photos: [],
    onAddPhotos: vi.fn(),
    onRemovePhoto: vi.fn(),
    onSave: vi.fn(),
    onDelete: vi.fn(),
    onClose: vi.fn(),
    ...over,
  };
  render(<MarkSheet {...props} />);
  return props;
}

const photo = (state: MarkPhoto['state']): MarkPhoto => ({ clientPhotoId: uuid(50), markId: uuid(1), previewUrl: 'blob:x', state });

describe('MarkSheet', () => {
  it('shows the zone read-only and saves type, severity and note', () => {
    const props = setup();
    expect(screen.getByRole('dialog', { name: 'Front door (L)' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Tear' }));
    fireEvent.change(screen.getByLabelText(/Note/), { target: { value: '  torn seat  ' } });
    expect(screen.getByText('13/300')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save mark' }));
    expect(props.onSave).toHaveBeenCalledWith(uuid(1), { damageType: 'TEAR', severity: 'MINOR', note: 'torn seat' });
  });

  it('MAJOR without a photo warns but still saves', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('radio', { name: /Major/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('Major damage needs at least one photo');
    fireEvent.click(screen.getByRole('button', { name: 'Save · needs photo' }));
    expect(props.onSave).toHaveBeenCalledWith(uuid(1), expect.objectContaining({ severity: 'MAJOR' }));
  });

  it('a waiting photo counts: no warning, badge on the thumbnail, removable', () => {
    const props = setup({ mark: mark(1, { severity: 'MAJOR' }), photos: [photo('waiting')] });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Waiting to upload')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Damage at mark 3, 1 of 1' })).toHaveAttribute('src', 'blob:x');
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo 1 from mark 3' }));
    expect(props.onRemovePhoto).toHaveBeenCalledWith(uuid(50));
  });

  it('a refused photo does not satisfy MAJOR', () => {
    setup({ mark: mark(1, { severity: 'MAJOR' }), photos: [photo('refused')] });
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('delete and Escape', () => {
    const props = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(props.onDelete).toHaveBeenCalledWith(uuid(1));
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalled();
  });

  it('a check-out mark only asks Still there / Repaired', () => {
    const props = setup({ mark: mark(1, { status: 'PRE_EXISTING', fromBaseline: true, note: 'old' }) });
    expect(screen.getByText('Recorded at check-out')).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole('button', { name: /Still there/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: /Repaired/ }));
    expect(props.onSave).toHaveBeenCalledWith(uuid(1), { status: 'RESOLVED' });
  });

  it('a CHECK_IN card keeps the check-out wording', () => {
    setup({ role: 'CHECK_IN', mark: mark(1, { status: 'PRE_EXISTING', fromBaseline: true }) });
    expect(screen.getByText('Recorded at check-out')).toBeInTheDocument();
    expect(screen.getByText('Same as at check-out')).toBeInTheDocument();
  });

  it('a CHECK_OUT card (rental open leg) says the mark came from the pre-open check', () => {
    const props = setup({ role: 'CHECK_OUT', mark: mark(1, { status: 'PRE_EXISTING', fromBaseline: true }) });
    expect(screen.getByText('Recorded at pre-open check')).toBeInTheDocument();
    expect(screen.queryByText('Recorded at check-out')).toBeNull();
    expect(screen.getByText('Same as at the pre-open check')).toBeInTheDocument();
    expect(screen.getByText('Gone since the pre-open check')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Repaired/ }));
    expect(props.onSave).toHaveBeenCalledWith(uuid(1), { status: 'RESOLVED' });
  });

  it('a check-out carrying its own check-in (customer car out) says the mark was recorded at check-in', () => {
    setup({ role: 'CHECK_OUT', carriedRole: 'CHECK_IN', mark: mark(1, { status: 'PRE_EXISTING', fromBaseline: true }) });
    expect(screen.getByText('Recorded at check-in')).toBeInTheDocument();
    expect(screen.getByText('Same as at check-in')).toBeInTheDocument();
    expect(screen.getByText('Gone since check-in')).toBeInTheDocument();
    expect(screen.queryByText(/pre-open/)).not.toBeInTheDocument();
  });

  it('the pre-open wording stays for a rental open leg (its marks come from a checklist record)', () => {
    setup({ role: 'CHECK_OUT', carriedRole: 'CHECKLIST', mark: mark(1, { status: 'PRE_EXISTING', fromBaseline: true }) });
    expect(screen.getByText('Recorded at pre-open check')).toBeInTheDocument();
  });

  it('a new mark on a CHECK_OUT card keeps the plain mark heading', () => {
    setup({ role: 'CHECK_OUT' });
    expect(screen.getByText(/^Mark 3 ·/)).toBeInTheDocument();
  });

  it('renders nothing without a mark', () => {
    setup({ mark: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
