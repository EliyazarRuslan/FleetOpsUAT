'use client';

import QueryState from '@/components/ui/QueryState';
import { DISABLED_CONTROL } from '@/components/ui/controlStates';
import { cn } from '@/lib/utils';
import SuggestionPopover from './SuggestionPopover';
import type { LimousineJobContact, LimousineJobContactType } from '@/lib/limousineJobContacts';
import { CONTACT_FIELDS, CONTACT_TYPE_LABEL, contactFilled, type JobDetails } from '../_lib/newJobAccountDraft';
import { POPOVER_DIVIDER, POPOVER_HEAD, popoverOptionClass } from './popoverStyles';
import type { PopoverPosition } from './useAnchoredPopover';
import type { JobContactSearch } from './useJobContacts';

const LINK_BUTTON = cn('interactive font-semibold text-[var(--color-primary-accessible)] underline underline-offset-2 hover:text-[var(--color-primary-accessible-hover)]', DISABLED_CONTROL, 'disabled:bg-transparent disabled:border-transparent');

export interface JobContactPopoverProps {
  type: LimousineJobContactType;
  companyName: string;
  details: JobDetails;
  search: JobContactSearch;
  /** The contact list is open for this type. */
  active: boolean;
  /** "No, save as new" was picked for this type. */
  saveAsNew: boolean;
  /** The typed contact differs from the saved one picked. */
  changed: boolean;
  saving: boolean;
  position: PopoverPosition | null;
  onChoose: (contact: LimousineJobContact) => void;
  onSave: () => void;
  onUpdate: () => void;
  onSaveAsNew: () => void;
}

function ContactHead() {
  return (
    <thead className={POPOVER_HEAD}>
      <tr>
        <th scope="col" className="w-1/3 px-3 py-2 label-th">Contact Name</th>
        <th scope="col" className="w-1/3 px-3 py-2 label-th">Phone No.</th>
        <th scope="col" className="w-1/3 px-3 py-2 label-th">Email</th>
      </tr>
    </thead>
  );
}

/** The picked saved contact was edited: update it, or keep it and save the edit as a new one. */
function UpdatePrompt({ type, details, saving, onUpdate, onSaveAsNew }: Pick<JobContactPopoverProps, 'type' | 'details' | 'saving' | 'onUpdate' | 'onSaveAsNew'>) {
  const fields = CONTACT_FIELDS[type];
  return (
    <>
      <p className="px-3 py-2 text-sm font-semibold text-ink">Update this saved {CONTACT_TYPE_LABEL[type]} contact?</p>
      <table className="w-full table-fixed border-collapse text-sm">
        <ContactHead />
        <tbody>
          <tr>
            <td className="break-words px-3 py-2 text-xs">{details[fields.name].trim() || '—'}</td>
            <td className="break-words px-3 py-2 text-xs">{details[fields.phone].trim() || '—'}</td>
            <td className="break-words px-3 py-2 text-xs">{details[fields.email].trim() || '—'}</td>
          </tr>
        </tbody>
      </table>
      <div className={`flex flex-wrap gap-x-4 px-3 py-2 ${POPOVER_DIVIDER}`}>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onUpdate} disabled={saving} className={`dashboard-touch ${LINK_BUTTON} text-sm`}>
          {saving ? 'Updating contact…' : 'Update saved contact'}
        </button>
        <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onSaveAsNew} className={`dashboard-touch ${LINK_BUTTON} text-sm`}>
          No, save as new
        </button>
      </div>
    </>
  );
}

