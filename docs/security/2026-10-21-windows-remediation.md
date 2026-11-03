# Windows VAPT findings 7–10 — operator package

Prepared 21 October 2026 for `FleetAPP01V.goldbell.com.sg`. **No Windows server change has been executed.** The supplied report identifies RDP certificate trust/self-signing, RDP NTLM information disclosure and optional SMB signing. The repository's IIS configuration routes public `https://fleetops.goldbell.com.sg:443` to the application on loopback port 4011.

**Mobile staff continue using public HTTPS without a VPN.** Restrict administrative RDP on TCP/UDP 3389 only. Do not restrict HTTPS/443 to administrator subnets or change the IIS site binding, public hostname, application authentication, mobile routes, uploads or WebSocket routing as part of these Windows actions.

## Current access and missing inputs

Read-only repository inspection found IIS deployment instructions but no FleetAPP01V SSH/WinRM/RDS management connection or deployment transport. The local SSH configuration contains only an unrelated VPS; it was not contacted. Database connectors are not a Windows administration channel and were not used.

To execute and close these findings, the Windows/network/PKI operators still need to provide or establish:

- An authorized elevated session **on FleetAPP01V**, its Windows version, confirmation of the report IP/port and whether it belongs to an RDS deployment.
- Verified VM/hypervisor/physical console access for recovery and an approved change window. Keep that console open throughout the changes.
- A CA-issued RDP certificate already enrolled in `LocalMachine\My`, its thumbprint, the exact DNS names used by administrators, installed intermediates/root, client/scanner trust and private-key access for the actual service identity.
- Approved administrator IPs/subnets as seen by the server after NAT/gateway traversal, covering any intended IPv4 and IPv6 paths. These have not been inferred from application or database addresses.
- Effective domain/host policy and ownership of upstream firewalls/NAT. Local firewall edits cannot repair a conflicting Group Policy rule or prove a perimeter ACL.
- Inventory of SMB consumers and evidence that their authenticated connections support signing.

## Package and scope

- `scripts/security/windows-vapt-remediation.ps1`: default read-only-settings audit; explicit `Apply` or `Rollback` modes.
- `scripts/security/windows-vapt-guards.ps1`: portable address, port and certificate SAN guards. Keep beside the main script.
- `scripts/security/windows-vapt-guards.tests.ps1`: pure guard tests; reads/changes no Windows settings.

Run locally in an elevated Windows PowerShell 5.1 or supported PowerShell session. The helper checks the host name and administrator token. Do not bypass execution policy; use the organization's signing/distribution process. It deliberately does not remotely connect, enrol/import certificates, change key ACLs, restart services, change firewall profile defaults, or update domain/upstream policy.

The default audit creates a fresh local evidence folder under `%ProgramData%\FleetOps\SecurityEvidence`, restricted to SYSTEM and local Administrators. It records listener binding/NLA, certificate metadata, SMB server settings, firewall profiles, potentially overlapping RDP rules (including address/program/service/policy source), TCP listeners, and computer Group Policy results. It stores no private keys or credentials. Treat this internal network configuration as restricted operational evidence.

```powershell
.\scripts\security\windows-vapt-remediation.ps1
```

Review `audit.json` and `computer-policy.xml` first. An audit error leaves the relevant evidence incomplete; it is not a pass. Check alternate/custom RDP listener ports manually: the restriction helper supports the reported standard port 3389 only.

## 7–8: trusted RDP listener certificate

