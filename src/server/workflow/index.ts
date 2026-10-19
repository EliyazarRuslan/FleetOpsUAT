/**
 * Public surface of the workflow engine.
 *
 * Routes and other server modules should import from here, not from the
 * internal repository/assignment/projection modules.
 */
export {
  getActiveProcess,
  getInstanceForObject,
  getHistory,
  startInstance,
  approve,
  reject,
  cancel,
  cancelForObject,
  reassign,
  setDelegate,
  clearDelegate,
  listPendingForUser,
} from './engine';

export type {
  StartInstanceInput,
  ReassignInput,
  SetDelegateInput,
} from './engine';

export type {
  ApiResponse,
  AssigneeType,
  PendingItem,
  WorkflowActionRecord,
  WorkflowActionType,
  WorkflowDelegate,
  WorkflowGroup,
  WorkflowInstance,
  WorkflowObjectType,
  WorkflowProcess,
  WorkflowStatus,
  WorkflowStep,
  WorkflowStepType,
} from './types';
