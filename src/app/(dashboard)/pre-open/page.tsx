'use client';

import { useCallback, useMemo } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import EmptyState from '@/components/ui/EmptyState';
import Page from '@/components/ui/Page';
import PageHeader from '@/components/ui/PageHeader';
import Tabs from '@/components/ui/tabs';
import { useModulePermissions } from '@/hooks/useModulePermissions';
import { useCheckList } from './_lib/api';
import { pageHref, stateFromParams, tabItemsOf, type PreopenPageState, type PreopenTab } from './_lib/urlState';

const TITLE = 'Pre-Open QC';

/**
 * Pre-open QC (spec 2026-11-02 §5–§6): the office works the prep actions a
 * field pre-open check raised (Prep), a QC Lead verifies and signs the vehicle
 * off as Ready for Delivery (QC), and every check stays searchable (All). The
 * tab, search and open check live in the URL so a queue or a check can be shared.
 */
export default function PreopenPage() {
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- URLSearchParams.get needs `this` bound to the instance
  const searchParams = useSearchParams();
  // react-doctor-disable-next-line react-doctor/react-compiler-destructure-method -- router.push needs `this` bound
  const router = useRouter();
  const permissions = useModulePermissions('pre-open');
  const state = useMemo(() => stateFromParams(searchParams), [searchParams]);
  const list = useCheckList(state, permissions.canView);

  const go = useCallback((next: PreopenPageState) => router.push(pageHref(next), { scroll: false }), [router]);

  if (permissions.loaded && !permissions.canView) {
    return (
      <Page>
        <PageHeader title={TITLE} />
        <EmptyState tone="error" title="You can't view pre-open checks" description="Ask an admin for the Pre-Open QC module permission." />
      </Page>
    );
  }

  const items = tabItemsOf(list.data?.counts, { view: permissions.canView, qcSign: permissions.canDo('preopen:qc-sign') });
  const tab = items.some((t) => t.id === state.tab) ? state.tab : 'prep';

  return (
    <Page>
      <PageHeader
        title={TITLE}
        description="Prep actions from the field pre-open check, then the QC Lead's Ready for Delivery sign-off."
      />
      <Tabs<PreopenTab>
        items={items}
        value={tab}
        onChange={(id) => go({ tab: id, page: 1, check: null, q: state.q, status: null })}
        ariaLabel="Pre-open sections"
      />
    </Page>
  );
}
