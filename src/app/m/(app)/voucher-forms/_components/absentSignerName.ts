/** Longest printed name the sign endpoint accepts. */
const MAX_NAME_LENGTH = 200;
const PREFIX = 'Customer not present — signed by ';

/** Printed name when the CCR signs for an absent customer; the CCR part is cut first, never the prefix. */
export function absentSignerName(ccrName: string): string {
  return `${PREFIX}${ccrName.trim()}`.slice(0, MAX_NAME_LENGTH).trimEnd();
}
