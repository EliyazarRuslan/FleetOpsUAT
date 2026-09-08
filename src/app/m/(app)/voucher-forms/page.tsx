'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { voucherFormRoute } from '@/lib/mobile/routes';
import { useQuery } from '@tanstack/react-query';
import MobileHeader from '@/components/mobile/MobileHeader';
import MobileBackButton from '@/components/mobile/MobileBackButton';
import Button from '@/components/ui/Button';
import Spinner from '@/components/ui/spinner';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge, { type StatusTone } from '@/components/ui/StatusBadge';
import { mobileApi, MobileApiError } from '@/lib/mobile/client';
import { useMobileAuth } from '@/lib/mobile/auth-context';
import { fmtSgDateTime } from '@/lib/sgTime';
import type { DetailingCard } from '@/lib/mobile/types';
import type { VehicleVoucherForm, VoucherStatus, VoucherTemplate } from '@/lib/vehicleVouchers/types';
import TemplatePicker from './_components/TemplatePicker';
import JobPickerSheet from './_components/JobPickerSheet';
import { buildInitialFormData, findVoucherTemplate } from './_components/formHelpers';
import { openVoucherPdf } from './_components/openPdf';

const STATUS_TONE: Record<VoucherStatus, StatusTone> = {
  DRAFT: 'warning',
  SIGNED: 'success',
  VOID: 'neutral',
};

/**
 * Vehicle Vouchers — the CCR/SRT's voucher book.
 *
 * Two modes on one route: the recent-vouchers list, and the "new voucher"
 * flow (pick one of the nine templates, then the job it fills itself from).
 * Creating pushes straight into the editor with the job's details already in.
 */
export default function VoucherFormsPage() {
  const router = useRouter();
  const { user } = useMobileAuth();

  const [picking, setPicking] = useState(false);
  const [template, setTemplate] = useState<VoucherTemplate | null>(null);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState('');

  const { data, isLoading, error } = useQuery<VehicleVoucherForm[]>({
    queryKey: ['mobile-voucher-forms'],
    queryFn: () => mobileApi.get<VehicleVoucherForm[]>('/api/mobile/voucher-forms'),
    staleTime: 15_000,
  });

  async function create(card: DetailingCard | null) {
    if (!template) return;
    setCreateError('');
    setCreating(true);
    try {
      // The create schema takes these as optional, not nullable — a manual
      // voucher omits them rather than sending null.
      const form = await mobileApi.post<VehicleVoucherForm>('/api/mobile/voucher-forms', {
        voucherType: template.id,
        ...(card?.id ? { jobId: card.id } : {}),
        ...(card?.vehicleNumber ? { vehicleNumber: card.vehicleNumber } : {}),
        ...(card?.company ? { company: card.company } : {}),
        formData: buildInitialFormData(template, card, user?.fullName ?? ''),
      });
      router.push(voucherFormRoute(form.id));
    } catch (err) {
      setCreateError(
        err instanceof MobileApiError ? err.message : 'Could not start the voucher. Try again.',
      );
      setCreating(false);
    }
  }

  function closeNew() {
    setPicking(false);
    setTemplate(null);
    setCreateError('');
  }

  if (picking) {
    return (
      <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
        <MobileHeader
          title="New Voucher"
          subtitle="Choose the voucher you're filling"
          leading={<MobileBackButton onClick={closeNew} label="Back to vouchers" />}
        />
        <div className="flex-1 p-4 pb-8">
          <TemplatePicker onPick={setTemplate} />
        </div>

        {template && (
          <JobPickerSheet
            template={template}
            busy={creating}
            error={createError}
            onPick={create}
            onClose={() => {
              if (creating) return;
              setTemplate(null);
              setCreateError('');
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[var(--color-surface)]">
      <MobileHeader title="Vehicle Vouchers" />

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

        <section>
          <div className="mb-3 flex items-center gap-2">
            <span className="text-3xs font-semibold uppercase tracking-eyebrow text-[var(--color-primary-accessible)]">
              Recent vouchers
            </span>
            <span className="h-px flex-1 bg-[var(--color-warm-border)]" aria-hidden />
          </div>

          {isLoading ? (
            <div className="flex justify-center py-16">
              <Spinner size="lg" />
            </div>
          ) : error ? (
            <p role="alert" className="py-10 text-center text-sm text-[var(--color-danger)]">
              {error instanceof MobileApiError ? error.message : 'Failed to load vouchers.'}
            </p>
          ) : !data || data.length === 0 ? (
            <EmptyState
              title="No vouchers yet"
              description="Start one from a job and it fills itself in."
            />
          ) : (
            <ul className="space-y-2">
              {data.map((form) => (
                <li key={form.id}>
                  <VoucherRowLink form={form} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

/**
 * A signed voucher's destination is its PDF (streamed through the authed
 * mobile route — the raw /uploads path renders as garbage where the front
 * proxy mislabels PDFs); a draft's is the editor.
 */
function VoucherRowLink({ form }: { form: VehicleVoucherForm }) {
  const template = findVoucherTemplate(form.voucherType);
  const signedPdf = form.status === 'SIGNED' && form.pdfUrl;
  const [pdfError, setPdfError] = useState('');

  const body = (
    <>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-[var(--color-charcoal)]">
            {form.vehicleNumber ?? template?.shortTitle ?? form.voucherType}
          </span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-neutral-500">
          {[template?.shortTitle, form.voucherNo, fmtSgDateTime(form.createdAt)]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </span>
      <StatusBadge tone={STATUS_TONE[form.status]} size="sm">
        {form.status}
      </StatusBadge>
    </>
  );

  const className =
    'interactive card flex min-h-[56px] w-full items-center gap-3 p-4 text-left hover:border-[var(--color-primary)]';

  if (signedPdf) {
    return (
      <>
        <button
          type="button"
          className={className}
          onClick={() => {
            setPdfError('');
            openVoucherPdf(form.id).catch((err: unknown) => {
              setPdfError(err instanceof MobileApiError ? err.message : 'Could not open the PDF.');
            });
          }}
        >
          {body}
        </button>
        {pdfError && (
          <p role="alert" className="mt-1 px-1 text-xs text-[var(--color-danger)]">
            {pdfError}
          </p>
        )}
      </>
    );
  }

  return (
    <Link href={voucherFormRoute(form.id)} className={className}>
      {body}
    </Link>
  );
}
