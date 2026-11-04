# VAPT remediation — 21 October 2026

Source: the supplied ten-finding report for https://fleetops.goldbell.com.sg/.
This records source changes and release gates. No live release or Windows-host remediation is claimed. No database migration or historical-data rewrite is needed.

| Report finding | Source change / owner | Closure gate |
| --- | --- | --- |
| 1. Missing frame-ancestors | Proxy applies `frame-ancestors 'none'` to successful, redirect and rejected responses | Check deployed HTML headers and framing rejection |
| 2. Inline scripts | Fresh cryptographic nonce forwarded to Next renderer and response; root layout renders at request time; static public document script externalised | Production HTML scripts carry matching nonce, hydration and navigation work, injected nonced-less script/event handler blocked |
| 3. Inline styles | **Implemented in source; deployment/retest pending.** Production uses `style-src-attr 'none'` and nonce-authorised style elements, with no `unsafe-inline`. Fixed styles moved to external classes; dynamic styles use a request-scoped registry that preserves the document nonce across navigation. Image/chart adapters avoid third-party SSR style attributes; static documents, vouchers, map icons and the logo use CSP-compatible styling | Verify deployed policy, rejection of injected styles, hydration and dynamic UI on dashboard/mobile, maps/charts, images, printing and offline PWA |
| 4. X-Powered-By | Next already has `poweredByHeader: false`; IIS deployment config removes inherited `X-Powered-By` | Deploy IIS config; check public success, redirect, error and static responses through every reverse-proxy layer |
| 5. Stored markup | Zod plain-text guards for reported address/PIC fields across dashboard create/edit, mobile create/report/save and recovery-report writers; printable voucher now contextually escapes historical values | Both payloads from report rejected on create/edit/save; historical strings render as text in detail and voucher, with no injected HTML node |
| 6. Spoofed image upload | Check signatures and declared format, decode real raster content with 40M pixel cap; re-encode JPEG/PNG/WebP, discard trailing markup/metadata; fully decode HEIF while retaining its original extension for replay identity; direct media responses add nosniff | Spoofed HTML/SVG, mismatched and corrupt content rejected before storage; actual device image formats accepted; unchanged clientPhotoId yields same URL/association |
| 7–8. RDP certificate trust/self-signing | Windows/PKI owner; no host changes made | Trusted CA-issued listener certificate with correct SAN, complete chain, valid dates, accessible private key; clean validation from managed client and scanner |
| 9. RDP NTLM disclosure | Network/Windows owner; no host changes made | Untrusted sources cannot reach TCP/UDP 3389; approved VPN/gateway/jump-host path works with required authentication controls |
| 10. SMB signing optional | Windows/AD policy owner; no host changes made | Effective SMB server signing is required, functional signed client sessions, scanner confirms signing required |

## Application deployment and acceptance

1. Review the scoped diff; preserve existing unrelated files. Build and deploy the application plus `public/` assets, `public/sw.js` and `iis/web.config`. Nonce-based HTML is dynamic: do not configure a CDN/proxy to cache and recombine independently generated HTML/CSP headers.
2. Check `/login`, `/m/login`, authenticated dashboard, quotation portal, redirects, 401/404, printable voucher and standalone documents. A response must have the intended CSP and no `X-Powered-By`; framework scripts' nonce must equal the response policy. Nonce must differ on a second network response. Ensure IIS/DMZ does not append an overriding older CSP.
3. Verify sign-in controls hydrate, navigation works, quotation links and framework-tool controls work, and no unexpected script/style CSP violations occur. Check mobile forms, modal animation, charts/maps, camera picker and printing. Exercise menus, progress bars and chart resizing under `style-src-attr 'none'`; confirm unauthorised inline styles are rejected.
4. Confirm installed PWA upgrades from the deployed shell version to shell-v8, removes the old cache and refreshes cached routes. Offline cached HTML must retain its own original matching CSP header and script nonces. Test cold offline navigation and queued photo/report replay without duplicating attachment URLs/associations.
5. In dedicated test records, submit report payloads on create and edit/save. Expect 400 and no writes. Confirm legacy stored text is escaped in printable voucher and detail screens. API JSON strings remain plain data; do not HTML-encode database/JSON values, which would double-encode React text and does not secure every output context.
6. Upload real JPEG, PNG, WebP, supported HEIC/HEIF and video samples from Android/iOS, including offline replay. HEVC decoding support depends on the deployed Sharp/libvips build: unsupported images fail closed with 415; confirm real HEIC acceptance before release or provide a tested client conversion. JPEG/PNG/WebP are decoded/re-encoded, HEIF is decoded and retained. Videos retain bytes and receive container-signature validation, not a full codec/malware scan.
7. Storage already supports SharePoint and external `UPLOADS_ROOT`. For local disk use an absolute directory outside the web root; copy existing uploads with verification and configure `UPLOADS_ROOT` before restart. The existing `/uploads/*` rewrite serves these through the media API. Do not switch roots without moving/verifying existing evidence. This patch does not relocate or delete production files.
8. Retest the deployed URL with the VAPT assessor. Local passing tests do not establish that the scanned host runs this patch.

## Windows host: prepared remediation package

See [Windows operator runbook](2026-10-21-windows-remediation.md) and `scripts/security/windows-vapt-remediation.ps1` for audit, guarded component-by-component apply and captured rollback. The script preserves public HTTPS/443; RDP restrictions apply to administrative TCP/UDP 3389. It has not been executed on FleetAPP01V. Required access, certificate and approved administrator ranges are listed in that runbook.

## Windows host: read-only discovery

