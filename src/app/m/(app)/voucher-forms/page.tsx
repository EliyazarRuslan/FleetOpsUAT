'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { voucherFormRoute } from '@/lib/mobile/routes';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import MobileEmptyState from '@/components/mobile/kit/MobileEmptyState';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { listState, type ListState } from '@/lib/mobile/listState';
import { useOfflineQueue } from '@/lib/offline/useOfflineQueue';
import type { VehicleVoucherForm } from '@/lib/vehicleVouchers/types';
import TemplatePicker from './_components/TemplatePicker';
import JobPickerSheet from './_components/JobPickerSheet';
import VehicleClassQuestion from './_components/VehicleClassQuestion';
import RentalLegQuestion from './_components/RentalLegQuestion';
import { useNewVoucher, type NewVoucherFlow } from './_components/useNewVoucher';
import VoucherFormRow from './_components/VoucherFormRow';
import { splitVoucherForms } from './_components/voucherList';

function VoucherGroup({ id, title, hint, forms, viewerName }: { id: string; title: string; hint?: string; forms: VehicleVoucherForm[]; viewerName: string }) {
  if (forms.length === 0) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <div>
        <h2 id={id} className="m-0 text-mobile-label font-semibold uppercase tracking-label text-neutral-600">
          {title} · {forms.length}
        </h2>
        {hint && <p className="m-0 text-mobile-support text-neutral-600">{hint}</p>}
      </div>
      <ul className="m-0 flex list-none flex-col gap-2 md:grid md:grid-cols-2 md:items-start p-0">
        {forms.map((form) => (
          <li key={form.id}>
            <VoucherFormRow form={form} viewerName={viewerName} />
          </li>
        ))}
      </ul>
    </section>
  );
}

interface VoucherListProps {
  data: VehicleVoucherForm[] | undefined;
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  online: boolean;
  dataUpdatedAt: number;
  onRetry: () => void;
  /** The signed-in CCR — a voucher someone else started says who. */
  viewerName: string;
}

function listEmptyCopy(state: ListState, error: unknown): { title: string; description: string } {
  if (state === 'error') {
    return { title: "Couldn't load your vouchers", description: error instanceof MobileApiError ? error.message : 'Check your signal and try again.' };
  }
  if (state === 'offline-empty') return { title: "You're offline", description: 'Your vouchers can be listed once you are back online.' };
  return { title: 'No vouchers yet', description: 'Start one from a job and it fills itself in.' };
}

/** Drafts to continue first, then issued / void — with honest empty, error and offline states. */
function VoucherList({ data, isLoading, isError, error, online, dataUpdatedAt, onRetry, viewerName }: VoucherListProps) {
  const state = listState({ isLoading, isError, online, count: data?.length ?? 0 });
  if (state === 'loading') {
    return (
      <div className="flex justify-center py-16">
        <Spinner size="lg" />
      </div>
    );
  }
  if (state !== 'list' || !data) {
    const copy = listEmptyCopy(state, error);
    return (
      <MobileEmptyState
        tone={state === 'error' ? 'error' : 'neutral'}
        title={copy.title}
        description={copy.description}
        checkedAt={dataUpdatedAt || null}
        action={
          state === 'empty' ? undefined : (
            <Button variant="command" size="lg" className="text-mobile-body" onClick={onRetry}>
              Try again
            </Button>
          )
        }
      />
    );
  }
  const { drafts, finished } = splitVoucherForms(data);
  return (
    <div className="flex flex-col gap-5">
      <VoucherGroup id="voucher-drafts" title="Continue a draft" hint="Not issued yet — finish and collect signatures." forms={drafts} viewerName={viewerName} />
      <VoucherGroup id="voucher-finished" title="Issued and void" forms={finished} viewerName={viewerName} />
    </div>
  );
}

/** New voucher: the three forms, then the job sheet, then — only if the vehicle can't tell — Passenger or Commercial. */
function NewVoucherScreen({ flow, onExit }: { flow: NewVoucherFlow; onExit: () => void }) {
  const { family, question } = flow;
  const asking = family !== null && (question !== null || flow.askingLeg);
  return (
    <div className="flex flex-1 flex-col bg-[var(--color-surface)]">
      <MobileHeader
        title="New Voucher"
        subtitle={asking ? family.label : "Choose the voucher you're filling"}
        leading={
          asking ? (
            <MobileBackButton onClick={flow.reset} disabled={flow.creating} label="Back to the forms" />
          ) : (
            <MobileBackButton onClick={onExit} label="Back to vouchers" />
          )
        }
      />
      <div className="flex-1 p-4 pb-8">
        {flow.askingLeg ? (
          <RentalLegQuestion onPick={flow.pickLeg} />
        ) : asking && question ? (
          <VehicleClassQuestion
            manual={question.card === null}
            busy={flow.creating}
            error={flow.error}
            onPick={flow.pickClass}
          />
        ) : (
          <TemplatePicker onPick={flow.pickFamily} />
        )}
      </div>

      {family && !question && !flow.askingLeg && (
        <JobPickerSheet formLabel={family.label} busy={flow.creating} error={flow.error} onPick={flow.pickJob} onClose={flow.reset} />
      )}
    </div>
  );
}

/**
 * Vehicle Vouchers — the CCR/SRT's voucher book.
 *
 * Two modes on one route: the recent-vouchers list, and the "new voucher"
 * flow (pick one of the three forms, then the job it fills itself from; the
 * job's vehicle picks Passenger or Commercial). Creating pushes straight into
 * the editor with the job's details already in.
 */
export default function VoucherFormsPage() {
  const router = useRouter();
  const { user } = useMobileAuth();

  const [picking, setPicking] = useState(false);
  const flow = useNewVoucher(user?.fullName ?? '', (id) => router.push(voucherFormRoute(id)));

  const { online } = useOfflineQueue();
  const { data, isLoading, isError, error, dataUpdatedAt, refetch } = useQuery<VehicleVoucherForm[]>({
    queryKey: ['mobile-voucher-forms'],
    queryFn: () => mobileApi.get<VehicleVoucherForm[]>('/api/mobile/voucher-forms'),
    staleTime: 15_000,
  });

  if (picking) {
    return (
      <NewVoucherScreen
        flow={flow}
        onExit={() => {
          flow.reset();
          setPicking(false);
        }}
      />
    );
  }

  return (
    <div className="flex flex-1 flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Vehicle Vouchers" subtitle="Signed vehicle documents — rental, exchange, checklists" />

      <div className="flex-1 space-y-5 p-4 pb-8">
        <Button
          type="button"
          size="lg"
          className="w-full"
          onClick={() => setPicking(true)}
          icon={
            <svg className="size-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.7} aria-hidden>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
            </svg>
          }
        >
          New voucher
        </Button>

        <VoucherList
          data={data}
          isLoading={isLoading}
          isError={isError}
          error={error}
          online={online}
          dataUpdatedAt={dataUpdatedAt}
          onRetry={() => void refetch()}
          viewerName={user?.fullName ?? ''}
        />
      </div>
    </div>
  );
}
