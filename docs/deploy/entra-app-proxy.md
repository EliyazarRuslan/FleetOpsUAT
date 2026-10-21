# Publishing `/m` through Microsoft Entra Application Proxy (passthrough)

Field staff (CCR / SRT) sign in with username + password — they hold no Entra
accounts — so Application Proxy runs in **passthrough** pre-authentication.
That means: no inbound firewall ports and no direct path to 10.88.x / CRMDB01V,
but also **no Entra login and no WAF in front of the app**. The app code is the
only guard. This runbook lists what must be true before the first publish.

## 1. App-side prerequisites (Phase A, this repo)

| Control | Where | Verify |
|---|---|---|
| Host allow-list — public hostname serves only `/m`, `/api/mobile/**` (minus legacy `/api/mobile/auth/login`), the vendor quotation portal `/v` + `/api/vendor/**` (own username/password login and cookie), `/api/auth/{login,logout,sso,sso/callback}`, two cookie-gated lookups the console calls (`/api/fleet/vehicle-lookup`, `/api/lta-inspections/**`), uploads, statics | `src/proxy.ts` + `src/lib/public-host.ts`, env `MOBILE_PUBLIC_HOSTS` | `curl -sI https://<public-host>/settings` → 404; `/m` → 200; `/api/mobile/auth/login` → 404 |
| Web / mobile JWT isolation, `alg` pinned, cross-type tokens rejected, web sessions need a real session shape | `src/lib/jwt-secrets.ts`, `src/lib/auth.ts`, `src/lib/mobile-auth.ts` | server refuses to start when `MOBILE_JWT_SECRET` missing or equal to `JWT_SECRET` |
| Brute-force lockout (5→1 min, 8→5 min, 10→30 min, 15→admin unlock) | `src/lib/login-lockout.ts`, `POST /api/auth/login` | 5 wrong passwords → 6th correct one still 401 for 60 s |
| Login audit trail | `fc_login_events` | `SELECT TOP 20 * FROM fc_login_events ORDER BY occurred_at DESC` |
| Admin unlock | Settings → Users → user → "Sign-in lock" → Unlock (admin password reset also clears the lock) | clears `failed_login_count`, `locked_until` |
| Rate-limit keys use the rightmost `X-Forwarded-For` hop | `src/lib/client-ip.ts` | see §5 |
| HSTS, CSP, frame/nosniff headers | `src/proxy.ts` `addSecurityHeaders` (already in place) | `curl -sI https://<public-host>/m \| grep -i strict` |

## 2. Database migrations (idempotent; run BEFORE deploying the build)

    npx tsx scripts/add-users-lockout.ts    # users.failed_login_count, users.locked_until
    npx tsx scripts/add-login-events.ts     # fc_login_events

Run on UAT (GBWH03V / GBCR_Platform) first, then PROD (CRMDB01V) **only with
explicit sign-off** (AGENTS.md). Both scripts read `.env.local` and issue DDL
through `getPool()` — on PROD, where WriteUser holds only DML grants (below),
run them with a DBA login in `.env.local` for that one invocation, or hand the
DBA the T-SQL bodies to execute directly.

**Retention (PDPA):** `fc_login_events` holds email, IP and user-agent and is
insert-only. Schedule a SQL Agent job (daily, off-peak) that loops
`DELETE TOP (5000) FROM fc_login_events WHERE occurred_at < DATEADD(day, -90, GETDATE())`
until it affects 0 rows; `IX_fc_login_events_occurred` supports it. 90 days is
the proposed window — confirm with IT.

**Detection query for IT (run ad hoc or wire to the SIEM):**

    SELECT ip, COUNT(*) AS attempts, MIN(occurred_at) AS first_seen, MAX(occurred_at) AS last_seen
    FROM fc_login_events
    WHERE occurred_at > DATEADD(minute, -15, GETDATE())
      AND outcome IN ('bad_password', 'unknown_user', 'rate_limited')
    GROUP BY ip HAVING COUNT(*) > 20
    ORDER BY attempts DESC;

`rate_limited` rows are written once per key per 15-minute window (first trip
only), so they mark *when* a limiter fired, not how many requests it absorbed.
The `host` column holds the matched public hostname when the request came
through the public edge, otherwise the raw `Host` header — never a
client-supplied `X-Forwarded-Host`.

Least privilege (DBA, T-SQL on CRMDB01V): `WriteUser` = `db_datareader` +
`db_datawriter` on `GBCR_Platform` only; `ReadUser` = `db_datareader` only; the
Prisma `DATABASE_URL` login follows the WriteUser rule. No `db_owner`, no
server roles, no `EXECUTE` on `xp_*`. PROD must **not** reuse ReadUser for both
`DB_USER` and `PLATFORM_USER` the way dev `.env.local` does.

## 3. Environment (`.env.local` on the app server)

    MOBILE_PUBLIC_HOSTS=fleetops-m.goldbell.com.sg,fleetops-mobile.internal
    MOBILE_JWT_SECRET=<>=32 random chars, different from JWT_SECRET>
    PUBLIC_APP_URL=https://<internal LAN url>            # unchanged
    AZURE_AD_REDIRECT_URI=<unchanged>
    AZURE_AD_PUBLIC_REDIRECT_URI=https://<public-host>/api/auth/sso/callback

