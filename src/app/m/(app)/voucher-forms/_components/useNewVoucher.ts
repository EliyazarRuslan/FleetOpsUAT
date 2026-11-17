'use client';

import { useState } from 'react';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import type { DetailingCard } from '@/lib/mobile/types';
import { vehicleClassOf, voucherTypeFor, type VoucherFamily } from '@/lib/vehicleVouchers/families';
import { getVoucherTemplate } from '@/lib/vehicleVouchers/registry';
import type { VehicleClass, VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import { buildInitialFormData } from './formHelpers';

/** The class question is open: the job picked (null = no job) could not tell Passenger from Commercial. */
export interface ClassQuestion {
  card: DetailingCard | null;
}

export interface NewVoucherFlow {
  /** The form picked; its job sheet is open while `question` is null. */
  family: VoucherFamily | null;
  question: ClassQuestion | null;
  creating: boolean;
  error: string;
  pickFamily: (family: VoucherFamily) => void;
  pickJob: (card: DetailingCard | null) => void;
  pickClass: (vehicleClass: VehicleClass) => void;
  /** Back to the three forms — closes the job sheet or the question (ignored while creating). */
  reset: () => void;
}

/**
 * New voucher: form → job → (Passenger / Commercial only when the job's
 * vehicle cannot tell) → create. The created voucher gets one of the six
 * template ids; nothing is guessed.
 */
export function useNewVoucher(ccrName: string, onCreated: (voucherId: number) => void): NewVoucherFlow {
  const [family, setFamily] = useState<VoucherFamily | null>(null);
  const [question, setQuestion] = useState<ClassQuestion | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  async function create(vehicleClass: VehicleClass, card: DetailingCard | null) {
    if (!family) return;
    const template = getVoucherTemplate(voucherTypeFor(family.id, vehicleClass));
    setError('');
    setCreating(true);
    try {
      // The create schema takes these as optional, not nullable — a manual
      // voucher omits them rather than sending null.
      const form = await mobileApi.post<VehicleVoucherForm>('/api/mobile/voucher-forms', {
        voucherType: template.id,
        ...(card?.id ? { jobId: card.id } : {}),
        ...(card?.vehicleNumber ? { vehicleNumber: card.vehicleNumber } : {}),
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
    const vehicleClass = vehicleClassOf(card?.vehicleType);
    if (vehicleClass) {
      void create(vehicleClass, card);
      return;
    }
    setError('');
    setQuestion({ card });
  }

  function reset() {
    if (creating) return;
    setFamily(null);
    setQuestion(null);
    setError('');
  }

  return {
    family,
    question,
    creating,
    error,
    pickFamily: setFamily,
    pickJob,
    pickClass: (vehicleClass) => {
      if (question) void create(vehicleClass, question.card);
    },
    reset,
  };
}
