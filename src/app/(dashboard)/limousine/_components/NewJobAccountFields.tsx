'use client';

import { createPortal } from 'react-dom';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useDebounced } from '@/hooks/useDebounced';
import { isLimousineJobContact, type LimousineJobContact, type LimousineJobContactType } from '@/lib/limousineJobContacts';
import { accountDisplayName, type CustomerAccount } from './CustomerAccountField';
import OptionPickerField from './OptionPickerField';
import { SubconPicker, SUBCONS_QUERY_KEY } from './SubconRatesTab';
import { sameSubconName, type LimousineSubcon } from '@/lib/limousineSubconRates';
import { vehicleTypeOfCar, type NewJobAccount, type SavedJobAccountFields } from '../_lib/newJob';

interface AccountContact {
  prefix: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
}

interface AccountMatch extends CustomerAccount {
  account_code?: string | null;
  persons_in_charge?: AccountContact[];
}

interface AccountSearchResponse {
  success: boolean;
  data: AccountMatch[];
}

interface JobContactSearchResponse {
  success: boolean;
  data: LimousineJobContact[];
  exactMatch?: boolean;
}

interface AccountSuggestion {
  account: AccountMatch;
  contact: AccountContact;
  index: number;
}

interface SuggestionPosition {
  left: number;
  top: number;
  width: number;
}

type SearchField = 'account' | 'billing' | 'company';
type AssignmentType = 'IN_HOUSE' | 'FARM_OUT';
type JobDetailField =
  | 'bookedByName'
  | 'bookedByPhone'
  | 'bookedByEmail'
  | 'passengerName'
  | 'passengerPhone'
  | 'passengerEmail'
  | 'poClientRef';

const JOB_DETAIL_FIELDS: { key: JobDetailField; label: string; type?: 'tel' | 'email' }[] = [
  { key: 'bookedByName', label: 'Name' },
  { key: 'bookedByPhone', label: 'Phone No.', type: 'tel' },
  { key: 'bookedByEmail', label: 'Email', type: 'email' },
  { key: 'passengerName', label: 'Name' },
  { key: 'passengerPhone', label: 'Phone No.', type: 'tel' },
  { key: 'passengerEmail', label: 'Email', type: 'email' },
  { key: 'poClientRef', label: 'PO/Client Ref' },
];

const BOOKED_BY_FIELDS = JOB_DETAIL_FIELDS.slice(0, 3);
const PASSENGER_FIELDS = JOB_DETAIL_FIELDS.slice(3, 6);
const CLIENT_REF_FIELD = JOB_DETAIL_FIELDS[6];
const CONTACT_FIELDS: Record<LimousineJobContactType, {
  name: JobDetailField;
  phone: JobDetailField;
  email: JobDetailField;
}> = {
  BOOKED_BY: { name: 'bookedByName', phone: 'bookedByPhone', email: 'bookedByEmail' },
  PASSENGER: { name: 'passengerName', phone: 'passengerPhone', email: 'passengerEmail' },
};

/** Edit Details: the saved job's account (null if it no longer exists) and fields. */
export interface NewJobAccountInitial {
  account: AccountMatch | null;
  fields: SavedJobAccountFields;
}

interface NewJobAccountFieldsProps {
  preJobCharges?: ReactNode;
  /** Farm-Out: the subcon price comparison, shown under Farm-Out Details. Picking
   *  a subcon there sets the Sub-Con field. */
  farmOutQuotes?: (pick: (subcon: LimousineSubcon) => void, selectedId: string | null) => ReactNode;
  /** Rendered under PO/Client Ref (job attachments). */
  attachments?: ReactNode;
  /** Start from a saved job (Edit Details) instead of blank. */
  initial?: NewJobAccountInitial;
  /** Every change to the account, contacts and assignment, for Create job. */
  onChange?: (draft: NewJobAccount) => void;
}

function contactName(contact: AccountContact): string {
  return [contact.prefix, contact.first_name, contact.last_name].filter(Boolean).join(' ');
}

function contactsFor(account: AccountMatch): AccountContact[] {
  return account.persons_in_charge?.length
    ? account.persons_in_charge
    : [{ prefix: account.prefix, first_name: account.first_name, last_name: account.last_name, email: account.account_email, phone: account.cellular_phone ?? '' }];
}

function accountCode(account: AccountMatch): string {
  return account.account_code || account.company_name;
}

