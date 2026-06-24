# Workshop Quotation Portal — Public Exposure (Option A: DMZ Reverse Proxy)

How to make the workshop quotation portal reachable by external workshops (no
Goldbell VPN, no Goldbell account) while the rest of FleetOps stays VPN-only.

_For infra + security teams. App-side pieces are already in the repo._

## Problem

FleetOps is internal/VPN-only. Workshops are external and must submit
quotations. Solution: expose **only the 3 portal paths** publicly via a DMZ
reverse proxy. Access control on that surface = the per-job token (32 random
bytes, 7-day expiry, single workshop job). Everything else → 403.

## Architecture

```
Workshop (public internet, no VPN)
      │  https://quote.goldbell.com.sg/q/<token>
      ▼
DMZ reverse proxy (nginx)  ── allow-lists ONLY the 3 portal paths
      │  (internal network)
      ▼
FleetOps app (VPN side, unchanged)  ──►  GBCR_Platform DB (internal)
```

## Public surface (allow-list) — nothing else

| Path | Method | Purpose |
|------|--------|---------|
| `/q/<token>` | GET | portal page |
| `/api/quotations/portal/<token>` | GET | job context |
| `/api/quotations/portal/<token>/submit` | POST | submit quotation |
| `/_next/static/*`, `/goldbell-group-logo.svg`, `/favicon.ico` | GET | page assets (immutable, no data) |
| **`/api/quotations/portal` (mint)** | POST | **BLOCKED — staff only** |
| everything else | — | **BLOCKED (403)** |

## Steps

1. **DNS** — public record `quote.goldbell.com.sg` → DMZ proxy public IP.
2. **TLS cert** for `quote.goldbell.com.sg` on the proxy.
3. **Proxy** — deploy `deploy/quotation-portal.nginx.conf`:
   - set `upstream` to the real internal app `host:port`,
   - set the cert paths,
   - reload nginx.
   It strips inbound cookies, forwards `X-Forwarded-For`, rate-limits, and
   403s everything outside the allow-list.
4. **Network** — allow the DMZ proxy host → internal app `host:port` only.
   The internal app stays non-routable from the public internet.
5. **App env** — set on the FleetOps app:
   ```
   PORTAL_PUBLIC_URL=https://quote.goldbell.com.sg
   ```
   Minted `/q/<token>` links then use the public host. (Runner links keep using
   the internal `NEXT_PUBLIC_APP_URL` — separate var, unchanged.)
6. **DB migration** (one-time, for PDF persistence):
   ```
   DOTENV_CONFIG_PATH=.env.local tsx -r dotenv/config scripts/add-quotation-portal-columns.ts
   ```

## Security checklist

- [ ] Proxy allow-list verified: only the 3 paths + assets reach the app; mint + all else 403.
- [ ] Inbound cookies stripped at proxy (`proxy_set_header Cookie ""`).
- [ ] `X-Forwarded-For` forwarded so the app rate limiter keys on real client IP.
- [ ] Rate limiting active (proxy zone + app `qportal-submit:<ip>`, 5/15min fail-open).
- [ ] HSTS + `X-Frame-Options DENY` + `X-Content-Type-Options nosniff` (proxy + app both set them).
- [ ] **Upload AV/MIME scanning** on submit (PDF/images, ≤15MB) — add a WAF/AV step; the app validates type+size but does not virus-scan.
- [ ] Token hygiene: 7-day expiry, single-job scope. Consider shorter expiry / optional PIN for sensitive jobs.
- [ ] `/api/files/*` is **not** in the allow-list — workshops upload, they don't read files back. Keep it blocked unless a "view my PDF" need arises.
- [ ] Distinct subdomain so public traffic is isolated + auditable in logs.

## Test

1. Staff (VPN): Quotations → **Request from Workshop** → pick job → **Get link** → copy.
2. External (off-VPN / mobile data): open the `https://quote.goldbell.com.sg/q/<token>` link → submit line items + PDF.
3. Confirm it lands as a **PENDING** quotation in FleetOps + enters approval.
4. Negative: `https://quote.goldbell.com.sg/` and `.../api/quotations/portal` (mint) must return **403**.

## Rollback

Disable the public DNS record or stop the proxy. The portal becomes
unreachable; FleetOps internal is unaffected. No app redeploy needed.

## Defense-in-depth already in the app

- `next.config.ts` sets hardening headers on `/q/*` + `/api/quotations/portal/*`.
- `submit` route IP-rate-limits (also throttles token-guessing) and validates file type/size.
- Portal routes are path-isolated; the mint endpoint requires staff auth and is never public.
