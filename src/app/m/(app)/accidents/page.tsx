'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import StatusWordBadge from '@/components/mobile/kit/StatusWordBadge';
import { mobileApi } from '@/lib/mobile/client';
import { accidentReportRoute } from '@/lib/mobile/routes';
import { WORK_STATUS, type StatusWord } from '@/lib/mobile/statusLanguage';
import { accidentSasEnabledInBrowserBundle } from '@/lib/accidents/flag';
import type { MyStatementRow } from '@/server/accidents/mobile/reads';
import NewStatementForm from './_components/NewStatementForm';

const DRAFT: StatusWord = { label: 'Draft', tone: 'warning', detail: 'Not signed yet — open it to continue.' };
const dateText = (iso: string) => new Date(iso).toLocaleString('en-SG', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Singapore' });
const refOf = (s: MyStatementRow) => (s.clientReportId ? `cr-${s.clientReportId}` : s.id);

function StatementList() {
  const { data, isLoading, isError } = useQuery({
    queryKey: ['mobile-accidents-mine'],
    queryFn: ({ signal }) => mobileApi.get<MyStatementRow[]>('/api/mobile/accidents', signal),
  });
  if (isLoading) return <p role="status" className="text-mobile-support text-neutral-600">Loading your statements…</p>;
  if (isError) return <p role="alert" className="text-mobile-support text-neutral-700">Your statements could not be loaded. You can still start a new one.</p>;
  if (!data?.length) return <MobileEmptyState title="No accident statements yet" description="Statements you start appear here until they are signed." />;
  return (
    <ul aria-label="Your accident statements" className="m-0 flex list-none flex-col gap-2 p-0">
      {data.map((s) => (
        <li key={s.id}>
          <Link href={accidentReportRoute(refOf(s))} className="card interactive flex min-h-14 items-center justify-between gap-3 p-4">
            <span className="flex flex-col">
              <span className="text-mobile-body font-semibold text-charcoal">{s.vehicleNo ?? 'Vehicle'}</span>
              <span className="text-mobile-support text-neutral-600">{s.incidentNo ?? 'New incident'} · {dateText(s.updatedAt)}</span>
            </span>
            <StatusWordBadge word={s.status === 'SIGNED' ? WORK_STATUS.submitted : DRAFT} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

/** More → Accident report: start a standalone statement, or reopen one of yours. */
export default function AccidentReportsPage() {
  const enabled = accidentSasEnabledInBrowserBundle();
  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Accident report" subtitle="Singapore accident statement" />
      <main className="flex flex-col gap-4 p-4">
        {enabled ? (
          <>
            <NewStatementForm />
            <h2 className="m-0 text-mobile-label font-semibold uppercase tracking-[var(--tracking-label)] text-neutral-600">Your statements</h2>
            <StatementList />
          </>
        ) : (
          <MobileEmptyState title="Accident reports are not switched on" description="Ask the office if you need to file an accident statement." />
        )}
      </main>
    </div>
  );
}
