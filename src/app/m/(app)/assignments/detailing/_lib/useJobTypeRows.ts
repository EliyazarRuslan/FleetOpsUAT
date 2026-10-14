'use client';

import type { Dispatch, SetStateAction } from 'react';
import { JOB_TYPE_OPTIONS } from '../_components/constants';
import type { FormState } from '../_components/types';
import { canAddJobTypeRow } from './detailingFormFlags';

/** Job-type select rows (legacy jobs without workshop pairs). */
export function useJobTypeRows(
  purposeOfDetail: readonly string[],
  setForm: Dispatch<SetStateAction<FormState>>,
) {
  function setJobTypeAt(index: number, value: string) {
    setForm((prev) => ({
      ...prev,
      purposeOfDetail: prev.purposeOfDetail.map((v, i) => (i === index ? value : v)),
    }));
  }

  function addJobTypeRow() {
    setForm((prev) => ({ ...prev, purposeOfDetail: [...prev.purposeOfDetail, ''] }));
  }

  function removeJobTypeRow(index: number) {
    setForm((prev) => {
      const next = prev.purposeOfDetail.filter((_, i) => i !== index);
      return { ...prev, purposeOfDetail: next.length > 0 ? next : [''] };
    });
  }

  /**
   * Options for a given row — already-chosen values in OTHER rows are
   * filtered out so duplicates can't be selected. A legacy/free-form value
   * not present in JOB_TYPE_OPTIONS is kept so hydrated rows still display.
   */
  function jobTypeOptionsFor(index: number): typeof JOB_TYPE_OPTIONS {
    const chosenElsewhere = new Set(purposeOfDetail.filter((v, i) => i !== index && v));
    const options = JOB_TYPE_OPTIONS.filter((opt) => !chosenElsewhere.has(opt.value));
    const current = purposeOfDetail[index];
    if (current && !options.some((opt) => opt.value === current)) {
      return [{ label: current, value: current }, ...options];
    }
    return options;
  }

  return {
    setJobTypeAt,
    addJobTypeRow,
    removeJobTypeRow,
    jobTypeOptionsFor,
    canAddJobType: canAddJobTypeRow([...purposeOfDetail]),
  };
}
