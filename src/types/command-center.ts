export interface HeroMetric {
  label: string;
  value: number;
  detail: string;
  tone: 'neutral' | 'ready' | 'critical' | 'warning';
}

export interface DispatchItem {
  // react-doctor-disable-next-line react-doctor/no-unguarded-browser-global-at-module-scope -- `window` is a type property name (the dispatch time-window label), not a read of the browser global
  window: string;
  job: string;
  vehicle: string;
  customer: string;
  owner: string;
  status: string;
  jobId: string;
}

export interface BreakdownItem {
  id: string;
  vehicle: string;
  issue: string;
  severity: string;
  action: string;
  eta: string;
}

export interface ReplacementPoolItem {
  label: string;
  count: number;
  note: string;
}

export interface ExceptionQueueItem {
  id: string;
  title: string;
  count: number;
  description: string;
}

export interface LiveFeedEvent {
  id: string;
  timestamp: string;
  summary: string;
}

export interface CommandCenterData {
  heroMetrics: HeroMetric[];
  dispatchPulse: DispatchItem[];
  breakdownDesk: BreakdownItem[];
  replacementPool: ReplacementPoolItem[];
  exceptionQueue: ExceptionQueueItem[];
  liveFeed: LiveFeedEvent[];
  refreshedAt: string;
}
