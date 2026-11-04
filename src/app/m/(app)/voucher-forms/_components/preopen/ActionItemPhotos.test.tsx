/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoucherFormData } from '@/lib/vehicleVouchers/types';
import { walkaroundPhotoId } from '@/lib/damageBilling/walkaround';

const mocks = vi.hoisted(() => ({
  upload: vi.fn<(...args: unknown[]) => Promise<{ urls: string[]; queued: number; rejected: unknown[] }>>(async () => ({ urls: ['/uploads/item.jpg'], queued: 0, rejected: [] })),
  discard: vi.fn<(id: string) => Promise<undefined>>(async () => undefined),
  scopes: [] as string[],
}));
vi.mock('@/lib/mobile/client', () => ({ getMobileToken: () => 'tok' }));
vi.mock('@/lib/mobile/photoUpload', () => ({ uploadOrQueuePhotosDetailed: mocks.upload }));
vi.mock('@/lib/offline/queue', () => ({ discardQueued: mocks.discard }));
vi.mock('@/lib/mobile/camera', () => ({ canUseInAppCamera: () => false }));
vi.mock('@/lib/mobile/image', () => ({ normalizeConditionPhoto: vi.fn(async (f: File) => f) }));
vi.mock('@/components/mobile/InAppCamera', () => ({ default: () => null }));
vi.mock('@/lib/offline/useStableClientId', () => ({
  useStableClientId: (scope: string) => {
    mocks.scopes.push(scope);
    return MINTED;
  },
}));

import ActionItemPhotos from './ActionItemPhotos';
import { conditionClientIdScope } from '../condition/conditionScope';
import { resetConditionGates, useConditionGates } from '../condition/conditionGate';
import { itemUploadGateKey, ITEM_PHOTO_UPLOADING_REASON } from './itemUploadGate';
import { actionItemAngle, actionItemNumber, actionItemPhotoId } from './actionItemPhotoId';

const COND = '3f2b8c1e-5d4a-4b7c-9e2f-1a2b3c4d5e6f';
const MINTED = '9a8b7c6d-1111-4222-8333-444455556666';
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ITEMS: VoucherFormData = { 'action-items.item1': 'Replace wiper blades', 'action-items.item2': '  ', 'action-items.item3': 'Top up washer fluid' };

beforeAll(() => {
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
beforeEach(() => {
  mocks.upload.mockClear();
  mocks.discard.mockClear();
  mocks.scopes.length = 0;
  resetConditionGates();
});
afterEach(cleanup);

type Props = Parameters<typeof ActionItemPhotos>[0];
function renderPhotos(over: Partial<Props> = {}) {
  return render(<ActionItemPhotos voucherId="7" conditionId={COND} data={ITEMS} locked={false} readOnly={false} {...over} />);
}

async function shoot(name: RegExp | string) {
  fireEvent.click(screen.getByRole('button', { name }));
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['x'], 'item.jpg', { type: 'image/jpeg' });
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
    await new Promise((r) => setTimeout(r, 0));
  });
}

describe('actionItemPhotoId', () => {
  it('is a deterministic UUID v4 per condition and item, distinct from the walk-around ids', () => {
    const id = actionItemPhotoId(COND, 1);
    expect(id).toMatch(UUID_V4);
    expect(actionItemPhotoId(COND, 1)).toBe(id);
    expect(actionItemPhotoId(COND, 2)).not.toBe(id);
    expect(actionItemPhotoId('a1b2c3d4-0000-4000-8000-000000000000', 1)).not.toBe(id);
    expect(id).not.toBe(walkaroundPhotoId(COND, 'FRONT'));
  });

  it('maps item numbers to the stored angle and back', () => {
    expect(actionItemAngle(3)).toBe('ITEM-3');
    expect(actionItemNumber('ITEM-3')).toBe(3);
    expect(actionItemNumber('ITEM-x')).toBeNull();
    expect(actionItemNumber('FRONT')).toBeNull();
    expect(actionItemNumber(null)).toBeNull();
  });
});