export default function NewJobAccountFields({ preJobCharges, farmOutQuotes, attachments, initial, onChange }: NewJobAccountFieldsProps) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<SearchField, string>>(() => {
    const account = initial?.account;
    const contact = account ? contactsFor(account)[0] : undefined;
    return {
      account: account ? accountCode(account) : '',
      billing: contact ? contactName(contact) : '',
      company: account?.company_name ?? '',
    };
  });
  const [jobDetails, setJobDetails] = useState<Record<JobDetailField, string>>(() => {
    const f = initial?.fields;
    return {
      bookedByName: f?.bookedBy.name ?? '',
      bookedByPhone: f?.bookedBy.phone ?? '',
      bookedByEmail: f?.bookedBy.email ?? '',
      passengerName: f?.passenger.name ?? '',
      passengerPhone: f?.passenger.phone ?? '',
      passengerEmail: f?.passenger.email ?? '',
      poClientRef: f?.poClientRef ?? '',
    };
  });
  const [activeContactType, setActiveContactType] = useState<LimousineJobContactType | null>(null);
  const [contactSearchText, setContactSearchText] = useState('');
  const [selectedJobContacts, setSelectedJobContacts] = useState<Partial<Record<LimousineJobContactType, LimousineJobContact>>>({});
  const [saveAsNewContactTypes, setSaveAsNewContactTypes] = useState<Partial<Record<LimousineJobContactType, boolean>>>({});
  const [savingContactType, setSavingContactType] = useState<LimousineJobContactType | null>(null);
  const [savedContactType, setSavedContactType] = useState<LimousineJobContactType | null>(null);
  const [contactError, setContactError] = useState<{ type: LimousineJobContactType; message: string } | null>(null);
  const [assignmentType, setAssignmentType] = useState<AssignmentType>(initial?.fields.assignmentType ?? 'IN_HOUSE');
  const [assignmentDetails, setAssignmentDetails] = useState(() => {
    const f = initial?.fields;
    const farmOut = f?.assignmentType === 'FARM_OUT';
    return {
      driver: f?.driver ?? '',
      car: f?.car ?? '',
      startMileage: f?.startMileage ?? '',
      endMileage: f?.endMileage ?? '',
      model: farmOut ? '' : f?.vehicleType ?? '',
      carType: farmOut ? f?.vehicleType ?? '' : '',
    };
  });
  // A saved Farm-Out source starts by name; it links to its Subcon Rates entry once the list loads.
  const [subcon, setSubcon] = useState<LimousineSubcon | null>(() => (initial?.fields.subconName ? { id: '', name: initial.fields.subconName } : null));
  const savedSubcons = useQuery<{ success: boolean; data: LimousineSubcon[] }>({
    queryKey: SUBCONS_QUERY_KEY,
    queryFn: async () => {
      const response = await fetch('/api/limousine/subcons');
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.success) throw new Error(result.error || 'Unable to load subcons');
      return result;
    },
    enabled: Boolean(subcon && !subcon.id),
  });
  const linkedSubcon = subcon && !subcon.id
    ? savedSubcons.data?.data?.find((row) => sameSubconName(row.name, subcon.name)) ?? subcon
    : subcon;
  const [selectedAccount, setSelectedAccount] = useState<AccountMatch | null>(initial?.account ?? null);
  const [activeField, setActiveField] = useState<SearchField | null>(null);
  const [searchText, setSearchText] = useState('');
  const [suggestionPosition, setSuggestionPosition] = useState<SuggestionPosition | null>(null);
  const [contactSuggestionPosition, setContactSuggestionPosition] = useState<SuggestionPosition | null>(null);
  const accountSectionRef = useRef<HTMLElement>(null);
  const term = useDebounced(searchText.trim());
  const bookedByContactTerm = useDebounced(activeContactType === 'BOOKED_BY' ? contactSearchText.trim() : '');
  const passengerContactTerm = useDebounced(activeContactType === 'PASSENGER' ? contactSearchText.trim() : '');

  const search = useQuery<AccountSearchResponse>({
    queryKey: ['limousine-new-job-account-search', term],
    queryFn: async () => {
      const response = await fetch(`/api/limousine/accounts?q=${encodeURIComponent(term)}`);
      if (!response.ok) throw new Error('Unable to search accounts');
      return response.json();
    },
    enabled: activeField !== null && term.length >= 2,
  });

  const bookedByContacts = useQuery<JobContactSearchResponse>({
    queryKey: ['limousine-job-contacts', selectedAccount?.id, 'BOOKED_BY', bookedByContactTerm],
    queryFn: async () => {
      if (!selectedAccount) throw new Error('Select an account to search its contacts');
      const response = await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount.id)}/contacts?type=BOOKED_BY&q=${encodeURIComponent(bookedByContactTerm)}`);
      const result: { success?: unknown; error?: unknown; data?: unknown; exactMatch?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !Array.isArray(result.data)) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Unable to search Booked By contacts');
      }
      const contacts = result.data.filter(isLimousineJobContact);
      if (contacts.length !== result.data.length) throw new Error('Invalid saved contact response');
      return { success: true, data: contacts, exactMatch: result.exactMatch === true };
    },
    enabled: Boolean(selectedAccount && activeContactType === 'BOOKED_BY' && (!bookedByContactTerm || bookedByContactTerm.length >= 2)),
    staleTime: 30_000,
    retry: false,
  });
  const passengerContacts = useQuery<JobContactSearchResponse>({
    queryKey: ['limousine-job-contacts', selectedAccount?.id, 'PASSENGER', passengerContactTerm],
    queryFn: async () => {
      if (!selectedAccount) throw new Error('Select an account to search its contacts');
      const response = await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount.id)}/contacts?type=PASSENGER&q=${encodeURIComponent(passengerContactTerm)}`);
      const result: { success?: unknown; error?: unknown; data?: unknown; exactMatch?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !Array.isArray(result.data)) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Unable to search Passenger contacts');
      }
      const contacts = result.data.filter(isLimousineJobContact);
      if (contacts.length !== result.data.length) throw new Error('Invalid saved contact response');
      return { success: true, data: contacts, exactMatch: result.exactMatch === true };
    },
    enabled: Boolean(selectedAccount && activeContactType === 'PASSENGER' && (!passengerContactTerm || passengerContactTerm.length >= 2)),
    staleTime: 30_000,
    retry: false,
  });

  function chooseAccount(account: AccountMatch, preferredContact?: AccountContact) {
    const contacts = contactsFor(account);
    const billingContact = preferredContact ?? contacts[0];
    setSelectedAccount(account);
    setActiveContactType(null);
    setSelectedJobContacts({});
    setSaveAsNewContactTypes({});
    setContactError(null);
    setJobDetails((current) => ({
      ...current,
      bookedByName: '',
      bookedByPhone: '',
      bookedByEmail: '',
      passengerName: '',
      passengerPhone: '',
      passengerEmail: '',
    }));
    setValues({
      account: accountCode(account),
      billing: billingContact ? contactName(billingContact) : '',
      company: account.company_name,
    });
    setActiveField(null);
    setSearchText('');
  }

  function updateField(field: SearchField, value: string) {
    setValues({ account: '', billing: '', company: '', [field]: value });
    setSelectedAccount(null);
    setActiveContactType(null);
    setSelectedJobContacts({});
    setSaveAsNewContactTypes({});
    setContactError(null);
    setJobDetails((current) => ({
      ...current,
      bookedByName: '',
      bookedByPhone: '',
      bookedByEmail: '',
      passengerName: '',
      passengerPhone: '',
      passengerEmail: '',
    }));
    setActiveField(field);
    setSearchText(value);
  }

  // Report the draft up to the page (Create job + the cost estimate).
  useEffect(() => {
    onChange?.({
      account: selectedAccount ? { id: selectedAccount.id, name: accountDisplayName(selectedAccount) } : null,
      bookedBy: { name: jobDetails.bookedByName, phone: jobDetails.bookedByPhone, email: jobDetails.bookedByEmail },
      passenger: { name: jobDetails.passengerName, phone: jobDetails.passengerPhone, email: jobDetails.passengerEmail },
      poClientRef: jobDetails.poClientRef,
      assignmentType,
      driver: assignmentDetails.driver,
      car: assignmentDetails.car,
      startMileage: assignmentDetails.startMileage,
      endMileage: assignmentDetails.endMileage,
      subcon: linkedSubcon ? { id: linkedSubcon.id, name: linkedSubcon.name } : null,
      vehicleType: assignmentType === 'IN_HOUSE' ? assignmentDetails.model : assignmentDetails.carType,
    });
  }, [onChange, selectedAccount, jobDetails, assignmentType, assignmentDetails, linkedSubcon]);

  const matches = search.data?.data ?? [];
  const selectedContacts = selectedAccount ? contactsFor(selectedAccount) : [];
  const billingMatches = activeField === 'billing' && selectedAccount
    ? selectedContacts.filter((contact) =>
      `${contactName(contact)} ${contact.email} ${contact.phone}`.toLocaleLowerCase().includes(searchText.toLocaleLowerCase()),
    )
    : [];
  const showResults = activeField !== null && term.length >= 2 && search.isSuccess && !search.isFetching;

  function chooseJobContact(type: LimousineJobContactType, contact: LimousineJobContact) {
    const fields = CONTACT_FIELDS[type];
    setSavedContactType(null);
    setSaveAsNewContactTypes((current) => ({ ...current, [type]: false }));
    setSelectedJobContacts((current) => ({ ...current, [type]: contact }));
    setJobDetails((current) => ({
      ...current,
      [fields.name]: contact.fullName,
      [fields.phone]: contact.phone ?? '',
      [fields.email]: contact.email ?? '',
    }));
    setActiveContactType(null);
    setContactSearchText('');
    setContactError(null);
  }

  function chooseSaveAsNewContact(type: LimousineJobContactType) {
    const fields = CONTACT_FIELDS[type];
    setSelectedJobContacts((current) => {
      const remaining = { ...current };
      delete remaining[type];
      return remaining;
    });
    setSaveAsNewContactTypes((current) => ({ ...current, [type]: true }));
    setActiveContactType(type);
    setContactSearchText(jobDetails[fields.name]);
    setContactError(null);
  }

  function contactDetailsChanged(type: LimousineJobContactType, contact: LimousineJobContact): boolean {
    const fields = CONTACT_FIELDS[type];
    return jobDetails[fields.name].trim().replace(/\s+/g, ' ') !== contact.fullName
      || jobDetails[fields.phone].trim() !== (contact.phone ?? '')
      || jobDetails[fields.email].trim() !== (contact.email ?? '');
  }

  async function saveJobContact(type: LimousineJobContactType) {
    if (!selectedAccount) return;
    const fields = CONTACT_FIELDS[type];
    const fullName = jobDetails[fields.name].trim().replace(/\s+/g, ' ');
    const phone = jobDetails[fields.phone].trim();
    const email = jobDetails[fields.email].trim();
    if (!fullName || !phone || !email) return;

    setSavingContactType(type);
    setContactError(null);
    try {
      const response = await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount.id)}/contacts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contactType: type,
          fullName,
          phone,
          email,
        }),
      });
      const result: { success?: unknown; error?: unknown; data?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !isLimousineJobContact(result.data) || result.data.contactType !== type) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Unable to save contact');
      }
      void queryClient.invalidateQueries({
        queryKey: ['limousine-job-contacts', selectedAccount.id, type],
      }).catch((error: unknown) => console.error('[limousine job contacts] refresh after save failed:', error));
      chooseJobContact(type, result.data);
      setSavedContactType(type);
    } catch (error) {
      setContactError({ type, message: error instanceof Error ? error.message : 'Unable to save contact' });
    } finally {
      setSavingContactType(null);
    }
  }

  async function updateJobContact(type: LimousineJobContactType) {
    const contact = selectedJobContacts[type];
    if (!selectedAccount || !contact) return;
    const fields = CONTACT_FIELDS[type];
    const fullName = jobDetails[fields.name].trim().replace(/\s+/g, ' ');
    if (!fullName) return;

    setSavingContactType(type);
    setContactError(null);
    try {
      const response = await fetch(`/api/limousine/accounts/${encodeURIComponent(selectedAccount.id)}/contacts/${encodeURIComponent(contact.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName,
          phone: jobDetails[fields.phone].trim(),
          email: jobDetails[fields.email].trim(),
        }),
      });
      const result: { success?: unknown; error?: unknown; data?: unknown } = await response.json().catch(() => ({}));
      if (!response.ok || result.success !== true || !isLimousineJobContact(result.data) || result.data.contactType !== type) {
        throw new Error(typeof result.error === 'string' ? result.error : 'Unable to update contact');
      }
      void queryClient.invalidateQueries({
        queryKey: ['limousine-job-contacts', selectedAccount.id, type],
      }).catch((error: unknown) => console.error('[limousine job contacts] refresh after update failed:', error));
      chooseJobContact(type, result.data);
    } catch (error) {
      setContactError({ type, message: error instanceof Error ? error.message : 'Unable to update contact' });
    } finally {
      setSavingContactType(null);
    }
  }

  useEffect(() => {
    if (!activeField) return;

    function updatePosition() {
      const section = accountSectionRef.current;
      const input = document.getElementById(`lj-new-job-${activeField}`);
      if (!section || !input) return;
      const sectionRect = section.getBoundingClientRect();
      const inputRect = input.getBoundingClientRect();
      const width = Math.min(sectionRect.width || 724, window.innerWidth - 16);
      setSuggestionPosition({
        left: Math.max(8, Math.min(sectionRect.left, window.innerWidth - width - 8)),
        top: inputRect.bottom + 4,
        width,
      });
    }

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [activeField]);

  useEffect(() => {
    if (!activeContactType) return;

    function updatePosition() {
      const section = accountSectionRef.current;
      const input = document.getElementById(`lj-new-job-${activeContactType === 'BOOKED_BY' ? 'bookedByName' : 'passengerName'}`);
      if (!section || !input) return;
      const sectionRect = section.getBoundingClientRect();
      const inputRect = input.getBoundingClientRect();
      const width = Math.min(sectionRect.width || 724, window.innerWidth - 16);
      setContactSuggestionPosition({
        left: Math.max(8, Math.min(sectionRect.left, window.innerWidth - width - 8)),
        top: inputRect.bottom + 4,
        width,
      });
    }

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [activeContactType]);

  function renderSuggestions(field: SearchField) {
    if (activeField !== field) return null;
    const resultsId = `lj-account-${field}-options`;
    if (search.isError) {
      return <p role="alert" className="mt-1 text-sm text-[var(--color-danger)]">Could not search existing accounts.</p>;
    }
    if (!showResults) return null;

    const suggestions: AccountSuggestion[] = field === 'billing' && selectedAccount
      ? billingMatches.map((contact, index) => ({ account: selectedAccount, contact, index }))
      : matches.flatMap((account) => contactsFor(account).map((contact, index) => ({ account, contact, index })));

    if (!suggestions.length) {
      return <p className="mt-1 text-sm text-[var(--color-warning)]">{field === 'billing' && selectedAccount ? 'No matching billing contacts for this account.' : 'No matching accounts.'}</p>;
    }

    if (!suggestionPosition) return null;

    return createPortal(
      <div
        className="max-h-64 overflow-auto rounded-lg border border-[var(--color-primary)] bg-neutral-700 text-white shadow-lg"
        style={{ position: 'fixed', left: suggestionPosition.left, top: suggestionPosition.top, width: suggestionPosition.width, zIndex: 1000 }}
      >
        <table className="w-full table-fixed border-collapse border-y border-[var(--color-primary)] text-sm">
          <thead className="sticky top-0 border-b border-[var(--color-primary)] bg-neutral-800 text-left text-white">
            <tr>
              <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Company Account Code</th>
              <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Company Name</th>
              <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Contact Name</th>
            </tr>
          </thead>
          <tbody id={resultsId} role="listbox">
            {suggestions.map(({ account, contact, index }) => (
              <tr
                key={`${account.id}-${contact.email}-${contact.phone}-${index}`}
                role="option"
                aria-selected={false}
                tabIndex={0}
                onMouseDown={(event) => {
                  event.preventDefault();
                  chooseAccount(account, contact);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    chooseAccount(account, contact);
                  }
                }}
                className="interactive cursor-pointer border-t border-[var(--color-primary)] text-white hover:bg-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]"
              >
                <td className="break-words px-3 py-2 !text-xs">{accountCode(account)}</td>
                <td className="break-words px-3 py-2 !text-xs">{account.company_name || 'Unnamed company'}</td>
                <td className="break-words px-3 py-2 !text-xs">{contactName(contact) || 'Unnamed contact'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>,
      document.body,
    );
  }

  function renderField(field: SearchField, label: string) {
    const id = `lj-new-job-${field}`;
    const resultsId = `lj-account-${field}-options`;
    return (
      <div key={field} className={`relative flex flex-col gap-1.5 ${activeField === field ? 'z-30' : 'z-0'}`}>
        <label htmlFor={id} className="label-th !text-2xs">{label}</label>
        <input
          id={id}
          role="combobox"
          aria-expanded={activeField === field && (search.isFetching || (search.data?.data.length ?? 0) > 0)}
          aria-controls={resultsId}
          aria-autocomplete="list"
          autoComplete="off"
          value={values[field]}
          onChange={(event) => updateField(field, event.target.value)}
          onFocus={() => { setActiveContactType(null); setActiveField(field); setSearchText(values[field]); }}
          onBlur={() => setActiveField((current) => current === field ? null : current)}
          className="dashboard-control h-8 w-full rounded-lg border border-neutral-200 bg-white px-2 !text-xs text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
        />
        {renderSuggestions(field)}
      </div>
    );
  }

  function renderJobDetailField({ key, label, type }: (typeof JOB_DETAIL_FIELDS)[number]) {
    const id = `lj-new-job-${key}`;
    const contactType: LimousineJobContactType | null = key.startsWith('bookedBy')
      ? 'BOOKED_BY'
      : key.startsWith('passenger') ? 'PASSENGER' : null;
    const isContactName = contactType !== null && CONTACT_FIELDS[contactType].name === key;
    const contactQuery = contactType === 'BOOKED_BY' ? bookedByContacts : passengerContacts;
    const contactTerm = contactType === 'BOOKED_BY' ? bookedByContactTerm : passengerContactTerm;
    const contactMatches = contactType === 'BOOKED_BY'
      ? bookedByContacts.data?.data ?? []
      : passengerContacts.data?.data ?? [];
    const contactFields = contactType ? CONTACT_FIELDS[contactType] : null;
    const hasContactDetails = contactFields
      ? Boolean(
        jobDetails[contactFields.name].trim()
        && jobDetails[contactFields.phone].trim()
        && jobDetails[contactFields.email].trim(),
      )
      : false;
    const hasAnyContactDetails = contactFields
      ? Boolean(
        jobDetails[contactFields.name].trim()
        || jobDetails[contactFields.phone].trim()
        || jobDetails[contactFields.email].trim(),
      )
      : false;
    const noContactMatch = isContactName && activeContactType === contactType && Boolean(selectedAccount)
      && contactTerm.length >= 2 && contactQuery.isSuccess && !contactQuery.isFetching && contactMatches.length === 0;
    const showSaveAsNewOption = Boolean(
      contactType
      && saveAsNewContactTypes[contactType]
      && hasContactDetails
      && contactTerm.length >= 2
      && contactQuery.isSuccess
      && !contactQuery.isFetching
      && contactQuery.data?.exactMatch === false,
    );
    const selectedContact = contactType ? selectedJobContacts[contactType] : undefined;
    const selectedContactChanged = isContactName && contactType && selectedContact
      ? contactDetailsChanged(contactType, selectedContact)
      : false;
    const contactResultsId = contactType ? `lj-job-contacts-${contactType.toLowerCase()}-options` : undefined;
    return (
      <div key={key} className={`relative flex flex-col gap-1.5 ${isContactName && activeContactType === contactType ? 'z-20' : ''}`}>
        <label htmlFor={id} className="label-th !text-2xs">{label}</label>
        <input
          id={id}
          type={type ?? 'text'}
          autoComplete="off"
          value={jobDetails[key]}
          role={isContactName ? 'combobox' : undefined}
          aria-autocomplete={isContactName ? 'list' : undefined}
          aria-controls={contactResultsId}
          aria-expanded={isContactName && activeContactType === contactType && Boolean(selectedAccount)
            && (!contactTerm || contactTerm.length >= 2)}
          onFocus={() => {
            if (!contactType) return;
            setActiveField(null);
            setActiveContactType(contactType);
            if (isContactName) setContactSearchText(jobDetails[key]);
            else setContactSearchText(jobDetails[CONTACT_FIELDS[contactType].name]);
          }}
          onBlur={(event) => {
            if (isContactName && contactType) {
              const relatedId = event.relatedTarget instanceof HTMLElement ? event.relatedTarget.id : '';
              setTimeout(() => {
                const contactFieldsPrefix = `lj-new-job-${contactType === 'BOOKED_BY' ? 'bookedBy' : 'passenger'}`;
                const focusedId = relatedId || (document.activeElement as HTMLElement | null)?.id || '';
                if (!focusedId.startsWith(contactFieldsPrefix)) {
                  setActiveContactType((current) => current === contactType ? null : current);
                }
              }, 150);
            }
          }}
          onChange={(event) => {
            setJobDetails((current) => ({ ...current, [key]: event.target.value }));
            if (isContactName && contactType) {
              setSavedContactType(null);
              setActiveContactType(contactType);
              setContactSearchText(event.target.value);
              setContactError(null);
            } else if (contactType) {
              setSavedContactType((current) => current === contactType ? null : current);
            }
          }}
          className="dashboard-control h-8 w-full rounded-lg border border-neutral-200 bg-white px-2 !text-xs text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1"
        />
        {isContactName && contactType && selectedAccount && (
          selectedContactChanged && hasAnyContactDetails ? (
            contactSuggestionPosition ? createPortal(
              <div
                className="max-h-64 overflow-auto rounded-lg border border-[var(--color-primary)] bg-neutral-700 text-white shadow-lg"
                style={{ position: 'fixed', left: contactSuggestionPosition.left, top: contactSuggestionPosition.top, width: contactSuggestionPosition.width, zIndex: 1000 }}
              >
                <p className="px-3 py-2 text-sm font-semibold text-white">
                  Update this saved {contactType === 'BOOKED_BY' ? 'Booked By' : 'Passenger'} contact?
                </p>
                <table className="w-full table-fixed border-collapse border-y border-[var(--color-primary)] text-sm">
                  <thead className="border-b border-[var(--color-primary)] bg-neutral-700 text-left text-white">
                    <tr>
                      <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Contact Name</th>
                      <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Phone No.</th>
                      <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Email</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr className="text-white">
                      <td className="break-words px-3 py-2 !text-xs">{jobDetails[contactFields!.name].trim() || '—'}</td>
                      <td className="break-words px-3 py-2 !text-xs">{jobDetails[contactFields!.phone].trim() || '—'}</td>
                      <td className="break-words px-3 py-2 !text-xs">{jobDetails[contactFields!.email].trim() || '—'}</td>
                    </tr>
                  </tbody>
                </table>
                <div className="flex flex-wrap gap-x-4 border-t border-[var(--color-primary)] px-3 py-2 text-white">
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => void updateJobContact(contactType)}
                    disabled={savingContactType === contactType}
                    className="interactive text-sm font-semibold text-white underline underline-offset-2 disabled:opacity-60"
                  >
                    {savingContactType === contactType ? 'Updating contact…' : 'Update saved contact'}
                  </button>
                  <button
                    type="button"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseSaveAsNewContact(contactType)}
                    className="interactive text-sm font-semibold text-white underline underline-offset-2"
                  >
                    No, save as new
                  </button>
                </div>
              </div>,
              document.body,
            ) : null
          ) : activeContactType === contactType
            && (!contactTerm || contactTerm.length >= 2) ? (
          contactSuggestionPosition ? createPortal(<div
            className="max-h-64 overflow-auto rounded-lg border border-[var(--color-primary)] bg-neutral-700 text-white shadow-lg"
            style={{ position: 'fixed', left: contactSuggestionPosition.left, top: contactSuggestionPosition.top, width: contactSuggestionPosition.width, zIndex: 1000 }}
          >
            {contactQuery.isError ? (
              <p role="alert" className="px-3 py-2 text-sm !text-white">{contactQuery.error.message}</p>
            ) : contactQuery.isFetching ? (
              <p className="px-3 py-2 text-sm text-white">Searching saved contacts…</p>
            ) : contactQuery.isSuccess && contactMatches.length ? (
              <>
                <table className="w-full table-fixed border-collapse border-y border-[var(--color-primary)] text-sm">
                  <thead className="sticky top-0 border-b border-[var(--color-primary)] bg-neutral-800 text-left text-white">
                    <tr>
                      <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Contact Name</th>
                      <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Phone No.</th>
                      <th scope="col" className="w-1/3 px-3 py-2 label-th !text-2xs !text-white">Email</th>
                    </tr>
                  </thead>
                  <tbody id={contactResultsId} role="listbox">
                    {contactMatches.map((contact) => (
                      <tr
                        key={contact.id}
                        role="option"
                        aria-selected={false}
                        tabIndex={0}
                        onMouseDown={(event) => {
                          event.preventDefault();
                          chooseJobContact(contactType, contact);
                        }}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault();
                            chooseJobContact(contactType, contact);
                          }
                        }}
                        className="interactive cursor-pointer border-t border-[var(--color-primary)] text-white hover:bg-neutral-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--color-primary)]"
                      >
                        <td className="break-words px-3 py-2 !text-xs">{contact.fullName}</td>
                        <td className="break-words px-3 py-2 !text-xs">{contact.phone || '—'}</td>
                        <td className="break-words px-3 py-2 !text-xs">{contact.email || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {showSaveAsNewOption && contactFields && (
                  <div className="border-t border-[var(--color-primary)] px-3 py-2 text-sm text-white">
                    <p>No saved contact has this exact name. Save it as a new contact?</p>
                    <button
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => void saveJobContact(contactType)}
                      disabled={savingContactType === contactType}
                      className="interactive mt-1 font-semibold text-white underline underline-offset-2 disabled:opacity-60"
                    >
                      {savingContactType === contactType ? 'Saving contact…' : `Save as new ${contactType === 'BOOKED_BY' ? 'Booked By' : 'Passenger'} contact`}
                    </button>
                  </div>
                )}
              </>
            ) : noContactMatch && contactFields && hasContactDetails ? (
              <div className="border-t border-[var(--color-primary)] px-3 py-2 text-sm text-white">
                <p>No saved contact matches “{jobDetails[contactFields.name].trim()}”.</p>
                <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-2 gap-y-0.5 text-xs">
                  <dt>Name</dt><dd className="break-words">{jobDetails[contactFields.name].trim()}</dd>
                  <dt>Phone No.</dt><dd className="break-words">{jobDetails[contactFields.phone].trim()}</dd>
                  <dt>Email</dt><dd className="break-words">{jobDetails[contactFields.email].trim()}</dd>
                </dl>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => void saveJobContact(contactType)}
                  disabled={savingContactType === contactType}
                  className="interactive mt-1 font-semibold text-white underline underline-offset-2 disabled:opacity-60"
                >
                  {savingContactType === contactType ? 'Saving contact…' : `Save this ${contactType === 'BOOKED_BY' ? 'Booked By' : 'Passenger'} contact to ${selectedAccount.company_name}`}
                </button>
              </div>
            ) : contactQuery.isSuccess ? (
              <p className="px-3 py-2 text-sm text-white">No matching saved contacts.</p>
            ) : null}
          </div>, document.body) : null
          ) : null
        )}
        {isContactName && contactType && savedContactType === contactType && (
          <p role="status" className="text-xs text-[var(--color-success)]">Contact saved.</p>
        )}
        {isContactName && contactType && contactError?.type === contactType && (
          <p role="alert" className="text-xs text-[var(--color-danger)]">{contactError.message}</p>
        )}
      </div>
    );
  }

  return (
    <div className="grid w-[724px] content-start gap-3">
      <section ref={accountSectionRef} aria-labelledby="lj-account-details-heading" className="h-fit rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-account-details-heading" className="mb-2 text-xs font-semibold text-charcoal">Account</h3>
        <div className="grid w-full grid-cols-[1fr_1fr_1.2fr] gap-3 justify-self-start">
          {renderField('account', 'Account number')}
          {renderField('billing', 'Billing Contact')}
          {renderField('company', 'Company Name')}
          <div className="col-span-3 grid grid-cols-1 gap-3 border-t border-[var(--color-warm-border)] pt-3">
            <section aria-labelledby="lj-booked-by-heading" className="grid content-start gap-2">
              <h3 id="lj-booked-by-heading" className="text-xs !text-xs font-semibold text-charcoal">Booked By Detail</h3>
              <div className="grid grid-cols-3 gap-3">
                {BOOKED_BY_FIELDS.map(renderJobDetailField)}
              </div>
            </section>
            <section aria-labelledby="lj-passenger-heading" className="grid content-start gap-2 border-t border-[var(--color-warm-border)] pt-3">
              <h3 id="lj-passenger-heading" className="text-xs !text-xs font-semibold text-charcoal">Passenger:</h3>
              <div className="grid grid-cols-3 gap-3">
                {PASSENGER_FIELDS.map(renderJobDetailField)}
              </div>
            </section>
            {renderJobDetailField(CLIENT_REF_FIELD)}
            {attachments}
          </div>
        </div>
      </section>

      <section aria-labelledby="lj-assignment-panel-heading" className="grid gap-3 rounded-lg border border-[var(--color-warm-border)] p-3">
        <h3 id="lj-assignment-panel-heading" className="text-xs font-semibold text-charcoal">Assignment and Vehicle</h3>
        <div className="grid gap-2">
          <h4 id="lj-assignment-type-heading" className="text-xs font-semibold text-charcoal">Assignment Type</h4>
          <div role="radiogroup" aria-labelledby="lj-assignment-type-heading" className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--color-warm-border)] p-1">
            {([
              { value: 'IN_HOUSE', label: 'In-House' },
              { value: 'FARM_OUT', label: 'Farm-Out' },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={assignmentType === option.value}
                onClick={() => setAssignmentType(option.value)}
                className={`interactive rounded-md px-2 py-1.5 text-xs font-semibold ${assignmentType === option.value ? 'bg-[var(--color-primary)] text-[var(--color-charcoal)]' : 'text-neutral-700 hover:bg-neutral-100'}`}
              >
                {option.label}
              </button>
            ))}
          </div>
        </div>
        {assignmentType === 'IN_HOUSE' ? (
          <div className="grid gap-2">
            <h4 id="lj-assignment-heading" className="text-xs font-semibold text-charcoal">In-House Details</h4>
            <div className="grid grid-cols-3 gap-3">
              <OptionPickerField kind="DRIVER" label="Driver" required={false} value={assignmentDetails.driver} onChange={(driver) => setAssignmentDetails((current) => ({ ...current, driver }))} />
              <OptionPickerField kind="VEHICLE" label="Car" required={false} value={assignmentDetails.car} onChange={(car) => setAssignmentDetails((current) => ({ ...current, car, model: vehicleTypeOfCar(car) ?? current.model }))} />
              <OptionPickerField kind="VEHICLE_TYPE" label="Vehicle Type" required={false} value={assignmentDetails.model} onChange={(model) => setAssignmentDetails((current) => ({ ...current, model }))} />
            </div>
            {/* Odometer readings — whole numbers only (non-digits are dropped as typed); half the width each. */}
            <div className="grid grid-cols-2 gap-3">
              {([['startMileage', 'Starting Mileage'], ['endMileage', 'End Mileage']] as const).map(([key, label]) => (
                <div key={key} className="flex flex-col gap-1.5">
                  <label htmlFor={`lj-${key}`} className="label-th !text-2xs">{label}</label>
                  <input id={`lj-${key}`} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" maxLength={7}
                    value={assignmentDetails[key]}
                    onChange={(event) => { const value = event.target.value.replace(/\D/g, '').slice(0, 7); setAssignmentDetails((current) => ({ ...current, [key]: value })); }}
                    className="dashboard-control h-8 w-full rounded-lg border border-neutral-200 bg-white px-2 !text-xs text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-charcoal focus-visible:ring-offset-1" />
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="grid gap-2">
            <h4 id="lj-farm-out-heading" className="text-xs font-semibold text-charcoal">Farm-Out Details</h4>
            <div className="grid grid-cols-2 gap-3">
              <SubconPicker compact label="Sub-Con" selected={linkedSubcon} onSelect={setSubcon} />
              <OptionPickerField kind="VEHICLE_TYPE" label="Vehicle Type" required={false} value={assignmentDetails.carType} onChange={(carType) => setAssignmentDetails((current) => ({ ...current, carType }))} />
            </div>
            {farmOutQuotes?.(setSubcon, linkedSubcon?.id || null)}
          </div>
        )}
      </section>
      {preJobCharges}
    </div>
  );
}
