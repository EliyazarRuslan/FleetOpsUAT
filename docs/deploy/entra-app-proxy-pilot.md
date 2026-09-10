# Pilot runbook — publish `/m` on the Microsoft-supplied hostname

Smallest possible first deployment: **no DNS record, no TLS certificate, no
custom domain, no firewall change.** Microsoft supplies a
`*.msappproxy.net` hostname with a managed certificate; we publish onto that,
run five drivers against UAT for two weeks, then decide whether to add a
`goldbell.com.sg` name.

The full production deployment (custom domain, cert, PROD migrations) is in
[`entra-app-proxy.md`](entra-app-proxy.md). Do this one first.

Target for the pilot is the **UAT** app server `10.88.0.69`, not production.

**Which port:** `4010` is the plain `npm run dev` / direct-Node port. Where the
server runs the IIS + ARR setup in [`../../iis/web.config`](../../iis/web.config),
the Next standalone backend listens on **`127.0.0.1:4011`** and IIS reverse-proxies
to it. Confirm which applies on the target server (`pm2 status`, or check for an
IIS site pointed at the `iis/` folder) and use that port throughout. Examples
below use `4011`.

**Co-hosted sites:** point the connector **directly at the Node backend**, never
at an IIS binding. Adding an IIS hostname binding risks a catch-all that hijacks
other sites on the box; going straight to Node means IIS is never touched and
other sites cannot be affected. Trade-off in Phase 4.

---

## Phase 0 — pre-checks

Run these before asking IT for anything; each one is a question they will ask.

### 0.1 Role

Publishing App Proxy needs **Application Administrator** or **Global
Administrator**. **Cloud Application Administrator is not sufficient** —
Microsoft excludes App Proxy from that role. The connector installer also
prompts for one of these accounts at registration time, so the same grant
covers both the install and the publish.

Check yours: Entra admin centre → **Roles & admins** → search your name.

### 0.2 Outbound connectivity from the app server

The connector needs outbound 443. Nothing inbound. On `10.88.0.69`, in
PowerShell:

    Test-NetConnection login.microsoftonline.com -Port 443
    Test-NetConnection login.windows.net -Port 443

`TcpTestSucceeded : True` on both means you are set. If either fails, the one
firewall request needed is **outbound** 443 to:

    *.msappproxy.net
    login.microsoftonline.com
    login.windows.net
    *.servicebus.windows.net
    ctldl.windowsupdate.com        (certificate revocation lists, port 80)

### 0.3 Server prerequisites

| Requirement | Check |
|---|---|
| Windows Server 2019 or later, 64-bit | `Get-ComputerInfo \| Select OsName, OsArchitecture` |
| .NET Framework 4.7.2+ | `(Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\NET Framework Setup\NDP\v4\Full').Release` — 461808 or higher |
| TLS 1.2 enabled | Default on 2019+; confirm no policy disabled it |
| Domain join | **Not** required |

### 0.4 Check for an existing connector first

Entra admin centre → **Enterprise applications** → **Private Network
connectors**.

If a connector group already exists and shows **Active**, Goldbell already runs
this and the install phase can be skipped — publish to the existing group
instead. Confirm with IT that reusing it is acceptable before doing so.

---

## Phase 1 — install the connector

### 1.1 Download

Entra admin centre (`entra.microsoft.com`) →
**Enterprise applications** → **Private Network connectors** →
**Download connector service**

Accept the licence terms; the download begins. The file is
`MicrosoftEntraPrivateNetworkConnectorInstaller.exe` (older builds:
`AADApplicationProxyConnectorInstaller.exe` — same product, renamed).

The installer is generic; it binds to our tenant during registration in 1.2.
Download it **on the server** where it will run, or copy it across — do not
download from a workstation and expect a different machine to be registered.

### 1.2 Install

Run the installer **as Administrator** on `10.88.0.69`.

It will prompt for an Entra sign-in to register the connector. Use an account
holding **Application Administrator** or **Global Administrator** (0.1). This
sign-in is one-time registration only — no credential is stored.

Two Windows services are installed:

    Microsoft Entra private network connector
    Microsoft Entra private network connector Updater

