/** Limousine page notification: Master contracts ending within two weeks. */

/** Ending "in under 2 weeks": the last valid day is within the next 14 days (today included). */
export const CONTRACT_NOTICE_DAYS = 14;

export interface EndingContract {
  periodId: string;
  accountId: string;
  /** Account code, else the company / person name. */
  accountName: string;
  /** YYYY-MM-DD */
  from: string;
  to: string;
  /** Valid days left, today included: ends today = 1. */
  daysLeft: number;
}

const dayNumber = (ymd: string) => Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)) - 1, Number(ymd.slice(8, 10))) / 86_400_000;

/** Valid days left from `today` to the contract's last day, inclusive. */
export const contractDaysLeft = (to: string, today: string) => dayNumber(to) - dayNumber(today) + 1;

export const daysLeftText = (n: number) => (n === 1 ? 'Last day today' : `${n} days left`);
