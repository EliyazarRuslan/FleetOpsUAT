# Performance Audit Notes

Record of performance decisions already implemented in FleetOps. Rationale, not a backlog.
Labels `P#` for reference.

### P1 #1: Read/write pool split
Operational reads + dashboards run on a dedicated read pool (`getReadPool()`, ReadUser) separate
from the write pool (`getPool()`, WriteUser). Keeps heavy dashboard aggregation off the
mutation path and lets the two scale/lock independently. Both pools cached on `globalThis`
(max 10, idle 30s) so serverless-style module reloads don't open new connections per request.

### P1 #2: Dashboard in-process cache
Management / admin / traffic-recovery dashboards cache aggregation results in-process, keyed by
the full filter combo (period + from/to + branch). 60s TTL (30s for the more volatile
traffic-recovery board). A cache miss rebuilds once and is shared across concurrent callers, so
a popular dashboard doesn't fan out N identical heavy queries.

### P1 #3: Vehicle-master cascade + indexes (commit f7aa7f8)
Vehicle status changes cascade through `changeVehicleStatus()` into the canonical
`vehicle_statuses` store with supporting indexes, removing repeated full-table status derivation.
Killed N+1 lookups on hot list/dashboard paths and added caching where the same lookup repeated
within a request.

### P1 #4: Render-churn reduction (commit f7aa7f8 + react-doctor pass)
Removed inline object/array props and unstable refs that forced cascading re-renders; hoisted
static values (e.g. chart `GRID_LINES`) out of render bodies. Handler-only state that never
renders is being migrated to `useRef` to avoid needless re-renders (in progress — see
`UX_AUDIT_REPORT.md`).

### P1 #5: Parallel aggregation
Dashboard/analytics endpoints issue independent aggregations with `Promise.all` rather than
sequential awaits, so wall-clock is the slowest single query, not the sum.

### P1 #6: Bundle considerations (open)
`recharts`, `leaflet`/`leaflet.heat`, and `xlsx` are heavyweight. Export (`xlsx`) is server-side
only. Map/chart-heavy routes are candidates for dynamic `import()` if first-load JS regresses —
not yet measured against the App Router budget. Tracked, not done.
