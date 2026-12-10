// One rental leg's block on the job page (2026-12-10 split): which car it is
// about, and what holds its first voucher back. Pure, client-safe — the Open
// link is the server's answer (type only).
import type { DetailingCard } from '@/lib/mobile/types';
import type { RentalFamilyId } from '@/lib/vehicleVouchers/families';
import type { RentalLeg } from '@/lib/vehicleVouchers/rentalLegs';
import { openVoucherUnsignedMessage } from '@/lib/vehicleVouchers/retired';
import type { OpenLink } from '@/server/rentalVouchers/openLink';

/** A plate as the registers store it: no spaces, upper case (the server compares the same shape). */
export function compactPlate(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, '').toUpperCase();
}

/**
 * The card as the Close of an Open-Close trip sees it: the car coming back
 * (`plate`, typed by the CCR) — not the job's car going out, whose model and
 * type say nothing about it. A new object; the card is untouched.
 */
export function cardForCarComingBack(card: DetailingCard, plate: string): DetailingCard {
  return { ...card, vehicleNumber: plate || null, vehicleModel: null, vehicleType: null };
}

const LEG_TITLE: Readonly<Record<RentalLeg, string>> = { open: 'Open rental', close: 'Close rental' };

export function legTitle(leg: RentalLeg): string {
  return LEG_TITLE[leg];
}

export interface LegStart {
  /** Why no voucher can be started yet: the car coming back is not typed, or its Open is unsigned. */
  hold: { kind: 'plate' } | { kind: 'refused'; message: string } | null;
  /** A Close following a signed Open takes its term — Short- or Long-term is not asked. */
  term: RentalFamilyId | null;
}

const FREE: LegStart = { hold: null, term: null };

/**
 * Before a leg's first voucher. An Open asks its term as before. A Close reads
 * the Open voucher of its car (`link`, for `plate`): unsigned refuses, signed
 * gives the term, none asks. `plateNeeded`: an Open-Close trip, whose Close car
 * the CCR types — until then the link (read for the job's car) means nothing.
 */
export function legStartOf(leg: RentalLeg | undefined, link: OpenLink | null, plate: string, plateNeeded: boolean): LegStart {
  if (leg !== 'close') return FREE;
  if (plateNeeded && !plate) return { hold: { kind: 'plate' }, term: null };
  if (link?.kind === 'unsigned') return { hold: { kind: 'refused', message: openVoucherUnsignedMessage(link.voucherNo, plate) }, term: null };
  if (link?.kind === 'signed') return { hold: null, term: link.term === 'lt' ? 'rental-lt' : 'rental-st' };
  return FREE;
}