describe('ActionItemPhotos', () => {
  it('shows an "Add photo" tile for each non-blank item only', () => {
    renderPhotos();
    expect(screen.getByRole('region', { name: 'Action item photos' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Item 1: add photo' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Item 3: add photo' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Item 2/ })).not.toBeInTheDocument();
    expect(screen.getAllByText('Add photo')).toHaveLength(2);
    expect(screen.getByText('Replace wiper blades')).toBeInTheDocument();
  });

  it('renders nothing when every item is blank', () => {
    const { container } = renderPhotos({ data: { 'action-items.item1': '' } });
    expect(container).toBeEmptyDOMElement();
  });

  it('uploads as kind OTHER + ITEM-<n> under the deterministic id, after discarding any queued shot', async () => {
    renderPhotos();
    await shoot('Item 3: add photo');
    const id = actionItemPhotoId(COND, 3);
    expect(mocks.discard).toHaveBeenCalledWith(id);
    expect(mocks.upload).toHaveBeenCalledWith(
      [expect.objectContaining({ kind: 'image' })], 'tok',
      { category: 'vehicle-condition', conditionId: COND, kind: 'OTHER', angle: 'ITEM-3' },
      { clientPhotoIds: [id] },
    );
    expect(mocks.discard.mock.invocationCallOrder[0]).toBeLessThan(mocks.upload.mock.invocationCallOrder[0]);
    // The server keeps the first OTHER photo under an id (a resend is a replay), so no retake once it has it.
    expect(screen.getByRole('button', { name: 'Item 3: photo taken' })).toBeDisabled();
  });

  it('a queued shot can be retaken under the same id', async () => {
    mocks.upload.mockResolvedValueOnce({ urls: [], queued: 1, rejected: [] });
    renderPhotos();
    await shoot('Item 1: add photo');
    expect(screen.getByRole('button', { name: 'Item 1: photo on phone, retake' })).toBeEnabled();
    await shoot('Item 1: photo on phone, retake');
    expect(mocks.discard).toHaveBeenLastCalledWith(actionItemPhotoId(COND, 1));
    expect(mocks.upload).toHaveBeenCalledTimes(2);
  });

  it('starts from the server photos of the bodywork condition (kind OTHER, angle ITEM-<n>)', () => {
    renderPhotos({
      photos: [
        { id: 'p1', kind: 'OTHER', angle: 'ITEM-1', url: '/uploads/i1.jpg' },
        { id: 'p2', kind: 'WALKAROUND', angle: 'FRONT', url: '/uploads/f.jpg' },
        { id: 'p3', kind: 'OTHER', angle: 'ITEM-3', url: '/uploads/i3.jpg' },
      ],
      data: { 'action-items.item1': 'Replace wiper blades' },
    });
    expect(screen.getByRole('button', { name: 'Item 1: photo taken' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Item 3/ })).not.toBeInTheDocument();
  });

  it('fresh pre-open (no server or draft condition yet): tiles work under the id the bodywork card minted', async () => {
    renderPhotos({ conditionId: undefined });
    expect(mocks.scopes).toContain(conditionClientIdScope('7', 'bodywork'));
    expect(screen.queryByText(/bodywork check first/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Item 1: add photo' })).toBeEnabled();
    await shoot('Item 1: add photo');
    expect(mocks.upload).toHaveBeenCalledWith(
      expect.anything(), 'tok',
      { category: 'vehicle-condition', conditionId: MINTED, kind: 'OTHER', angle: 'ITEM-1' },
      { clientPhotoIds: [actionItemPhotoId(MINTED, 1)] },
    );
  });

  it('the server or draft condition id wins over the minted one', async () => {
    renderPhotos();
    await shoot('Item 1: add photo');
    expect(mocks.upload.mock.calls[0][2]).toMatchObject({ conditionId: COND });
  });

  it('once the bodywork is signed, tiles are disabled: photos are taken before signing', () => {
    renderPhotos({ locked: true });
    expect(screen.getByText('Photos are taken before signing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Item 1: no photo' })).toBeDisabled();
  });

  it('read-only (issued): no hint, tiles show what was taken', () => {
    renderPhotos({ readOnly: true, photos: [{ id: 'p1', kind: 'OTHER', angle: 'ITEM-1', url: '/uploads/i1.jpg' }] });
    expect(screen.queryByText(/before signing|bodywork check first/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Item 1: photo taken' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Item 3: no photo' })).toBeDisabled();
  });

  describe('uploading shot holds the bodywork sign', () => {
    function HoldProbe() {
      const g = useConditionGates().get(itemUploadGateKey('7'));
      return <output data-testid="hold">{g ? `${g.ready}|${g.reason}` : 'none'}</output>;
    }
    const withProbe = (over: Partial<Props> = {}) =>
      render(
        <>
          <ActionItemPhotos voucherId="7" conditionId={COND} data={ITEMS} locked={false} readOnly={false} {...over} />
          <HoldProbe />
        </>,
      );

    it('publishes the hold while the live upload is in flight and clears it once it lands', async () => {
      let land: (v: { urls: string[]; queued: number; rejected: unknown[] }) => void = () => undefined;
      mocks.upload.mockImplementationOnce(() => new Promise((r) => { land = r; }));
      withProbe();
      expect(screen.getByTestId('hold')).toHaveTextContent('none');
      await shoot('Item 1: add photo');
      expect(screen.getByTestId('hold')).toHaveTextContent(`false|${ITEM_PHOTO_UPLOADING_REASON}`);
      await act(async () => land({ urls: ['/uploads/i1.jpg'], queued: 0, rejected: [] }));
      expect(screen.getByTestId('hold')).toHaveTextContent('none');
    });

    it('a shot parked in the queue does not hold (the sign waits for it in the queue instead)', async () => {
      mocks.upload.mockResolvedValueOnce({ urls: [], queued: 1, rejected: [] });
      withProbe();
      await shoot('Item 1: add photo');
      expect(screen.getByTestId('hold')).toHaveTextContent('none');
    });

    it('clears the hold on unmount', async () => {
      mocks.upload.mockImplementationOnce(() => new Promise(() => undefined));
      const view = withProbe();
      await shoot('Item 1: add photo');
      expect(screen.getByTestId('hold')).toHaveTextContent('false|');
      view.rerender(<HoldProbe />);
      expect(screen.getByTestId('hold')).toHaveTextContent('none');
    });
  });
});
