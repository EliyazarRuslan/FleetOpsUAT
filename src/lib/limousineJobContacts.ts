export const LIMOUSINE_JOB_CONTACT_TYPES = ['BOOKED_BY', 'PASSENGER'] as const;
export type LimousineJobContactType = (typeof LIMOUSINE_JOB_CONTACT_TYPES)[number];

export interface LimousineJobContact {
  id: string;
  contactType: LimousineJobContactType;
  fullName: string;
  phone: string | null;
  email: string | null;
}

export function isLimousineJobContact(value: unknown): value is LimousineJobContact {
  if (!value || typeof value !== 'object') return false;
  const contact = value as Record<string, unknown>;
  return typeof contact.id === 'string'
    && (contact.contactType === 'BOOKED_BY' || contact.contactType === 'PASSENGER')
    && typeof contact.fullName === 'string'
    && (typeof contact.phone === 'string' || contact.phone === null)
    && (typeof contact.email === 'string' || contact.email === null);
}

export function normalizeJobContactName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-SG');
}