Register that same public reply URL in the Entra app registration. If
`AZURE_AD_PUBLIC_REDIRECT_URI` is omitted, it is derived as
`https://<first-non-internal MOBILE_PUBLIC_HOSTS host>/api/auth/sso/callback`.
LAN SSO keeps using `AZURE_AD_REDIRECT_URI` / `PUBLIC_APP_URL`. The signed
`state` JWT carries the exact `redirectUri` so the callback can return to the
App Proxy hostname even when Host is the internal alias.

Setting `MOBILE_JWT_SECRET` where it was previously blank invalidates every
existing mobile token: drivers sign in once more; queued offline items that
receive a 401 are re-queued on the next login (existing `/m` behaviour).

## 4. Application Proxy configuration (Entra admin centre)

1. **Connector** — install the Private Network Connector on the FleetOps app
   server itself (outbound 443 only). Put it in its own connector group.
2. **Internal URL** — `http://fleetops-mobile.internal:4010` (add a hosts-file /
   internal DNS alias for 127.0.0.1) or `https://…` if the app has a cert.
   **This alias is the real key.** App Proxy does not send `X-Forwarded-Host`
   (it adds `X-Forwarded-For` only and passes client headers through), so the
   gate fires on `Host`. The alias must be DEDICATED — never used by LAN
   browsers — and listed in `MOBILE_PUBLIC_HOSTS` alongside the public name.
   Reusing the UAT/PROD LAN hostname would either never gate public traffic
   (Host translation on) or lock the LAN dashboard (translation off).
3. **External URL** — custom domain `https://fleetops-m.goldbell.com.sg`
   (upload the TLS cert; add the CNAME to `*.msappproxy.net`).
4. **Pre-authentication** — *Passthrough*.
5. **Translate URLs in headers** — *No* preferred (original `Host` reaches the
   app). If IT insists on *Yes*, step 2's alias covers it.
6. **Translate URLs in application body** — *No*.
7. **Backend application timeout** — *Long* (photo/video uploads up to
   `VIDEO_MAX_BYTES`).
8. Do **not** publish a second application for the dashboard.

## 5. Pilot verification (do all, record results)

    # allow-list
    curl -sI https://fleetops-m.goldbell.com.sg/            # 307 → /m
    curl -sI https://fleetops-m.goldbell.com.sg/m           # 200
    curl -sI https://fleetops-m.goldbell.com.sg/login       # 404
    curl -sI https://fleetops-m.goldbell.com.sg/settings    # 404
    curl -s  https://fleetops-m.goldbell.com.sg/api/settings/users   # {"success":false,"error":"Not found"}
    curl -sI https://fleetops-m.goldbell.com.sg/api/mobile/auth/login   # 404
    curl -sI https://fleetops-m.goldbell.com.sg/sw.js       # 200
    # vendor quotation portal (same hostname, no VPN)
    curl -sI https://fleetops-m.goldbell.com.sg/v/login     # 200
    curl -sI https://fleetops-m.goldbell.com.sg/workshop    # 404 (staff side stays LAN/VPN)
    # vendor login POST must not be refused as cross-origin behind the proxy (expect 401, NOT 403)
    curl -s -X POST -H 'Origin: https://fleetops-m.goldbell.com.sg' -H 'Content-Type: application/json' \
      -d '{"username":"nobody@example.com","password":"wrong-password-123"}' \
      https://fleetops-m.goldbell.com.sg/api/vendor/auth/login
    # spoofed forwarded host must NOT loosen the gate (any candidate match = public edge)
    curl -sI -H 'X-Forwarded-Host: 10.88.0.69' https://fleetops-m.goldbell.com.sg/settings          # 404
    curl -sI -H 'X-Forwarded-Host: not-listed.example' https://fleetops-m.goldbell.com.sg/settings  # 404
    curl -sI https://fleetops-m.goldbell.com.sg/api/settings/users/5.png                            # 404
    # mobile SSO OAuth flow is reachable but unused by CCR/SRT — confirm it does not 500 and only redirects to Microsoft
    curl -sI https://fleetops-m.goldbell.com.sg/api/mobile/auth/sso/start | grep -iE "^HTTP|^location"   # 30x → login.microsoftonline.com
    # LAN unaffected
    curl -sI https://fleetopsuat.goldbell.com.sg:4010/settings   # 307 → /login (cookie gate as before)

Client IP: after one login from a phone on mobile data, check
`SELECT TOP 1 ip, host FROM fc_login_events ORDER BY occurred_at DESC`. `ip`
must be the phone's public IP, **not** 127.0.0.1 / the connector. If it is the
connector, App Proxy is not forwarding `X-Forwarded-For` on this tenant —
stop the pilot; per-IP rate limiting would then throttle all drivers as one.
Also capture one raw header sample (`console.log` the `x-forwarded-for` value
in a temporary debug build, or tcpdump on the connector host) and record it
here: if BOTH App Proxy and a DMZ proxy append hops, the rightmost hop becomes
the App Proxy egress, not the driver, and `getClientIp` must be taught how
many trusted hops to skip before lockout/rate limits can be relied on.

