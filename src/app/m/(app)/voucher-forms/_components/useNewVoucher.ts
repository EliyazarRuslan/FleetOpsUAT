'use client';

import { useState } from 'react';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { DetailingCard } from '@/lib/mobile/types';
import { lookupTemplate } from '@/lib/vehicleVouchers/catalog';
import { templateIdFor, vehicleClassOf, voucherTypeFor, type VoucherFamily } from '@/lib/vehicleVouchers/families';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import { isValidVehiclePlate, normalizeVehiclePlate } from '@/lib/vehiclePlate';
import { cardForCarComingBack } from '@/app/m/(app)/assignments/detailing/_components/condition/legStart';
import type { VehicleClass, VehicleVoucherForm, VoucherTypeId } from '@/lib/vehicleVouchers/types';
import { buildInitialFormData } from './formHelpers';

const isRentalFamily = (family: VoucherFamily): boolean => family.id === 'rental-st' || family.id === 'rental-lt';

/** The class question is open: the job picked (null = no job) could not tell Passenger from Commercial. */
export interface ClassQuestion {
  card: DetailingCard | null;
}

export interface NewVoucherFlow {
  /** The form picked; its job sheet is open while `question` is null. */
  family: VoucherFamily | null;
  question: ClassQuestion | null;
  /** A rental is picked but Open or Close is not answered yet. */
  askingLeg: boolean;
  creating: boolean;
  error: string;
  pickFamily: (family: VoucherFamily) => void;
  /** Open needs nothing; Close needs the plate of the car coming back (ignored unless it is a whole plate). */
  pickLeg: (leg: RentalLeg, plate?: string) => void;
  pickJob: (card: DetailingCard | null) => void;
  pickClass: (vehicleClass: VehicleClass) => void;
  /** Back to the three forms — closes the job sheet or the question (ignored while creating). */
  reset: () => void;
}

/**
 * New voucher: form → job → (Passenger / Commercial only when the job's
 * vehicle cannot tell) → create. A rental asks Open or Close first (a Close
 * also asks the plate of the car coming back, which the job does not name). The created voucher gets one of the six
 * template ids (or the pre-open check's own); nothing is guessed.
 */
export function useNewVoucher(ccrName: string, onCreated: (voucherId: number) => void): NewVoucherFlow {
  const [family, setFamily] = useState<VoucherFamily | null>(null);
  const [leg, setLeg] = useState<RentalLeg | null>(null);
  const [plate, setPlate] = useState('');
  const [question, setQuestion] = useState<ClassQuestion | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  async function create(typeId: VoucherTypeId, jobCard: DetailingCard | null) {
    // A Close is about the car typed, not the job's car going out.
    const card = jobCard && leg === 'close' ? cardForCarComingBack(jobCard, plate) : jobCard;
    const template = lookupTemplate(typeId);
    if (!template) return;
    setError('');
    setCreating(true);
    try {
      // The create schema takes these as optional, not nullable — a manual
      // voucher omits them rather than sending null.
      const form = await mobileApi.post<VehicleVoucherForm>('/api/mobile/voucher-forms', {
        voucherType: template.id,
        ...(card?.id ? { jobId: card.id } : {}),
        ...(leg === 'close' ? { vehicleNumber: plate } : card?.vehicleNumber ? { vehicleNumber: card.vehicleNumber } : {}),
        ...(card?.company ? { company: card.company } : {}),
        formData: buildInitialFormData(template, card, ccrName),
      });
      onCreated(form.id);
    } catch (err) {
      if (!(err instanceof MobileApiError)) {
        console.error(`[voucher-forms] create failed (${template.id}, job ${card?.id ?? 'none'})`, err);
      }
      setError(err instanceof MobileApiError ? err.message : 'Could not start the voucher. Try again.');
      setCreating(false);
    }
  }

  function pickJob(card: DetailingCard | null) {
    if (!family) return;
    // A form with one template (pre-open) never asks Passenger or Commercial.
    const typeId = templateIdFor(family.id, vehicleClassOf(card?.vehicleType), leg ?? undefined);
    // A Close's car is the typed one: its class is asked, never read off the job's car.
    if (typeId && leg === 'close') {
      setError('');
      setQuestion({ card });
      return;
    }
    if (typeId) {
      void create(typeId, card);
      return;
    }
    setError('');
    setQuestion({ card });
  }

  function pickFamily(next: VoucherFamily) {
    setLeg(null);
    setPlate('');
    setFamily(next);
  }

  function pickLeg(next: RentalLeg, typed = '') {
    const compact = normalizeVehiclePlate(typed);
    if (next === 'close' && !isValidVehiclePlate(compact)) return;
    setPlate(next === 'close' ? compact : '');
    setLeg(next);
  }

  function reset() {
    if (creating) return;
    setFamily(null);
    setLeg(null);
    setPlate('');
    setQuestion(null);
    setError('');
  }

  return {
    family,
    question,
    askingLeg: family !== null && isRentalFamily(family) && leg === null,
    creating,
    error,
    pickFamily,
    pickLeg,
    pickJob,
    pickClass: (vehicleClass) => {
      if (family && question) void create(voucherTypeFor(family.id, vehicleClass, leg ?? undefined), question.card);
    },
    reset,
  };
}
