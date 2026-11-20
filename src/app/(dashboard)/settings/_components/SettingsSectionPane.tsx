'use client';

import type { ComponentType } from 'react';

import { SETTINGS_NAV } from './settingsNav';
import UsersSection from './UsersSection';
import CcrSrtSection from './CcrSrtSection';
import AccessControlSection from './access-control/AccessControlSection';
import SystemSection from './SystemSection';
import DataSyncSection from './DataSyncSection';
import SyncStatusSection from './SyncStatusSection';
import CceUsersSection from './CceUsersSection';
import SalespersonsSection from './SalespersonsSection';
import ApprovalsSection from './ApprovalsSection';
import WorkflowsSection from './workflows/WorkflowsSection';
import IncentiveRulesSection from './IncentiveRulesSection';
import IncentiveTypesSection from './IncentiveTypesSection';
import DamageRatesSection from './DamageRatesSection';
import PreopenQcSection from './PreopenQcSection';
import MaximoSyncSection from './maximo-sync/MaximoSyncSection';
import AuditLogSection from './AuditLogSection';
import ActiveSessionsSection from './ActiveSessionsSection';
import EmailSettingsSection from './EmailSettingsSection';
import VendorsSection from './VendorsSection';
import CronSettingsSection from './CronSettingsSection';
import JobTypesSection from './JobTypesSection';
import RequiredFieldsSection from './RequiredFieldsSection';
import WorkshopsSection from './WorkshopsSection';
import AiProvidersSection from './ai-providers/AiProvidersSection';

/** Data Sync pane stacks the trigger panel over the live sync status. */
function DataSyncPane() {
  return (
    <div className="space-y-6">
      <DataSyncSection />
      <SyncStatusSection />
    </div>
  );
}

/** Section id → pane component. Role gating is read from the matching
 *  SETTINGS_NAV entry so the sidebar and the content area can never
 *  disagree about who may see a pane. */
const SECTION_PANES: Record<string, ComponentType> = {
  users: UsersSection,
  'ccr-srt': CcrSrtSection,
  'access-control': AccessControlSection,
  system: SystemSection,
  'data-sync': DataSyncPane,
  cce: CceUsersSection,
  salespersons: SalespersonsSection,
  'job-types': JobTypesSection,
  'required-fields': RequiredFieldsSection,
  workshops: WorkshopsSection,
  approvals: ApprovalsSection,
  workflows: WorkflowsSection,
  'incentive-rules': IncentiveRulesSection,
  'incentive-types': IncentiveTypesSection,
  'damage-rates': DamageRatesSection,
  'preopen-qc': PreopenQcSection,
  'maximo-sync': MaximoSyncSection,
  'active-sessions': ActiveSessionsSection,
  'audit-log': AuditLogSection,
  email: EmailSettingsSection,
  'ai-providers': AiProvidersSection,
  vendors: VendorsSection,
  'scheduled-jobs': CronSettingsSection,
};

interface SettingsSectionPaneProps {
  /** Resolved (alias-expanded) section id. */
  section: string;
  /** Current user's roles — a pane whose nav entry names a role renders only for that role. */
  roles: string[];
}

export default function SettingsSectionPane({ section, roles }: SettingsSectionPaneProps) {
  const Pane = SECTION_PANES[section];
  const requiredRole = SETTINGS_NAV.find((item) => item.id === section)?.role;
  if (!Pane) return null;
  if (requiredRole && !roles.includes(requiredRole)) return null;
  return <Pane />;
}
