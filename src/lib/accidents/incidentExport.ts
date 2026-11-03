/** One Incidents-register row as an .xlsx line (sentence-case headers, labels not codes, SGT dates). */
import { fmtSgDate, fmtSgDateTime } from '@/lib/sgTime';
import type { IncidentRow } from './incidentList';
import { CLAIM_STATUS_LABELS, SEVERITY_LABELS } from './labels';
import { STATUS_LABELS } from './vocabulary';

export function incidentExportRow(r: IncidentRow): Record<string, string | number> {
  return {
    'Incident no.': r.incidentNo,
    'Vehicle no.': r.vehicleNo,
    Status: STATUS_LABELS[r.status],
    Severity: r.severity ? SEVERITY_LABELS[r.severity] : '',
    'Days down': r.daysDown ?? '',
    'Claim status': r.claimStatus ? CLAIM_STATUS_LABELS[r.claimStatus] : '',
    Insurer: r.insurer ?? '',
    Workshop: r.workshop ?? '',
    'Accident date': fmtSgDate(r.accidentAt),
    'Last update': fmtSgDateTime(r.updatedAt),
  };
}
