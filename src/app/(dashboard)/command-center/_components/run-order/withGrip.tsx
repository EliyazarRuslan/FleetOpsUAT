import type { ReactNode } from 'react';
import type { ReorderAvailability } from '../../_lib/slotReorderState';
import { disabledReasonOf } from '../../_lib/slotReorderState';
import type { RowReorder } from '../../_lib/useRunOrder';
import ReorderHandle from '../slot-table/ReorderHandle';

/** A row's run-order state plus its rendered grip — what a row component takes. */
export interface RowGrip {
  row: RowReorder;
  grip: ReactNode;
}

/** Pair a row's run-order state with its grip (position number + handle). */
export function withGrip(
  api: { availability: ReorderAvailability; helpId: string },
  row: RowReorder,
  plate: string,
  // flat-allow: 'card' is a size variant name, not a class
  size: 'row' | 'card' = 'row',
): RowGrip {
  return {
    row,
    grip: <ReorderHandle plate={plate} reorder={row} disabledReason={disabledReasonOf(api.availability)} helpId={api.helpId} size={size} />,
  };
}

/** Props for a row unit (li / tr) that moves while its job is dragged. */
export function reorderUnitProps(reorder: RowGrip | undefined, id: string, className = '') {
  return {
    'data-reorder-unit': reorder ? id : undefined,
    style: reorder?.row.style,
    className: [className, reorder?.row.motionClass, reorder?.row.liftClass].filter(Boolean).join(' '),
  };
}
