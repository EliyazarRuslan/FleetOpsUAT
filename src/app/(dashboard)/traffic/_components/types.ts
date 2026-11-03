export interface DriverJob {
  id: string;
  title: string;
  jobType: string;
  status: string;
  priority: string;
  time: string;
  vehicle: string;
  replacement: string | null;
  driverType: string | null;
  branchCode: string | null;
}

export interface Driver {
  name: string;
  totalJobs: number;
  completed: number;
  incentiveEarned: number;
  inProgress: number;
  pending: number;
  jobs: DriverJob[];
}

export interface UnassignedJob {
  id: string;
  title: string;
  jobType: string;
  status: string;
  vehicle: string;
}

export interface TrafficSummaryCounts {
  totalJobs: number;
  totalDrivers: number;
  unassignedCount: number;
  completedCount: number;
}

export interface TrafficData {
  date: string;
  dateLabel: string;
  drivers: Driver[];
  unassigned: UnassignedJob[];
  summary: TrafficSummaryCounts;
}
