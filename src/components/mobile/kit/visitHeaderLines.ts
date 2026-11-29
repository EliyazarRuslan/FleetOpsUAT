export interface VisitHeaderLineInput {
  jobType: string;
  time?: string | null;
  jobRef?: string | null;
  model?: string | null;
  company?: string | null;
}

export interface VisitHeaderLines {
  /** "Servicing · 09:30 · JOB-000412" — always has the job type. */
  meta: string;
  /** "BMW 318i · Harbourline Logistics"; null when both are blank. */
  vehicle: string | null;
}

const joinDot = (parts: readonly (string | null | undefined)[]): string =>
  parts.map((p) => (p ?? '').trim()).filter(Boolean).join(' · ');

/** The two text lines around the plate in a visit header. Pure. */
export function visitHeaderLines(i: VisitHeaderLineInput): VisitHeaderLines {
  return {
    meta: joinDot([i.jobType, i.time, i.jobRef]),
    vehicle: joinDot([i.model, i.company]) || null,
  };
}
