// fc_detailing_jobs primary keys: `c` + base-36 time + 16 random hex chars.
// One generator for every server path that creates a planner job.
import { randomBytes } from 'crypto';

export function newDetailingJobId(): string {
  return `c${Date.now().toString(36)}${randomBytes(8).toString('hex')}`;
}