Run on the affected host in an administrative PowerShell session. Confirm the report's IP and port first: findings 7–8 name `FleetAPP01V.goldbell.com.sg` and discuss RDP; replacing the IIS HTTPS certificate alone may not fix them.

```powershell
Get-CimInstance -Namespace root/cimv2/TerminalServices -ClassName Win32_TSGeneralSetting -Filter "TerminalName='RDP-tcp'" |
  Select-Object TerminalName, SSLCertificateSHA1Hash, UserAuthenticationRequired, SecurityLayer
Get-ChildItem Cert:\LocalMachine\My | Select-Object Subject, Issuer, Thumbprint, NotAfter, HasPrivateKey, DnsNameList
Get-SmbServerConfiguration | Select-Object EnableSecuritySignature, RequireSecuritySignature
Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in 3389,445 }
Get-NetFirewallRule -Enabled True -Direction Inbound | Get-NetFirewallPortFilter |
  Where-Object { $_.LocalPort -in '3389','445' }
```

Inspect associated address filters and upstream firewall rules as well; an enabled local rule is not proof of internet exposure or restriction. Capture effective Group Policy (`gpresult`) because domain policy can override local changes.

## Windows host: planned changes for the responsible operator

These instructions are **not executed** by the app patch. Schedule a controlled maintenance window with console/alternative admin access and recorded previous settings.

- **7–8:** Enrol a Server Authentication certificate from the enterprise/public CA appropriate to the affected listener. Ensure the SAN covers the hostname clients use, intermediates are installed, clients trust the issuing chain and the RDP service can read its private key. Bind the certificate thumbprint to `Win32_TSGeneralSetting.SSLCertificateSHA1Hash` using the approved RDS policy/tooling. Test a fresh client connection without bypassing trust warnings. Record the previous thumbprint; rollback restores that binding only through the same approved change process. Do not disable certificate validation.
- **9:** Restrict RDP on the upstream firewall and Windows firewall to the confirmed VPN/gateway/admin subnets. Remove any broader allow path only after proving the allowed path from a fresh connection. Require NLA and use an MFA-protected gateway/jump host where applicable. NLA alone does not close NTLM pre-authentication disclosure. Keep console access available until validation finishes; rollback restores captured firewall rules if required.
- **10:** In the effective AD/host policy enable **Microsoft network server: Digitally sign communications (always)**. The equivalent local PowerShell action is `Set-SmbServerConfiguration -RequireSecuritySignature $true -Force`; domain policy must agree. Capture the old value first. Verify `Get-SmbServerConfiguration` reports `RequireSecuritySignature=True`, test actual signed share use from supported clients and rescan. If compatibility requires rollback, restore the captured prior policy/value through change control and leave the VAPT finding open.

References: [Next.js CSP](https://nextjs.org/docs/app/guides/content-security-policy), [Microsoft RDP listener certificates](https://learn.microsoft.com/en-us/troubleshoot/windows-server/remote/remote-desktop-listener-certificate-configurations), [RD Gateway access](https://learn.microsoft.com/en-au/windows-server/remote/remote-desktop-services/rds-plan-access-from-anywhere), [SMB signing](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-signing?tabs=powershell).

## Validation results

- `npm run lint`: passed.
- `npx tsc --noEmit`: passed.
- `npm test`: 339 files passed; 3,662 tests passed, one skipped.
- `npm run build`: passed (installed Next.js 16.3.8); sandboxed compiler stalled, successful build ran with local build permissions.
- Production HTTP smoke checks on isolated localhost server: `/login` and `/m/login` returned matching script/header nonces, no-store HTML and rotating nonces; `/settings` redirect and unauthenticated API response retain framing/CSP headers; no X-Powered-By on these responses.
- Browser: desktop and mobile password-visibility controls hydrated and toggled, no browser CSP errors observed. No real sign-in or production/database mutation performed.
- Standalone documents and extracted assets returned 200 under a synthetic local-only session; extracted scripts/styles compare exactly with their previous contents.
- Focused negative tests first reproduced the reported weaknesses, then passed after fixes; tests cover mobile Save and rich-form failure-before-completion, historical voucher escaping, spoofed/mismatched/corrupt uploads, supported raster decode/re-encode and existing upload replay behavior.
- React Doctor baseline: 97/100. Final changed/untracked-file local scan: no errors and one eager-Recharts-import performance warning on the adapter; the chart dependency/import existed before the adapter. Post-change numeric score unavailable. Local scan used --no-score --no-supply-chain. Automatic approval review blocked an external scoring retry over potential repository-data disclosure. No retry around that restriction was attempted.
- Strict-style follow-up: seven local production HTTP routes checked; successful HTML has no raw style attributes and all script/style tags carry matching nonces; policies contain no unsafe-inline. Mobile controls, positioned dropdown selection and dynamic theme changes worked without CSP errors. An isolated browser fixture using the application policy blocked unnonced styles/scripts and inline style attributes.
- SVG geometry/fills preserved; standalone global-error renders/hydrates with external CSS.
- Windows package: 57 PowerShell guard/regression checks passed, including single-value certificate output and rollback drift during confirmation; all three scripts parse. Windows cmdlets and Windows PowerShell 5.1 integration remain untested.
- Excel RISK comments updated and read back: finding 3 source implementation complete/pending deployment; 7–10 prepared but unexecuted.
- Build retains an existing dynamic-filesystem tracing warning in src/server/vehicleVoucherForms/pdf.ts; this file is unchanged.
- `git diff --check`: passed. No commit, push, migration or deployment performed.

The source CSS migration is implemented. Real-device HEIC/video acceptance, installed-PWA upgrade/offline acceptance, signed-in business workflows and Windows/live-release gates above remain open regardless of local test results.
