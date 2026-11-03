import type { JobExpandData } from './JobExpandModal';

export interface JobExpandField {
  label: string;
  value: string;
  /** Numbers / phone: tabular figures. */
  mono?: boolean;
  /** Long text: full row, wraps. */
  wide?: boolean;
}

type Spec = { label: string; get: (j: JobExpandData) => string | null | undefined; mono?: boolean; wide?: boolean };

const taskText = (task: string | null | undefined) => {
  if (!task) return null;
  return task === 'DONE' ? 'Done' : 'To do';
};

const SPECS: readonly Spec[] = [
  { label: 'Company', get: (j) => j.company },
  { label: 'Job PIC', get: (j) => j.jobPic },
  { label: 'Customer contact', get: (j) => j.contactNumber, mono: true },
  { label: 'Customer name', get: (j) => j.username },
  { label: 'Pick-up by', get: (j) => j.pickUpBy },
  { label: 'Return by', get: (j) => j.retBy },
  { label: 'Replacement', get: (j) => j.replacementVehicle },
  { label: 'Replacement model', get: (j) => j.replacementVehicleModel },
  { label: 'Repl. location', get: (j) => j.rplVehLocation },
  { label: 'Send to workshop', get: (j) => j.sendToWorkshop },
  { label: 'Job time', get: (j) => j.jobTime, mono: true },
  { label: 'Task', get: (j) => taskText(j.taskStatus) },
  { label: 'Job scope', get: (j) => j.jobScope, wide: true },
  { label: 'Address', get: (j) => j.address, wide: true },
  { label: 'Remarks', get: (j) => j.remarks, wide: true },
];

/** The card-detail fields that have a value, in grid order. Empty fields are left out. */
export function jobExpandFields(job: JobExpandData): JobExpandField[] {
  return SPECS.flatMap((spec) => {
    const value = spec.get(job)?.trim();
    if (!value) return [];
    return [{ label: spec.label, value, ...(spec.mono ? { mono: true } : {}), ...(spec.wide ? { wide: true } : {}) }];
  });
}
