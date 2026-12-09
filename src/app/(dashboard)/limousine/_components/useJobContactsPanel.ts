'use client';

import { useState, type FocusEvent, type RefObject } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { LimousineJobContact, LimousineJobContactType } from '@/lib/limousineJobContacts';
import {
  CONTACT_FIELDS, contactTypeOfField, detailsFromContact, typedContact,
  type AccountParts, type JobDetailField,
} from '../_lib/newJobAccountDraft';
import { useAnchoredPopover } from './useAnchoredPopover';
import type { AccountPartsUpdate } from './useAccountParts';
import { useJobContactSearch, writeJobContact } from './useJobContacts';

type PerType<T> = Partial<Record<LimousineJobContactType, T>>;

/**
 * Booked By / Passenger: search the selected account's saved contacts as a name
 * is typed, fill the fields from one, and save a new or edited contact back.
 */
export function useJobContactsPanel(parts: AccountParts, update: AccountPartsUpdate, sectionRef: RefObject<HTMLElement | null>) {
  const queryClient = useQueryClient();
  const account = parts.selectedAccount;
  const [activeType, setActiveType] = useState<LimousineJobContactType | null>(null);
  const [searchText, setSearchText] = useState('');
  const [selected, setSelected] = useState<PerType<LimousineJobContact>>({});
  const [saveAsNew, setSaveAsNew] = useState<PerType<boolean>>({});
  const [savingType, setSavingType] = useState<LimousineJobContactType | null>(null);
  const [savedType, setSavedType] = useState<LimousineJobContactType | null>(null);
  const [error, setError] = useState<{ type: LimousineJobContactType; message: string } | null>(null);
  const searches = {
    BOOKED_BY: useJobContactSearch(account?.id ?? null, 'BOOKED_BY', activeType === 'BOOKED_BY', searchText),
    PASSENGER: useJobContactSearch(account?.id ?? null, 'PASSENGER', activeType === 'PASSENGER', searchText),
  };
  const position = useAnchoredPopover(sectionRef, activeType ? `lj-new-job-${CONTACT_FIELDS[activeType].name}` : null);

  function choose(type: LimousineJobContactType, contact: LimousineJobContact) {
    setSavedType(null);
    setSaveAsNew((current) => ({ ...current, [type]: false }));
    setSelected((current) => ({ ...current, [type]: contact }));
    update((current) => ({ jobDetails: { ...current.jobDetails, ...detailsFromContact(type, contact) } }));
    setActiveType(null);
    setSearchText('');
    setError(null);
  }

  /** Write the typed contact (new, or over the picked one), then fill the fields from what was stored. */
  async function write(type: LimousineJobContactType, existing?: LimousineJobContact) {
    if (!account) return;
    const typed = typedContact(parts.jobDetails, type);
    if (existing ? !typed.fullName : !(typed.fullName && typed.phone && typed.email)) return;
    setSavingType(type);
    setError(null);
    try {
      const stored = await writeJobContact(account.id, type, typed, existing?.id);
      void queryClient.invalidateQueries({ queryKey: ['limousine-job-contacts', account.id, type] })
        .catch((e: unknown) => console.error(`[limousine job contacts] refresh after ${existing ? 'update' : 'save'} failed:`, e));
      choose(type, stored);
      if (!existing) setSavedType(type);
    } catch (e) {
      setError({ type, message: e instanceof Error ? e.message : existing ? 'Unable to update contact' : 'Unable to save contact' });
    } finally {
      setSavingType(null);
    }
  }

  return {
    activeType,
    selected,
    saveAsNew,
    savingType,
    savedType,
    error,
    searches,
    position,
    choose,
    /** Another account (or none): its contacts are not these. */
    reset() {
      setActiveType(null);
      setSelected({});
      setSaveAsNew({});
      setError(null);
    },
    close: () => setActiveType(null),
    save: (type: LimousineJobContactType) => write(type),
    updateSaved(type: LimousineJobContactType) {
      const existing = selected[type];
      return existing ? write(type, existing) : Promise.resolve();
    },
    chooseSaveAsNew(type: LimousineJobContactType) {
      setSelected((current) => {
        const remaining = { ...current };
        delete remaining[type];
        return remaining;
      });
      setSaveAsNew((current) => ({ ...current, [type]: true }));
      setActiveType(type);
      setSearchText(parts.jobDetails[CONTACT_FIELDS[type].name]);
      setError(null);
    },
    focusField(key: JobDetailField) {
      const type = contactTypeOfField(key);
      if (!type) return;
      setActiveType(type);
      setSearchText(parts.jobDetails[CONTACT_FIELDS[type].name]);
    },
    /** Leaving a name field closes its list a moment later — unless focus stayed in that contact's fields. */
    blurName(type: LimousineJobContactType, event: FocusEvent<HTMLInputElement>) {
      const relatedId = event.relatedTarget instanceof HTMLElement ? event.relatedTarget.id : '';
      setTimeout(() => {
        const prefix = `lj-new-job-${type === 'BOOKED_BY' ? 'bookedBy' : 'passenger'}`;
        const focusedId = relatedId || (document.activeElement as HTMLElement | null)?.id || '';
        if (!focusedId.startsWith(prefix)) setActiveType((current) => (current === type ? null : current));
      }, 150);
    },
    changeField(key: JobDetailField, value: string) {
      update((current) => ({ jobDetails: { ...current.jobDetails, [key]: value } }));
      const type = contactTypeOfField(key);
      if (!type) return;
      if (CONTACT_FIELDS[type].name === key) {
        setSavedType(null);
        setActiveType(type);
        setSearchText(value);
        setError(null);
      } else {
        setSavedType((current) => (current === type ? null : current));
      }
    },
  };
}

export type JobContactsPanel = ReturnType<typeof useJobContactsPanel>;
