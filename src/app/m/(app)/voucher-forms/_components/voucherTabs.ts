// A voucher with more than one group of stages (an exchange: the customer's
// vehicle and the replacement) is worked one group at a time — a tab per
// group instead of one long scroll. Sections before the first group (Details)
// belong to no tab and stay on screen under either.
import { useState } from 'react';
import type { VoucherSignature, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import { useHashSectionKey, useScrollToSection } from './useHashSection';

export interface VoucherTab {
  /** Key of the section that starts the group. */
  key: string;
  /** "Form 1" — the part of the group name before the dot; empty when it has none. */
  eyebrow: string;
  /** "Customer vehicle". */
  label: string;
  sectionKeys: string[];
}

const GROUP_SEPARATOR = ' · ';

function splitGroup(group: string): Pick<VoucherTab, 'eyebrow' | 'label'> {
  const at = group.indexOf(GROUP_SEPARATOR);
  return at < 0
    ? { eyebrow: '', label: group }
    : { eyebrow: group.slice(0, at), label: group.slice(at + GROUP_SEPARATOR.length) };
}

/** One tab per group of stages; empty when the template has fewer than two groups. */
export function voucherTabs(template: VoucherTemplate): VoucherTab[] {
  const tabs: VoucherTab[] = [];
  for (const section of template.sections) {
    if (section.group) {
      tabs.push({ key: section.key, ...splitGroup(section.group), sectionKeys: [section.key] });
      continue;
    }
    const current = tabs.at(-1);
    if (current) tabs[tabs.length - 1] = { ...current, sectionKeys: [...current.sectionKeys, section.key] };
  }
  return tabs.length >= 2 ? tabs : [];
}

/** The tab a section sits under, or null when it shows under every tab. */
export function tabOfSection(tabs: readonly VoucherTab[], sectionKey: string): string | null {
  return tabs.find((tab) => tab.sectionKeys.includes(sectionKey))?.key ?? null;
}

/** Stages of the tab with every signature captured, out of its stages that take one. */
export function tabProgress(
  template: VoucherTemplate,
  tab: VoucherTab,
  signatures: readonly VoucherSignature[],
): { signed: number; total: number } {
  const have = new Set(signatures.map((s) => s.slotKey));
  const inTab = new Set(tab.sectionKeys);
  const stages = template.sections.filter((s) => inTab.has(s.key) && s.signatures.length > 0);
  return {
    signed: stages.filter((s) => s.signatures.every((slot) => have.has(slot.key))).length,
    total: stages.length,
  };
}

/** The tab to open on: the first with a stage still to sign, else the first; null without tabs. */
export function defaultTabKey(
  template: VoucherTemplate,
  tabs: readonly VoucherTab[],
  signatures: readonly VoucherSignature[],
): string | null {
  if (tabs.length === 0) return null;
  const open = tabs.find((tab) => {
    const p = tabProgress(template, tab, signatures);
    return p.signed < p.total;
  });
  return (open ?? tabs[0]).key;
}

export interface VoucherTabState {
  tabs: VoucherTab[];
  /** The tab on screen; null for a voucher without tabs. */
  active: string | null;
  select: (key: string) => void;
  /** Brings a section's tab on screen (no-op for a section under every tab). */
  reveal: (sectionKey: string) => void;
  /** True for a section that is on another tab right now. */
  isHidden: (sectionKey: string) => boolean;
}

/**
 * The tab on screen. It opens on the first vehicle with a stage still to sign
 * — or, opened at a stage (`#voucher-section-<key>`), on that stage's vehicle,
 * scrolled to it — and then stays where the CCR put it: signing a stage never
 * moves the screen.
 */
export function useVoucherTabs(template: VoucherTemplate | null, signatures: readonly VoucherSignature[]): VoucherTabState {
  const tabs = template ? voucherTabs(template) : [];
  // The opening tab, latched on the first render that has the voucher.
  const [opening, setOpening] = useState<string | null>(null);
  // The CCR's own pick (tab bar or header rail); it overrides the hash.
  const [picked, setPicked] = useState<string | null>(null);
  if (opening === null && template && tabs.length > 0) setOpening(defaultTabKey(template, tabs, signatures));
  const hashKey = useHashSectionKey();
  const hashTab = hashKey ? tabOfSection(tabs, hashKey) : null;
  const active = tabs.length === 0 ? null : (picked ?? hashTab ?? opening ?? tabs[0].key);
  const hidden = (sectionKey: string) => {
    const tab = tabOfSection(tabs, sectionKey);
    return tab !== null && tab !== active;
  };
  useScrollToSection(hashKey, template !== null && hashKey !== null && !hidden(hashKey));
  return {
    tabs,
    active,
    select: setPicked,
    reveal: (sectionKey) => {
      const tab = tabOfSection(tabs, sectionKey);
      if (tab) setPicked(tab);
    },
    isHidden: hidden,
  };
}
