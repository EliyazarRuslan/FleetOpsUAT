import { agreementStatusLabel, isLiveAgreementStatus } from '@/lib/agreementStatus';

export default function AgreementStatus({ status }: { status?: string | null }) {
  if (!status) return null;
  const tone = isLiveAgreementStatus(status) ? 'outline' : 'muted';
  return <span className="cc-pill" data-tone={tone}>{agreementStatusLabel(status)}</span>;
}
