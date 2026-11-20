/**
 * Server answers for vouchers saved on a removed form and for the
 * vehicle-condition requirement (spec 2026-11-16 §1). An old-form voucher is
 * read-only: it can be fetched and its stored PDF served, but every write
 * (save, sign, issue, send, condition save) answers 409 FORM_RETIRED.
 */
import { NextResponse } from 'next/server';
import {
  CONDITION_REQUIRED_CODE,
  CONDITION_REQUIRED_MESSAGE,
  FORM_RETIRED_CODE,
  FORM_RETIRED_MESSAGE,
} from '@/lib/vehicleVouchers/retired';

export function formRetiredResponse(): NextResponse {
  return NextResponse.json(
    { success: false, error: FORM_RETIRED_MESSAGE, code: FORM_RETIRED_CODE },
    { status: 409 },
  );
}

export function conditionRequiredResponse(): NextResponse {
  return NextResponse.json(
    { success: false, error: CONDITION_REQUIRED_MESSAGE, code: CONDITION_REQUIRED_CODE },
    { status: 409 },
  );
}
