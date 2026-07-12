/**
 * Shared types for the generic workflow engine.
 *
 * TS fields are camelCase; they map 1:1 to the snake_case columns defined in
 * scripts/migrate-workflow-engine.ts. The repository layer is responsible for
 * the row → camelCase mapping.
 */

/** Domain objects an approval process can be attached to. */
export type WorkflowObjectType =
  | 'QUOTATION'
  | 'DETAILING_REOPEN'
  | 'USER_REGISTRATION'
  | 'CUSTOMER_BILL';

/** Lifecycle status of a running instance. */
export type WorkflowStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

/** How a step's actor is resolved. */
export type AssigneeType = 'PERSON' | 'ROLE' | 'GROUP';

/** Kind of step within a process graph. */
export type WorkflowStepType = 'START' | 'APPROVAL' | 'TERMINAL';

/** Auditable transitions recorded against an instance. */
export type WorkflowActionType =
  | 'START'
  | 'APPROVE'
  | 'REJECT'
  | 'REASSIGN'
  | 'DELEGATE'
  | 'CANCEL'
  | 'ESCALATE';

/** A process definition (one active revision per object type). */
export interface WorkflowProcess {
  id: number;
  processKey: string;
  name: string;
  description: string | null;
  objectType: WorkflowObjectType;
  revision: number;
  enabled: boolean;
  active: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

/** A single step in a process graph. */
export interface WorkflowStep {
  id: number;
  processId: number;
  stepKey: string;
  name: string;
  sequence: number;
  stepType: WorkflowStepType;
  requiresApproval: boolean;
  assigneeType: AssigneeType | null;
  assigneeRef: string | null;
  onApproveStepKey: string | null;
  onRejectStepKey: string | null;
  terminalStatus: WorkflowStatus | null;
  createdAt: string | null;
  updatedAt: string | null;
  /**
   * SLA/escalation fields (SLA-01). Optional so existing object literals
   * (test fixtures, engine.ts construction sites outside this plan's scope)
   * remain valid without every call site listing them explicitly.
   */
  slaMinutes?: number | null;
  escalateToType?: AssigneeType | null;
  escalateToRef?: string | null;
}

/** A live run of a process against one object. */
export interface WorkflowInstance {
  id: number;
  processId: number;
  objectType: WorkflowObjectType;
  objectId: string;
  currentStepKey: string | null;
  status: WorkflowStatus;
  assignedUserId: number | null;
  initiatedBy: number;
  createdAt: string | null;
  completedAt: string | null;
  /** SLA/escalation fields (SLA-01) — see WorkflowStep for the optionality note. */
  dueAt?: string | null;
  escalatedAt?: string | null;
}

/** An audit-log entry for a transition. */
export interface WorkflowActionRecord {
  id: number;
  instanceId: number;
  fromStepKey: string | null;
  toStepKey: string | null;
  action: WorkflowActionType;
  /** ESCALATE rows are system actions inserted with a NULL actor (D-02). */
  actorUserId: number | null;
  /** Display name of the actor (joined from users), when available. */
  actorName: string | null;
  comment: string | null;
  createdAt: string | null;
}

/** A group of users that can be assigned a step. */
export interface WorkflowGroup {
  id: number;
  groupKey: string;
  name: string;
  createdAt: string | null;
}

/** An active out-of-office delegation. */
export interface WorkflowDelegate {
  id: number;
  userId: number;
  delegateUserId: number;
  fromDate: string | null;
  toDate: string | null;
  active: boolean;
  createdAt: string | null;
}

/** A pending item surfaced in a user's approval inbox. */
export interface PendingItem {
  instanceId: number;
  processId: number;
  objectType: WorkflowObjectType;
  objectId: string;
  currentStepKey: string | null;
  status: WorkflowStatus;
  assignedUserId: number | null;
  initiatedBy: number;
  /** Display name of the initiator (joined from users), when available. */
  initiatorName: string | null;
  createdAt: string | null;
  /** SLA/escalation fields (SLA-01) — see WorkflowStep for the optionality note. */
  dueAt?: string | null;
  slaMinutes?: number | null;
}

/** Generic envelope returned by engine functions. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}
