'use client';

import type { LimousineJobContactType } from '@/lib/limousineJobContacts';
import {
  CONTACT_FIELDS, contactDetailsChanged, contactTypeOfField, type AccountParts, type JobDetailFieldDef,
} from '../_lib/newJobAccountDraft';
import { SuggestionField } from './SuggestionPopover';
import JobContactPopover from './JobContactPopover';
import type { JobContactsPanel } from './useJobContactsPanel';

const INPUT_CLASS = 'dashboard-control h-8 w-full rounded-md border border-[var(--color-control-border)] bg-surface-raised px-2 md:!text-xs text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-1';

/** A contact's name field: the saved-contact search under it, and the save result. */
function ContactNameExtras({ type, parts, panel }: { type: LimousineJobContactType; parts: AccountParts; panel: JobContactsPanel }) {
  const account = parts.selectedAccount;
  const picked = panel.selected[type];
  return (
    <>
      {account && (
        <JobContactPopover
          type={type}
          companyName={account.company_name}
          details={parts.jobDetails}
          search={panel.searches[type]}
          active={panel.activeType === type}
          saveAsNew={Boolean(panel.saveAsNew[type])}
          changed={picked ? contactDetailsChanged(parts.jobDetails, type, picked) : false}
          saving={panel.savingType === type}
          position={panel.position}
          onChoose={(contact) => panel.choose(type, contact)}
          onSave={() => void panel.save(type)}
          onUpdate={() => void panel.updateSaved(type)}
          onSaveAsNew={() => panel.chooseSaveAsNew(type)}
        />
      )}
      {panel.savedType === type && <p role="status" className="text-xs text-[var(--status-success-fg)]">Contact saved.</p>}
      {panel.error?.type === type && <p role="alert" className="text-xs text-[var(--status-danger-fg)]">{panel.error.message}</p>}
    </>
  );
}

/** One Booked By / Passenger / PO-Client-Ref field. A contact's name searches the account's saved contacts. */
export default function JobDetailField({ def, parts, panel, onFocusContact }: {
  def: JobDetailFieldDef;
  parts: AccountParts;
  panel: JobContactsPanel;
  /** A contact field took focus (the account search closes). */
  onFocusContact: () => void;
}) {
  const { key, label, type } = def;
  const id = `lj-new-job-${key}`;
  const contactType = contactTypeOfField(key);
  const nameOf = contactType && CONTACT_FIELDS[contactType].name === key ? contactType : null;
  const term = nameOf ? panel.searches[nameOf].term : '';
  const open = Boolean(nameOf) && panel.activeType === nameOf;
  return (
    <SuggestionField
      className={`relative flex flex-col gap-1.5 ${open ? 'z-20' : ''}`}
      onBlur={(event) => { if (nameOf) panel.blurName(nameOf, event); }}
    >
      <label htmlFor={id} className="label-th !text-2xs">{label}</label>
      <input
        id={id}
        type={type ?? 'text'}
        autoComplete="off"
        value={parts.jobDetails[key]}
        role={nameOf ? 'combobox' : undefined}
        aria-autocomplete={nameOf ? 'list' : undefined}
        aria-controls={contactType ? `lj-job-contacts-${contactType.toLowerCase()}-options` : undefined}
        aria-expanded={open && Boolean(parts.selectedAccount) && (!term || term.length >= 2)}
        onFocus={() => {
          if (!contactType) return;
          onFocusContact();
          panel.focusField(key);
        }}
        onChange={(event) => panel.changeField(key, event.target.value)}
        className={INPUT_CLASS}
      />
      {nameOf && <ContactNameExtras type={nameOf} parts={parts} panel={panel} />}
    </SuggestionField>
  );
}
