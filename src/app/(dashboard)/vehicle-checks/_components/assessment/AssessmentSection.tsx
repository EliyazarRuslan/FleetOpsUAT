'use client';

import { useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Tabs from '@/components/ui/tabs';
import type { ModulePermissions } from '@/hooks/useModulePermissions';
import { useAssessmentList } from '../../_lib/assessment/api';
import { assessHref, assessStateFromParams, listFilterOf, tabItemsOf, type AssessState, type AssessTab } from '../../_lib/assessment/urlState';
import AssessmentDrawer from './AssessmentDrawer';
import AssessmentQueue from './AssessmentQueue';

interface AssessmentSectionProps {
  /** The checks list (filters, table, drawer), shown on the first tab. */
  checks: React.ReactNode;
  permissions: ModulePermissions;
}

/**
 * Damage billing on Vehicle checks (spec 2026-10-26 §7): the checks list stays
 * the first tab; "To assess", "Needs manager" and "Assessments" join it for
 * users who hold damage:assess / damage:approve-raise. Rendered only when the
 * damage billing flag is on.
 */
export default function AssessmentSection({ checks, permissions }: AssessmentSectionProps) {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.push needs `this` bound
  const router = useRouter();
  const state = useMemo(() => assessStateFromParams(searchParams), [searchParams]);
  const can = {
    assess: permissions.canDo('damage:assess'),
    approve: permissions.canDo('damage:approve-raise'),
    send: permissions.canDo('damage:send'),
    outcome: permissions.canDo('damage:outcome'),
  };
  const allowed = can.assess || can.approve;
  const list = useAssessmentList(listFilterOf(state), state.page, allowed);

  const go = useCallback(
    (next: AssessState) => router.push(next.tab === 'checks' ? '/vehicle-checks' : assessHref(next), { scroll: false }),
    [router],
  );

  if (!allowed) return checks;
  const items = tabItemsOf(list.data?.counts, can);
  const tab = items.some((t) => t.id === state.tab) ? state.tab : 'checks';

  return (
    <>
      <Tabs<AssessTab>
        items={items}
        value={tab}
        onChange={(id) => go({ tab: id, scope: 'open', page: 1, assessmentId: null })}
        ariaLabel="Vehicle checks sections"
      />
      {tab === 'checks' ? checks : <AssessmentQueue state={{ ...state, tab }} list={list} canAssess={can.assess} onState={go} />}
      <AssessmentDrawer
        id={tab === 'checks' ? null : state.assessmentId}
        can={can}
        onClose={() => go({ ...state, assessmentId: null })}
      />
    </>
  );
}