The Updater keeps the connector patched automatically. Leave both on
**Automatic** start.

### 1.3 Confirm registration

Back in **Private Network connectors**, the new connector appears with status
**Active** within a minute or two. If it stays inactive, check 0.2 — outbound
443 is the usual cause.

### 1.4 Connector group

Create a group so the pilot is isolated from any future publishing:

**Private Network connectors** → **New connector group** → name `FleetOps` →
assign this connector to it.

> **Production note:** a single connector is a single point of failure — if the
> server reboots for patching, `/m` is down. Install a **second** connector on
> another Windows machine in the same group before going to production. Not
> required for the pilot.

---

## Phase 2 — internal hostname alias

App Proxy addresses the backend by its **internal URL**. We give it a dedicated
alias so the host allow-list has a stable name to match that LAN browsers never
use.

On `10.88.0.69`, add to `C:\Windows\System32\drivers\etc\hosts`:

    127.0.0.1    fleetops-mobile.internal

Confirm:

    ping fleetops-mobile.internal          # resolves to 127.0.0.1
    curl.exe -sI http://fleetops-mobile.internal:4011/m    # 200

**Do not** reuse `fleetopsuat.goldbell.com.sg` as the internal URL. That name is
used by LAN browsers; putting it in `MOBILE_PUBLIC_HOSTS` would gate the LAN
dashboard for everyone in the office.

---

## Phase 3 — publish the application

Entra admin centre → **Enterprise applications** → **New application** →
**Add an on-premises application**

| Field | Value |
|---|---|
| Name | `FleetOps Mobile (UAT Pilot)` |
| Internal URL | `http://fleetops-mobile.internal:4011` |
| External URL | leave the default Microsoft supplies |
| Pre Authentication | **Passthrough** |
| Connector Group | `FleetOps` |
| Backend Application Timeout | **Long** |
| Translate URLs in Headers | **No** |
| Translate URLs in Application Body | **No** |
| Use HTTP-Only Cookie / Secure Cookie | leave defaults |

Save. Microsoft assigns an external URL of the form:

    https://fleetopsmobileuatpilot-goldbellcorp.msappproxy.net

**Record that hostname exactly** — it goes into `MOBILE_PUBLIC_HOSTS` next.

Publish **one** application. Do not publish the dashboard.

Because pre-authentication is Passthrough, no users need assigning — Entra does
not authenticate anyone. Sign-in is handled entirely by FleetOps.

---

## Phase 4 — application configuration

On `10.88.0.69`, in `.env.local`:

    MOBILE_PUBLIC_HOSTS=<the msappproxy hostname from Phase 3>,fleetops-mobile.internal
    MOBILE_JWT_SECRET=<32+ random chars, different from JWT_SECRET>

Both hostnames must be listed: the external name is what browsers send, and the
internal alias covers the case where App Proxy rewrites `Host`.

Generate the secret on the server rather than pasting one from elsewhere:

    node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"

Then restart FleetOps.

**Two consequences to expect:**

1. Setting `MOBILE_JWT_SECRET` where it was previously unset invalidates every
   existing mobile session. Drivers sign in once more. Queued offline items that
   receive a 401 are re-queued on the next login — no data loss.
2. Until `MOBILE_PUBLIC_HOSTS` is set, gating is **off** and the public hostname
   would serve the whole application. Set it in the same change as the publish,
   never after.

Migrations (`scripts/add-users-lockout.ts`, `scripts/add-login-events.ts`) were
already applied to UAT on 2026-09-09. No database work is needed for the pilot.

### Bypassing IIS — what it costs

Pointing the connector at Node directly means IIS never sees the request, so the
`X-Forwarded-Proto: https` that `iis/web.config` injects is absent. That header is
what `isHttpsRequest()` (`src/lib/auth.ts`) reads to decide whether the session
cookie carries `Secure`.

App Proxy normally sends the header itself. Verify at 5.6. If the cookie comes
back without `Secure`, change the published internal URL to `https://` (requires
a certificate the connector trusts) rather than routing through IIS.

