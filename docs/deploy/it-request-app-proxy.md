# IT request — publish FleetOps mobile console via Entra Application Proxy

**Requester:** Eliyazar (FleetOps)
**Date:** 2026-09-09
**Tenant:** Goldbell Corporation Pte Ltd (`6ab08777-0e0a-4b6f-b5cf-bef4509b03d2`)

## What we need and why

CCR and SRT field staff must reach the FleetOps mobile console (`/m`) from their
phones on mobile data — recovery jobs, breakdown reports, photo and video
evidence capture. Today the app is LAN-only, so field work is recorded on paper
or WhatsApp and re-keyed later.

**Field staff must not need a VPN client.** They are on personal phones, they
hold no Entra accounts, and they sign in to FleetOps with a username and
password held in the application's own `users` table.

We are asking to publish **only** `/m` and the APIs it calls. The dashboard,
settings, and every other surface stay LAN-only, enforced in the application
itself (see "What we have already built").

## Why Application Proxy over the alternatives

We evaluated four options and verified the facts in the Azure portal:

| Option | Why not |
|---|---|
| Azure Application Gateway | No VPN gateway and no ExpressRoute circuit exists — Azure has no path to the on-prem network. Verified 2026-09-09, "No virtual network gateways match your filters" across all subscriptions. |
| AWS ALB | Not verified whether an AWS-to-on-prem link exists; if none, it needs the same VPN build as Azure. Either way it requires network work that Application Proxy does not. |
| Cloudflare Tunnel | New vendor terminating TLS on staff credentials and evidence photos; also caps request bodies at 100 MB, which collides with our 100 MB video limit. |
| **Entra Application Proxy** | **Chosen.** Tenant already licensed, no inbound firewall change, no tunnel to build. |

Application Proxy's connector makes **outbound 443 connections only**. No
inbound firewall port, no change to the Sophos edge, no route to the on-prem
network is exposed. This is the same architectural pattern as Microsoft Entra
Connect, which is already running in this environment and syncing hourly.

## What we are asking for

### 1. Application Administrator role (blocking)

Requester currently holds **Cloud Application Administrator**, which explicitly
**excludes** Application Proxy configuration. We need either:

- **Application Administrator** granted to `eliyazar@goldbell.com.sg`, or
- someone holding it to perform the publish steps below with us.

This is the item blocking all other progress.

### 2. Licensing confirmation

Tenant licence is confirmed as **Microsoft Entra ID P1** (verified on the Entra
Overview page).

Open question for our Microsoft reseller: with **passthrough** pre-authentication,
end users are never authenticated by Entra and hold no Entra identity. Is the
tenant P1 licence sufficient, or does Microsoft require per-user seats for the
field staff reaching the published app? Roughly 40-60 field users.

### 3. Connector installation

Install the **Microsoft Entra Private Network Connector** on the FleetOps
application server. Outbound 443 to `*.msappproxy.net` only. We suggest a
dedicated connector group.

### 4. Custom domain and certificate

- External URL: `https://fleetops-m.goldbell.com.sg`
- TLS certificate for that hostname (PFX, uploaded to Entra)
- DNS: CNAME `fleetops-m.goldbell.com.sg` to the `*.msappproxy.net` target Entra provides

### 5. Publish settings

| Setting | Value |
|---|---|
| Internal URL | `http://fleetops-mobile.internal:4010` (dedicated hosts alias on the app server) |
| External URL | `https://fleetops-m.goldbell.com.sg` |
| Pre-authentication | **Passthrough** |
| Translate URLs in headers | No |
| Translate URLs in application body | No |
| Backend application timeout | Long (video uploads up to 100 MB) |

Only one application is published. The dashboard is **not** published.

## What we have already built (security)

Passthrough means Entra does not authenticate the user and there is no WAF in
front, so the application is the only guard. That work is complete, reviewed,
merged, and running on UAT:

- **Host allow-list** — the public hostname serves only `/m`, `/api/mobile/**`,
  the auth endpoints the console calls, uploads and static assets. Every other
  path returns 404 on that hostname. LAN hostnames are unaffected.
- **Credential isolation** — mobile bearer tokens and dashboard session cookies
  are signed with separate secrets; a mobile token cannot become a dashboard
  session. The server refuses to start in production if this is misconfigured.
- **Brute-force lockout** — escalating backoff (5 failures → 1 min, 8 → 5 min,
  10 → 30 min, 15 → admin unlock), plus a per-IP rate limiter.
- **Login audit trail** — `fc_login_events` records every password-login attempt
  with outcome, IP, hostname and user agent. Insert-only, 90-day retention
  proposed (PDPA — please confirm the window).
- Four vulnerabilities were found by adversarial review during this work and
  all four are fixed.

A detection query for the SIEM and the full pilot checklist are in
`docs/deploy/entra-app-proxy.md`.

## Proposed sequence

1. Grant Application Administrator (or assign an owner who holds it)
2. Confirm the licensing question with the reseller
3. Install the connector on the UAT application server
4. Publish against UAT, run the pilot checklist
5. Confirm audit rows show real client IPs, not the connector — this is the
   go/no-go. If the connector's own IP appears instead, per-IP rate limiting
   would throttle every driver as one client and we stop.
6. Repeat against production after sign-off

## Questions for IT

1. Can Application Administrator be granted, or who should own the publish?
2. Passthrough App Proxy — tenant P1 sufficient, or per-user seats needed?
3. Is 90 days the right retention for the login audit table under PDPA?
4. Should the login-attempt detection query be wired into the SIEM?
