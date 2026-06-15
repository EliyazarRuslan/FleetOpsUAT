'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

/* ----------------------------------------------------------------------------
 * Workflow admin data layer (Wave 1).
 *
 * TanStack Query hooks for the workflow-engine admin API. The routes are built
 * in parallel under /api/workflow/admin/** — these hooks hit them by URL string
 * (no server imports) so they compile even before the routes land.
 *
 * Every endpoint returns the canonical ApiResponse<T> envelope.
 * -------------------------------------------------------------------------- */

/** Canonical API envelope used across the workflow admin endpoints. */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface WorkflowProcess {
  id: number;
  processKey: string;
  name: string;
  description: string | null;
  objectType: string;
  revision: number;
  enabled: boolean;
  active: boolean;
}

export type AssigneeType = 'PERSON' | 'ROLE' | 'GROUP';

export interface WorkflowStep {
  id: number;
  stepKey: string;
  name: string;
  sequence: number;
  stepType: string;
  requiresApproval: boolean;
  assigneeType: AssigneeType | null;
  assigneeRef: string | null;
  onApproveStepKey: string | null;
  onRejectStepKey: string | null;
  terminalStatus: string | null;
}

export interface WorkflowGroup {
  id: number;
  groupKey: string;
  name: string;
  memberCount: number;
}

export interface WorkflowGroupMember {
  id: number;
  userId: number;
  name: string;
  email: string;
}

/** Query key factory — keeps cache keys consistent across hooks. */
export const workflowKeys = {
  processes: ['workflow-admin', 'processes'] as const,
  steps: (processId: number) => ['workflow-admin', 'steps', processId] as const,
  groups: ['workflow-admin', 'groups'] as const,
  groupMembers: (groupId: number) => ['workflow-admin', 'group-members', groupId] as const,
};

/** Unwrap an ApiResponse<T> from a fetch Response, throwing on failure. */
async function unwrap<T>(res: Response): Promise<T> {
  const json = (await res.json()) as ApiResponse<T>;
  if (!res.ok || !json.success) {
    throw new Error(json.error ?? 'Request failed');
  }
  return json.data as T;
}

const JSON_HEADERS = { 'Content-Type': 'application/json' } as const;

/* ------------------------------------------------------------------ Processes */

export function useWorkflowProcesses() {
  return useQuery<WorkflowProcess[]>({
    queryKey: workflowKeys.processes,
    queryFn: async () => unwrap<WorkflowProcess[]>(await fetch('/api/workflow/admin/processes')),
    staleTime: 30_000,
  });
}

export interface CreateProcessInput {
  processKey: string;
  name: string;
  description?: string;
  objectType: string;
}

export function useCreateProcess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateProcessInput) =>
      unwrap<WorkflowProcess>(
        await fetch('/api/workflow/admin/processes', {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify(input),
        }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.processes });
    },
  });
}

export type ProcessPatch = Partial<
  Pick<WorkflowProcess, 'name' | 'description' | 'enabled' | 'active'>
>;

/**
 * Patch a process. Optimistically updates the cached process row (used by the
 * enabled/active toggles) and rolls back on error.
 */
export function useUpdateProcess() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: number; patch: ProcessPatch }) =>
      unwrap<WorkflowProcess>(
        await fetch(`/api/workflow/admin/processes/${id}`, {
          method: 'PATCH',
          headers: JSON_HEADERS,
          body: JSON.stringify(patch),
        }),
      ),
    onMutate: async ({ id, patch }) => {
      await queryClient.cancelQueries({ queryKey: workflowKeys.processes });
      const previous = queryClient.getQueryData<WorkflowProcess[]>(workflowKeys.processes);
      if (previous) {
        queryClient.setQueryData<WorkflowProcess[]>(
          workflowKeys.processes,
          previous.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        );
      }
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(workflowKeys.processes, context.previous);
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.processes });
    },
  });
}

/* ---------------------------------------------------------------------- Steps */

export function useProcessSteps(processId: number | null) {
  return useQuery<WorkflowStep[]>({
    queryKey: processId != null ? workflowKeys.steps(processId) : ['workflow-admin', 'steps', 'idle'],
    queryFn: async () =>
      unwrap<WorkflowStep[]>(await fetch(`/api/workflow/admin/processes/${processId}/steps`)),
    enabled: processId != null,
    staleTime: 15_000,
  });
}

export interface CreateStepInput {
  stepKey: string;
  name: string;
  sequence: number;
  stepType: string;
  requiresApproval?: boolean;
  assigneeType?: AssigneeType | null;
  assigneeRef?: string | null;
  onApproveStepKey?: string | null;
  onRejectStepKey?: string | null;
  terminalStatus?: string | null;
}

export function useCreateStep(processId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateStepInput) =>
      unwrap<WorkflowStep>(
        await fetch(`/api/workflow/admin/processes/${processId}/steps`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify(input),
        }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.steps(processId) });
    },
  });
}

export type StepPatch = Partial<Omit<WorkflowStep, 'id'>>;

export function useUpdateStep(processId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, patch }: { id: number; patch: StepPatch }) =>
      unwrap<WorkflowStep>(
        await fetch(`/api/workflow/admin/steps/${id}`, {
          method: 'PATCH',
          headers: JSON_HEADERS,
          body: JSON.stringify(patch),
        }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.steps(processId) });
    },
  });
}

export function useDeleteStep(processId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) =>
      unwrap<{ id: number }>(
        await fetch(`/api/workflow/admin/steps/${id}`, { method: 'DELETE' }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.steps(processId) });
    },
  });
}

/* --------------------------------------------------------------------- Groups */

export function useWorkflowGroups() {
  return useQuery<WorkflowGroup[]>({
    queryKey: workflowKeys.groups,
    queryFn: async () => unwrap<WorkflowGroup[]>(await fetch('/api/workflow/admin/groups')),
    staleTime: 30_000,
  });
}

export function useGroupMembers(groupId: number | null) {
  return useQuery<WorkflowGroupMember[]>({
    queryKey:
      groupId != null
        ? workflowKeys.groupMembers(groupId)
        : ['workflow-admin', 'group-members', 'idle'],
    queryFn: async () =>
      unwrap<WorkflowGroupMember[]>(
        await fetch(`/api/workflow/admin/groups/${groupId}/members`),
      ),
    enabled: groupId != null,
    staleTime: 15_000,
  });
}

export function useAddGroupMember(groupId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: number) =>
      unwrap<WorkflowGroupMember>(
        await fetch(`/api/workflow/admin/groups/${groupId}/members`, {
          method: 'POST',
          headers: JSON_HEADERS,
          body: JSON.stringify({ userId }),
        }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.groupMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: workflowKeys.groups });
    },
  });
}

export function useRemoveGroupMember(groupId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (userId: number) =>
      unwrap<{ userId: number }>(
        await fetch(`/api/workflow/admin/groups/${groupId}/members?userId=${userId}`, {
          method: 'DELETE',
        }),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workflowKeys.groupMembers(groupId) });
      queryClient.invalidateQueries({ queryKey: workflowKeys.groups });
    },
  });
}