Lockout: 5 wrong passwords on a test account → correct password still 401 →
wait 60 s → succeeds. Settings → Users shows the lock while active.

Cookie: `fleetops_token` must carry `Secure` on the public host
(`x-forwarded-proto: https` from App Proxy). If missing, set the internal URL
to https.

## 5b. UAT mirror (same route as live, no VPN)

UAT gets its **own** App Proxy application, configured exactly like live
(`fleetopsmobile-goldbellcorp.msappproxy.net`), pointing at the UAT server
(10.88.0.69, `fleetopsuat.goldbell.com.sg:4010`). No code change: once
`MOBILE_PUBLIC_HOSTS` is set, the WhatsApp job links (`/api/runner/link`)
switch from the VPN-only UAT URL to the public host.

Entra admin centre (Application Administrator — whoever published live):

1. Enterprise applications → New → On-premises application, name `FleetOps Mobile UAT`.
2. Internal URL `https://fleetops-mobile-uat.internal:4010/` — add `127.0.0.1 fleetops-mobile-uat.internal`
   to the UAT server hosts file and install a Private Network Connector there (own connector group).
   UAT's cert names `fleetopsuat.goldbell.com.sg`, so turn **off** "Validate Backend TLS/SSL Certificate".
3. External URL e.g. `https://fleetopsmobileuat-goldbellcorp.msappproxy.net/`.
4. Passthrough, Translate URLs in headers *No*, in body *No*, Backend timeout *Long* — copy live's app.

UAT `.env.local` (then restart; no rebuild needed for these):

    MOBILE_PUBLIC_HOSTS=fleetopsmobileuat-goldbellcorp.msappproxy.net,fleetops-mobile-uat.internal
    MOBILE_JWT_SECRET=<if not set already: >=32 random chars, different from JWT_SECRET>
    AZURE_AD_PUBLIC_REDIRECT_URI=https://fleetopsmobileuat-goldbellcorp.msappproxy.net/api/auth/sso/callback
    AZURE_AD_PUBLIC_MOBILE_REDIRECT_URI=https://fleetopsmobileuat-goldbellcorp.msappproxy.net/api/mobile/auth/sso/callback
    PORTAL_PUBLIC_URL=https://fleetopsmobileuat-goldbellcorp.msappproxy.net

Register both reply URLs in the Entra app registration (Authentication blade).
LAN users keep `https://fleetopsuat.goldbell.com.sg:4010` unchanged. Verify with
§5 against the UAT external URL; CCRs re-add the home-screen icon from the new URL.

## 6. Known limitations (Phase B backlog)

- Microsoft SSO from the public hostname uses `AZURE_AD_PUBLIC_REDIRECT_URI`
  (or the first non-`.internal` entry in `MOBILE_PUBLIC_HOSTS`) and carries that
  exact reply URL in the signed `state` JWT. Register the same URI in Entra.
  LAN continues to use `AZURE_AD_REDIRECT_URI` / `PUBLIC_APP_URL`.
- No device binding / token versioning yet: a stolen 30-day mobile token stays
  valid until the user is deactivated or the secret rotates.
- Lockout is keyed on the account: anyone who knows a driver's email can lock
  it for up to 30 min, and permanently after 15 failures. The per-IP limiter
  (5 / 15 min, keyed on the forwarded client IP) is the only brake. Temporary
  locks clear themselves; only the permanent state needs the admin Unlock.
- Microsoft SSO sign-in does not consult `locked_until` (SSO is strong auth
  and is LAN-only in Phase A), so a locked dashboard user can still enter via
  Entra on the LAN. Intentional; revisit if SSO is ever published.
- Rate limiter is per-process in-memory unless `REDIS_URL` is set (single app
  server today, so this is fine).
- The mobile SSO OAuth-code flow (`/api/mobile/auth/sso/start`, `/callback`)
  and the photo/location endpoints have no rate limiting beyond auth;
  `POST /api/mobile/auth/sso` (native id_token exchange) already has an
  IP-based limiter.
- SSO `state` JWTs (web + mobile start/callback, four `getStateSecret` copies)
  are signed with raw `JWT_SECRET`, carry no purpose claim, and are handed to
  unauthenticated callers. `verifyToken` now requires a real session shape so
  they cannot act as a cookie, but bind them properly in Phase B: add
  `purpose: 'sso-state'`, verify it positively in both callbacks, derive the key
  (HKDF over the web secret, info `sso-state`) via `jwt-secrets.ts`, pin
  `algorithms`, and collapse the four copies into one helper.
- Fourteen routes outside Phase A still parse `X-Forwarded-For` inline, most
  taking the LEFTMOST (client-controlled) hop: five under
  `src/app/api/runner/[token]/*`, `src/app/api/mobile/assignments/[id]/check-in`,
  the public `src/app/api/quotations/portal/[token]/submit` rate limit, and
  seven under `src/app/api/inspections/**` (store the raw header). Migrate them
  to `getClientIp` in Phase B so audit rows and limiter keys are consistent.