Restarting FleetOps restarts only the Node process. IIS and any other sites on the
server are unaffected.

---

## Phase 5 — verification

Run every check and record the result. `$H` is the msappproxy hostname.

### 5.1 The allow-list

    curl -sI  https://$H/                       # 307 -> /m
    curl -sI  https://$H/m                      # 200
    curl -sI  https://$H/login                  # 404
    curl -sI  https://$H/settings               # 404
    curl -s   https://$H/api/settings/users     # {"success":false,"error":"Not found"}
    curl -sI  https://$H/api/mobile/auth/login  # 404
    curl -sI  https://$H/sw.js                  # 200

### 5.2 Spoofed headers must not loosen the gate

    curl -sI -H 'X-Forwarded-Host: 10.88.0.69'          https://$H/settings   # 404
    curl -sI -H 'X-Forwarded-Host: not-listed.example'  https://$H/settings   # 404
    curl -sI https://$H/api/settings/users/5.png                              # 404

### 5.3 LAN is unaffected

    curl -sI https://fleetopsuat.goldbell.com.sg:4010/settings   # 307 -> /login

If this returns 404, the internal alias was set wrong — Phase 2.

### 5.4 Client IP — the go/no-go

Sign in once from a phone **on mobile data**, then:

    SELECT TOP 1 ip, host FROM fc_login_events ORDER BY occurred_at DESC;

`ip` must be the phone's public IP.

> **If `ip` shows `127.0.0.1`, `::1`, or the connector's address, stop the
> pilot.** It means App Proxy is not forwarding the client address on this
> tenant, so the per-IP rate limiter would treat every driver as one client and
> throttle them all together. Raise it before continuing.

`host` should show the msappproxy hostname.

### 5.5 Lockout

On a disposable test account: 5 wrong passwords, then the **correct** password
→ still 401. Wait 60 seconds → succeeds. Settings → Users shows the lock while
it is active.

### 5.6 Cookie security

    curl -sI https://$H/m | findstr /I "set-cookie strict"

`fleetops_token` must carry `Secure`. If absent, App Proxy is not sending
`x-forwarded-proto: https` — set the internal URL to `https://` instead.

---

## Phase 6 — pilot operation

- Five named drivers only. Everyone else stays LAN-only.
- Two weeks.
- Review sign-in activity daily:

      SELECT ip, COUNT(*) AS attempts, MIN(occurred_at) AS first_seen, MAX(occurred_at) AS last_seen
      FROM fc_login_events
      WHERE occurred_at > DATEADD(minute, -15, GETDATE())
        AND outcome IN ('bad_password', 'unknown_user', 'rate_limited')
      GROUP BY ip HAVING COUNT(*) > 20
      ORDER BY attempts DESC;

- Record: sessions per driver, jobs submitted from the field, incidents, and any
  failed sign-ins that were not the drivers themselves.

---

## Rollback

**To cut external access immediately:**

Entra admin centre → **Enterprise applications** → `FleetOps Mobile (UAT Pilot)`
→ **Properties** → **Enabled for users to sign-in?** → **No** → Save.

Takes effect at once. Nothing on the Goldbell network changes.

**To remove entirely:**

1. Delete the enterprise application in Entra
2. Uninstall both connector services from the app server
3. Remove `MOBILE_PUBLIC_HOSTS` from `.env.local` and restart
4. Remove the hosts-file alias

Leave `MOBILE_JWT_SECRET` in place — removing it would invalidate mobile
sessions again for no benefit.

---

## After a successful pilot

Move to [`entra-app-proxy.md`](entra-app-proxy.md) for production:

1. Custom domain `fleetops-m.goldbell.com.sg` — TLS cert upload + CNAME to the
   `*.msappproxy.net` target
2. Second connector for failover
3. PROD migrations on CRMDB01V — needs sign-off and a DBA login; `WriteUser`
   holds no DDL grant
4. `MOBILE_JWT_SECRET` on the production server
5. Retention job for `fc_login_events` (90 days proposed — confirm with IT)
6. Phase B hardening backlog — `entra-app-proxy.md` §6