Microsoft's listener procedure uses a certificate in the computer Personal store and binds its thumbprint through `Win32_TSGeneralSetting`. NETWORK SERVICE needs Read permission on the key. The procedure is for a server outside a full RDS deployment; use the deployment's supported certificate management if this server is part of one. [Microsoft listener configuration](https://learn.microsoft.com/en-us/troubleshoot/windows-server/remote/remote-desktop-listener-certificate-configurations)

The operator must enrol the correct certificate and configure its key permissions first. The helper requires an exact DNS SAN, explicit Server Authentication EKU, valid dates, a CA chain trusted by the machine, successful online revocation checks, machine-installed chain certificates, an RSA machine private key and explicit NETWORK SERVICE Read permission. It conservatively rejects wildcard/CN-only certificates, unsupported/HSM/ECDSA providers and deny ACLs for PKI-owner review. These are helper limitations, not a claim that Windows cannot support other configurations.

Local chain success does not establish trust on administrator clients or the VAPT scanner. The CA roots/intermediates must also be distributed appropriately there. Do not disable certificate validation. [Microsoft X509 chain policy](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.x509certificates.x509chainpolicy?view=netframework-4.8.1)

Replace the placeholder with the enrolled certificate's actual 40-character thumbprint. Audit with a candidate first, then preview and apply:

```powershell
$rdpThumbprint = '<ACTUAL_CERTIFICATE_THUMBPRINT>'
.\scripts\security\windows-vapt-remediation.ps1 -RdpCertificateThumbprint $rdpThumbprint

.\scripts\security\windows-vapt-remediation.ps1 -Mode Apply `
  -RdpCertificateThumbprint $rdpThumbprint `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed -WhatIf

# Run only after the preflight is clean and change approval is in place.
.\scripts\security\windows-vapt-remediation.ps1 -Mode Apply `
  -RdpCertificateThumbprint $rdpThumbprint `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed
```

The verification flags are operator attestations, not automatic evidence. Binding does not restart TermService. Test a **new** RDP connection using the exact certificate hostname. Record the certificate actually presented, chain, dates and absence of trust warnings. If a listener reload is required, schedule it with the Windows owner while console access remains available. Keep findings 7–8 open until the managed client and scanner validate the served certificate.

## 9: limit RDP exposure while keeping mobile HTTPS public

Keep public HTTPS/443 working. On upstream/perimeter rules, remove public/untrusted TCP and UDP 3389 forwarding/allow paths while retaining only the approved administrative sources. Review IPv6 independently. An existing office/jump-host/gateway path can be used; this change does **not** require mobile users to use a VPN.

On the host, a narrower allow rule does not cancel another broader allow rule. Explicit block rules can override an approved allow; local-rule merging can also be disabled by domain policy. The helper refuses these uncertain cases instead of altering shared rules. [Microsoft firewall precedence and policy merge](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules)

For local restriction the helper requires all profiles enabled with default inbound Block, local rules permitted, a fresh established admin connection from the supplied source, and all existing RDP sessions inside the approved scope. It only changes remote addresses on existing enabled, local, exact-port 3389 allow rules. It does not create a new access path. `Any`, ranges, mixed `443,3389` rules, unknown port keywords, matching block rules and nonlocal/GPO rules stop the apply. The audit intentionally includes potentially overlapping program/service rules conservatively, even if an operator could later prove them irrelevant to TermService. Have the policy owner resolve/classify these cases manually; do not disable shared rules or make all-profile changes merely to satisfy the helper.

Use the administrator source IP actually observed by the server. The following values are **documentation examples**, not Goldbell-approved subnets:

```powershell
$approvedSources = @('192.0.2.40/32', '2001:db8:1234::/64') # REPLACE with approved real scope
$adminSource = '192.0.2.40'                              # REPLACE with observed real source
.\scripts\security\windows-vapt-remediation.ps1 -Mode Apply -RestrictRdp `
  -ApprovedRdpSources $approvedSources -AdminSourceAddress $adminSource `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed -WhatIf

.\scripts\security\windows-vapt-remediation.ps1 -Mode Apply -RestrictRdp `
  -ApprovedRdpSources $approvedSources -AdminSourceAddress $adminSource `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed
```

Use a single operator/policy change window. Review NLA and authentication policy with the Windows/AD owner. NLA is recorded but is not a substitute for the reachability gate for this finding. Confirm a fresh permitted RDP login, denied TCP/UDP 3389 access from the assessor's untrusted source, and mobile login/API/photo use over cellular HTTPS without VPN. Do not mark this finding closed from host rule output alone.

## 10: require SMB server signing

Review effective Group Policy and dependent clients before changing the server requirement. The durable policy is **Microsoft network server: Digitally sign communications (always)**. Align its domain/host policy with the change; otherwise a later refresh can revert a local setting. The helper only sets `RequireSecuritySignature=True` on the SMB server and reads it back. It does not change client signing, guest access, SMB versions or share ACLs. [Microsoft SMB signing](https://learn.microsoft.com/en-us/windows-server/storage/file-server/smb-signing)

```powershell
.\scripts\security\windows-vapt-remediation.ps1 -Mode Apply -RequireSmbSigning `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed -WhatIf

.\scripts\security\windows-vapt-remediation.ps1 -Mode Apply -RequireSmbSigning `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed

Get-SmbServerConfiguration | Select-Object RequireSecuritySignature
```

Verify newly established authenticated share sessions from actual dependent clients and confirm signing-required negotiation with the assessor. Existing sessions alone are insufficient. Recheck after the normal policy refresh/reboot cycle and retain the effective policy evidence.

## Backup, idempotency and rollback

Every Apply handles one component. It validates before mutation, requires confirmation, writes `before.json` and `rollback.json` to the restricted evidence folder, then changes only the selected component and checks local readback. Repeating the same desired configuration is a no-op after preflight. `-WhatIf` performs preflight without changing Windows settings or creating an apply snapshot. The two attestation flags do not bypass guards.

If an apply fails, stop and inspect the saved snapshot: a sequence of firewall updates may be partially applied. Do not automatically retry. Keep console access. Use the exact snapshot printed by that invocation, in reverse change order if rolling back several components:

```powershell
.\scripts\security\windows-vapt-remediation.ps1 -Mode Rollback `
  -SnapshotPath 'C:\ProgramData\FleetOps\SecurityEvidence\<RUN_FOLDER>\rollback.json' `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed -WhatIf

.\scripts\security\windows-vapt-remediation.ps1 -Mode Rollback `
  -SnapshotPath 'C:\ProgramData\FleetOps\SecurityEvidence\<RUN_FOLDER>\rollback.json' `
  -ConsoleRecoveryVerified -EffectivePolicyReviewed
```

Rollback is host-bound and refuses unexpected changes to the affected values/rule conditions. It re-reads affected values after confirmation and immediately before each write; firewall rollback also checks the saved profile settings and effective local policy source. Firewall rollback restores only the recorded remote-address filters; it does not import or reset the entire firewall. Certificate rollback restores the previous explicit registry binding or removes the new binding if Windows originally selected its automatic certificate. It may need a controlled listener reload; verify the presented certificate after a fresh connection. SMB rollback restores the captured signing requirement. A rollback restores the previous security exposure and keeps the corresponding finding open. Policy-owner changes and upstream ACL changes require their own captured backup/rollback procedure.

## Required closure evidence

| Gate | Pass criteria |
| --- | --- |
| Host identity | Report IP/port mapped to the actual host/listener; authorized admin and recovery console verified |
| RDP certificate | Actual served certificate has expected SAN, trust chain, validity and key use; no bypassed warnings; scanner clears 7–8 |
| RDP exposure | Approved admin source can reconnect; untrusted source cannot reach TCP/UDP 3389 over any routed IP family; effective host and perimeter policies recorded |
| Public mobile access | Cellular device with VPN disabled can sign in and use required mobile/API/photo workflows on HTTPS/443 |
| SMB signing | Effective requirement remains True after policy refresh; dependent client operations succeed with required signing; scanner clears 10 |
| Recovery and record | Before/after evidence, component snapshot, client checks, policy-owner changes and assessor retest attached to change record |

## Package validation performed locally

All three PowerShell files parsed with Microsoft's portable PowerShell 7.4.13 on macOS. Fifty-seven guard checks passed, including both IP families, rejected global/invalid subnets, mixed HTTPS/RDP rules, `Any`/range ambiguity, SAN parsing/truncation and address normalization for repeated runs. A regression executes the actual certificate helper with Windows boundaries stubbed and the real .NET OID collection: successful validation returns exactly one thumbprint string, reaches the key-access guard and registers Server Authentication policy. It first reproduced an extra integer leaking from `OidCollection.Add`, then passed after its return value was explicitly discarded. The actual rollback function is exercised with mocked Windows boundaries: confirmation-time rule-profile, address, policy-source and firewall-profile changes are rejected with zero writes; an additional check covers drift immediately before a write. Unchanged rollback and declined confirmation are also covered. The regression first reproduced a write after prompt-time drift, then passed after fresh checks were added. A synthetic firewall-filter check verified the rollback snapshot shape. The portable runtime was downloaded to a temporary directory and matched the official release SHA-256 manifest.

These checks do not execute Windows cmdlets, validate Windows PowerShell 5.1 runtime behavior, prove live firewall/certificate state or establish VAPT closure. Run the package audit and a controlled Windows integration rehearsal before Apply. Application lint/build tests do not validate these host controls.
