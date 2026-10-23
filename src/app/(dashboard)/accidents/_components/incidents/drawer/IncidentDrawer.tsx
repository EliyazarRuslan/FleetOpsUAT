'use client';

import type { ReactNode } from 'react';
import Dialog from '@/components/ui/Dialog';
import QueryState from '@/components/ui/QueryState';
import StatusBadge from '@/components/ui/StatusBadge';
import Tabs from '@/components/ui/tabs';
import CaseDetail from '@/components/ui/case/CaseDetail';
import CaseHeader from '@/components/ui/case/CaseHeader';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useUrlEnum } from '@/hooks/useUrlState';
import { CLAIM_STATUS_LABELS, claimStatusTone, SEVERITY_LABELS, STATUS_TONES } from '@/lib/accidents/labels';
import { STATUS_LABELS } from '@/lib/accidents/vocabulary';
import type { IncidentCaseDto, IncidentDetailDto } from '@/lib/accidents/web/types';
import AttachmentsTab from './AttachmentsTab';
import CostsTab from './CostsTab';
import HistoryTab from './HistoryTab';
import InsuranceTab from './InsuranceTab';
import RepairTab from './RepairTab';
import StatementsTab from './StatementsTab';
import SummaryTab from './SummaryTab';
import { DRAWER_TAB_IDS, DRAWER_TABS, type DrawerTabId, type IncidentTabProps } from './tabTypes';
import TimelineTab from './TimelineTab';
import { useIncidentDetail } from './useIncidentDetail';

const TAB_VIEWS: Record<DrawerTabId, (props: IncidentTabProps) => ReactNode> = {
  summary: SummaryTab,
  statements: StatementsTab,
  timeline: TimelineTab,
  insurance: InsuranceTab,
  costs: CostsTab,
  repair: RepairTab,
  attachments: AttachmentsTab,
  history: HistoryTab,
};

function HeaderMeta({ c }: { c: IncidentCaseDto }) {
  const claim = c.insurance.claimStatus as keyof typeof CLAIM_STATUS_LABELS | null;
  return (
    <>
      {c.severity && <StatusBadge tone={c.severity === 'MAJOR' ? 'danger' : 'warning'} size="sm">{SEVERITY_LABELS[c.severity]}</StatusBadge>}
      {claim && <StatusBadge tone={claimStatusTone(claim)} size="sm">Claim: {CLAIM_STATUS_LABELS[claim]?.toLowerCase() ?? claim}</StatusBadge>}
      {c.daysDown != null && <span className="text-xs text-neutral-700">{c.daysDown} days down</span>}
    </>
  );
}

function Header({ detail }: { detail: IncidentDetailDto | undefined }) {
  const c = detail?.case;
  if (!c) return <p className="text-sm font-semibold text-charcoal">Accident case</p>;
  return (
    <CaseHeader
      eyebrow={c.incidentNo}
      plate={c.vehicleNo}
      model={c.vehicleModel}
      status={<StatusBadge tone={STATUS_TONES[c.status]} size="sm">{STATUS_LABELS[c.status]}</StatusBadge>}
      meta={<HeaderMeta c={c} />}
    />
  );
}

function Body({ caseId, detail, refresh }: { caseId: string; detail: IncidentDetailDto; refresh: () => Promise<void> }) {
  const [tab, setTab] = useUrlEnum<DrawerTabId>('caseTab', DRAWER_TAB_IDS, 'summary');
  const { canDo } = useModulePermissions('accidents');
  const View = TAB_VIEWS[tab];
  const items = DRAWER_TABS.map((t) => ({
    id: t.id, label: t.label,
    count: t.id === 'statements' ? detail.statements.length : t.id === 'attachments' ? detail.attachments.length : undefined,
  }));
  return (
    <CaseDetail className="space-y-5">
      <Tabs items={items} value={tab} onChange={setTab} ariaLabel="Case sections" />
      <div role="tabpanel" aria-label={DRAWER_TABS.find((t) => t.id === tab)?.label}>
        <View detail={detail} caseId={caseId} canDo={canDo} refresh={refresh} />
      </div>
    </CaseDetail>
  );
}

function OpenDrawer({ caseId, onClose }: { caseId: string; onClose: () => void }) {
  const { query, refresh } = useIncidentDetail(caseId);
  return (
    <Dialog
      isOpen
      onClose={onClose}
      variant="drawer-right"
      className="sm:max-w-3xl"
      ariaLabel={query.data ? `Accident case ${query.data.case.incidentNo}` : 'Accident case'}
      header={<Header detail={query.data} />}
    >
      <QueryState query={query} what="accident case">
        {query.data && <Body caseId={caseId} detail={query.data} refresh={refresh} />}
      </QueryState>
    </Dialog>
  );
}

/**
 * Incident case drawer (spec 2026-10-23 §5): Summary, Statements, Timeline,
 * Insurance & claim, Costs, Repair, Attachments, History. The open case and
 * tab live in the URL (`?case=`, `?caseTab=`).
 */
export default function IncidentDrawer({ caseId, onClose }: { caseId: string | null; onClose: () => void }) {
  if (!caseId) return null;
  return <OpenDrawer key={caseId} caseId={caseId} onClose={onClose} />;
}