function ContactOptions({ type, matches, onChoose }: { type: LimousineJobContactType; matches: LimousineJobContact[]; onChoose: (contact: LimousineJobContact) => void }) {
  return (
    <table className="w-full table-fixed border-collapse text-sm">
      <ContactHead />
      {/* react-doctor-disable-next-line react-doctor/no-noninteractive-element-to-interactive-role -- WAI-ARIA APG listbox pattern on the table body: options are the rows (three aligned columns), focusable with Enter/Space; no native drop-in element */}
      <tbody id={`lj-job-contacts-${type.toLowerCase()}-options`} role="listbox">
        {matches.map((contact) => (
          <tr
            key={contact.id}
            role="option"
            aria-selected={false}
            tabIndex={0}
            onMouseDown={(event) => {
              event.preventDefault();
              onChoose(contact);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                onChoose(contact);
              }
            }}
            className={`interactive cursor-pointer ${POPOVER_DIVIDER} ${popoverOptionClass(false)} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink`}
          >
            <td className="break-words px-3 py-2 text-xs">{contact.fullName}</td>
            <td className="break-words px-3 py-2 text-xs">{contact.phone || '—'}</td>
            <td className="break-words px-3 py-2 text-xs">{contact.email || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NoMatchSave({ type, companyName, details, saving, onSave }: Pick<JobContactPopoverProps, 'type' | 'companyName' | 'details' | 'saving' | 'onSave'>) {
  const fields = CONTACT_FIELDS[type];
  const name = details[fields.name].trim();
  return (
    <div className={`px-3 py-2 text-sm text-ink ${POPOVER_DIVIDER}`}>
      <p>No saved contact matches “{name}”.</p>
      <dl className="mt-1 grid grid-cols-[max-content_1fr] gap-x-2 gap-y-0.5 text-xs">
        <dt>Name</dt><dd className="break-words">{name}</dd>
        <dt>Phone No.</dt><dd className="break-words">{details[fields.phone].trim()}</dd>
        <dt>Email</dt><dd className="break-words">{details[fields.email].trim()}</dd>
      </dl>
      <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onSave} disabled={saving} className={`dashboard-touch ${LINK_BUTTON} mt-1`}>
        {saving ? 'Saving contact…' : `Save this ${CONTACT_TYPE_LABEL[type]} contact to ${companyName}`}
      </button>
    </div>
  );
}

/** The search answered (2+ characters typed, not fetching). */
const settledSearch = ({ query, term }: JobContactSearch) => term.length >= 2 && query.isSuccess && !query.isFetching;

function ContactSearchResults(props: JobContactPopoverProps) {
  const { type, details, search, saveAsNew, saving, onSave, onChoose } = props;
  const { query, matches } = search;
  const complete = contactFilled(details, type).complete;
  const offerSaveAsNew = matches.length > 0 && saveAsNew && complete && settledSearch(search) && query.data?.exactMatch === false;
  const offerSave = settledSearch(search) && complete && !matches.length;
  return (
    <QueryState
      bare
      what="saved contacts"
      query={query}
      hasData={matches.length > 0}
      isEmpty={query.isSuccess && !matches.length && !offerSave}
      empty={{ title: 'No matching saved contacts', description: 'Try another name.' }}
    >
      {offerSave && <NoMatchSave {...props} />}
      {matches.length > 0 && <ContactOptions type={type} matches={matches} onChoose={onChoose} />}
      {offerSaveAsNew && (
        <div className={`px-3 py-2 text-sm text-ink ${POPOVER_DIVIDER}`}>
          <p>No saved contact has this exact name. Save it as a new contact?</p>
          <button type="button" onMouseDown={(event) => event.preventDefault()} onClick={onSave} disabled={saving} className={`dashboard-touch ${LINK_BUTTON} mt-1`}>
            {saving ? 'Saving contact…' : `Save as new ${CONTACT_TYPE_LABEL[type]} contact`}
          </button>
        </div>
      )}
    </QueryState>
  );
}

/**
 * Under a Booked By / Passenger name (account selected): the "update this saved
 * contact?" prompt after a picked contact is edited, else the saved-contact list.
 */
export default function JobContactPopover(props: JobContactPopoverProps) {
  const { type, details, search, active, changed, position } = props;
  if (!position) return null;
  if (changed && contactFilled(details, type).any) return <SuggestionPopover position={position}><UpdatePrompt {...props} /></SuggestionPopover>;
  if (!active || (search.term && search.term.length < 2)) return null;
  return <SuggestionPopover position={position}><ContactSearchResults {...props} /></SuggestionPopover>;
}
