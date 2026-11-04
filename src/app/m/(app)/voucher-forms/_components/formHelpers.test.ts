import { describe, expect, it } from 'vitest';
import type { DetailingCard } from '@/lib/mobile/types';
import { PREOPEN_TEMPLATE } from '@/lib/vehicleVouchers/preopenTemplate';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { buildInitialFormData, findVoucherTemplate } from './formHelpers';

describe('findVoucherTemplate', () => {
  it('resolves the pre-open template whatever the flags say (existing records keep rendering)', () => {
    expect(findVoucherTemplate('pre-open-check')).toBe(PREOPEN_TEMPLATE);
  });

  it('still resolves registry templates and reports an unknown id as null', () => {
    expect(findVoucherTemplate('swop-commercial')?.id).toBe('swop-commercial');
    expect(findVoucherTemplate('nope' as VoucherTypeId)).toBeNull();
  });
});

const card = {
  vehicleNumber: 'SNB4821K',
  vehicleModel: 'Toyota Hiace',
  replacementVehicle: 'GBL1234A',
  replacementVehicleModel: 'Nissan NV200',
  company: 'Acme Pte Ltd',
  detailNo: 'D-1',
} as unknown as DetailingCard;

describe('buildInitialFormData', () => {
  it('SWOP: the replacement section prefills the replacement vehicle, not the customer one', () => {
    const data = buildInitialFormData(getVoucherTemplate('swop-commercial'), card, 'Ahmad');
    expect(data['customer-vehicle.regNo']).toBe('SNB4821K');
    expect(data['customer-vehicle.model']).toBe('Toyota Hiace');
    expect(data['replacement-vehicle.regNo']).toBe('GBL1234A');
    expect(data['replacement-vehicle.model']).toBe('Nissan NV200');
  });

  it('SWOP: no replacement on the card leaves the replacement plate blank', () => {
    const data = buildInitialFormData(
      getVoucherTemplate('swop-passenger'),
      { ...card, replacementVehicle: null, replacementVehicleModel: null },
      'Ahmad',
    );
    expect(data['replacement-vehicle.regNo']).toBeUndefined();
    expect(data['replacement-vehicle.model']).toBeUndefined();
  });

  it('rental sections prefill the job vehicle', () => {
    const data = buildInitialFormData(getVoucherTemplate('ccr-st-rental-commercial'), card, 'Ahmad');
    const plates = Object.entries(data).filter(([, v]) => v === 'SNB4821K').map(([k]) => k);
    expect(plates.length).toBeGreaterThan(0);
    expect(Object.values(data)).not.toContain('GBL1234A');
  });

  it('manual voucher (no card) still fills CCR name', () => {
    const data = buildInitialFormData(getVoucherTemplate('swop-commercial'), null, 'Ahmad');
    expect(data['customer-vehicle.checkInBy']).toBe('Ahmad');
    expect(data['replacement-vehicle.regNo']).toBeUndefined();
  });
});
