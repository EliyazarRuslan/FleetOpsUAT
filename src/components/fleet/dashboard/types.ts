export interface WorkItem {
  vehicleNumber: string;
  model?: string;
  customer?: string;
  cce?: string;
  days?: number | null;
  recallDate?: string;
}

export interface DashboardData {
  totalVehicles: number;
  assignedVehicles: number;
  idleVehicles: number;
  kpis: {
    accidents: { total: number; active: number; recoverable: number; nonClaimable: number; avgDaysInWs: number; longStay: number };
    lta: { total: number; overdue: number; dueSoon: number; ok: number };
    servicing: { total: number; notDue: number; dueSoon: number; servicingDue: number; overdue: number };
    vep: { total: number; needInstall: number; completed: number };
    avp: { total: number; overdue: number; dueSoon: number };
    recalls: { total: number; unbooked: number };
  };
  charts: {
    statusDistribution: { name: string; value: number }[];
    topModels: { name: string; count: number }[];
    replacementPool: { status: string; count: number; avgDaysOut: number }[];
    cceWorkload: { cce: string; vehicles: number; svcOverdue: number; svcCritical: number }[];
  };
  worklists: {
    servicingOverdue: WorkItem[];
    recallsUnbooked: WorkItem[];
    avpOverdue: WorkItem[];
    ltaOverdue: WorkItem[];
  };
}
