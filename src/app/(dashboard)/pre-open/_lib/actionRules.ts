import type { PreopenCheckDetail } from './api';

type PreopenActionRow = PreopenCheckDetail['actions'][number];

/** Is the action still open work (not done, waived or closed)? */
export const isOpenWork = (a: PreopenActionRow): boolean => a.status === 'OPEN' || a.status === 'IN_PROGRESS';

/** May the caller pick this action for the workshop card (open work, not yet at a workshop)? */
export const isPickable = (a: PreopenActionRow, can: { pick: boolean }): boolean =>
  can.pick && isOpenWork(a) && a.workshopJobId === null;
