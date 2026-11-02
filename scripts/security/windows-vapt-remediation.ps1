#requires -Version 5.1
<#
.SYNOPSIS
Audit or explicitly remediate FleetAPP01V RDP certificate, RDP source scope, or SMB signing.
.DESCRIPTION
Run locally in elevated Windows PowerShell. Default Audit changes no Windows settings.
Each Apply invocation changes one component, after preflight and a restricted rollback snapshot.
Never modifies IIS, HTTPS/443, upstream firewalls, certificate/key ACLs, or domain policy.
See docs/security/2026-10-21-windows-remediation.md before use.
#>
[CmdletBinding(SupportsShouldProcess = $true, ConfirmImpact = 'High')]
param(
    [ValidateSet('Audit','Apply','Rollback')][string]$Mode = 'Audit',
    [string]$ExpectedComputerName = 'FleetAPP01V',
    [string]$RdpDnsName = 'FleetAPP01V.goldbell.com.sg',
    [string]$RdpCertificateThumbprint,
    [switch]$RestrictRdp,
    [string[]]$ApprovedRdpSources = @(),
    [string]$AdminSourceAddress,
    [switch]$RequireSmbSigning,
    [switch]$ConsoleRecoveryVerified,
    [switch]$EffectivePolicyReviewed,
    [string]$SnapshotPath,
    [string]$EvidenceDirectory
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-vapt-guards.ps1"

function Get-RdpListener {
    $listeners = @(Get-CimInstance -Namespace root/cimv2/TerminalServices -ClassName Win32_TSGeneralSetting -Filter "TerminalName='RDP-tcp'")
    if ($listeners.Count -ne 1) { throw 'Expected exactly one RDP-tcp listener.' }
    return $listeners[0]
}

function Get-RdpRules {
    foreach ($rule in @(Get-NetFirewallRule -PolicyStore ActiveStore -TracePolicyStore -Enabled True -Direction Inbound)) {
        $port = $rule | Get-NetFirewallPortFilter
        $scope = Get-RdpPortScope ([string]$port.Protocol) @($port.LocalPort)
        if ($scope -eq 'Other') { continue }
        $address = $rule | Get-NetFirewallAddressFilter
        $application = $rule | Get-NetFirewallApplicationFilter
        $service = $rule | Get-NetFirewallServiceFilter
        [pscustomobject]@{
            Name = $rule.Name; DisplayName = $rule.DisplayName; Action = [string]$rule.Action
            Profile = [string]$rule.Profile; Protocol = [string]$port.Protocol
            LocalPort = @($port.LocalPort); RemoteAddress = @($address.RemoteAddress)
            Program = [string]$application.Program; Service = [string]$service.Service
            Scope = $scope; PolicyStoreSourceType = [string]$rule.PolicyStoreSourceType
            PolicyStoreSource = [string]$rule.PolicyStoreSource
        }
    }
}

function Assert-LocalRdpRule([string]$Name) {
    # Literal equality avoids interpreting a rule name as a wildcard.
    $rules = @(Get-NetFirewallRule -PolicyStore PersistentStore | Where-Object { $_.Name -eq $Name })
    if ($rules.Count -ne 1) { throw "No unique persistent local rule for: $Name" }
    $rule = $rules[0]
    $port = $rule | Get-NetFirewallPortFilter
    if ([string]$rule.Enabled -ne 'True' -or [string]$rule.Direction -ne 'Inbound' -or
        [string]$rule.Action -ne 'Allow' -or (Get-RdpPortScope ([string]$port.Protocol) @($port.LocalPort)) -ne 'Exclusive') {
        throw "Rule is not an enabled RDP-only inbound allow: $Name"
    }
    $dynamic = $rule.PSObject.Properties['RemoteDynamicKeywordAddresses']
    if ($null -ne $dynamic -and @($dynamic.Value).Count -gt 0) { throw "Dynamic address rule needs policy-owner review: $Name" }
    return $rule
}

function Get-RuleInvariant($Rule) {
    # Preserve/check every non-address condition relevant to this rule before rollback.
    $result = [ordered]@{}
    foreach ($entry in @(
        @('Rule', ($Rule | Select-Object Name,Enabled,Direction,Action,Profile,EdgeTraversalPolicy,LooseSourceMapping,LocalOnlyMapping)),
        @('Port', ($Rule | Get-NetFirewallPortFilter | Select-Object Protocol,LocalPort,RemotePort,DynamicTarget)),
        @('App', ($Rule | Get-NetFirewallApplicationFilter | Select-Object Program,Package)),
        @('Service', ($Rule | Get-NetFirewallServiceFilter | Select-Object Service)),
        @('Interface', ($Rule | Get-NetFirewallInterfaceFilter | Select-Object InterfaceAlias)),
        @('InterfaceType', ($Rule | Get-NetFirewallInterfaceTypeFilter | Select-Object InterfaceType)),
        @('Security', ($Rule | Get-NetFirewallSecurityFilter | Select-Object Authentication,Encryption,OverrideBlockRules,LocalUser,RemoteUser,RemoteMachine)),
        @('LocalAddress', @($Rule | Get-NetFirewallAddressFilter | Select-Object -ExpandProperty LocalAddress))
    )) { $result[$entry[0]] = $entry[1] }
    return ($result | ConvertTo-Json -Depth 8 -Compress)
}

function Assert-RdpCertificate([string]$Thumbprint) {
    $clean = ($Thumbprint -replace '\s','').ToUpperInvariant()
    if ($clean -notmatch '^[0-9A-F]{40}$') { throw 'Thumbprint must contain exactly 40 hexadecimal characters.' }
    $cert = Get-Item -LiteralPath "Cert:\LocalMachine\My\$clean"
    if (-not $cert.HasPrivateKey) { throw 'Certificate needs its private key in LocalMachine\My.' }
    if ($cert.Subject -eq $cert.Issuer) { throw 'Self-issued listener certificates are not accepted.' }
    $now = Get-Date
    if ($now -lt $cert.NotBefore -or $now -ge $cert.NotAfter) { throw 'Certificate is outside its validity period.' }
    $san = @($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.17' })
    if ($san.Count -ne 1 -or $RdpDnsName -notin @(Get-SanDnsNames $san[0].RawData)) {
        throw "Certificate must contain the exact DNS SAN $RdpDnsName; CN fallback/wildcards are not accepted."
    }
    $eku = @($cert.Extensions | Where-Object { $_.Oid.Value -eq '2.5.29.37' })
    if ($eku.Count -ne 1 -or '1.3.6.1.5.5.7.3.1' -notin @($eku[0].EnhancedKeyUsages | ForEach-Object { $_.Value })) {
        throw 'Explicit Server Authentication EKU is required.'
    }
    $chain = New-Object System.Security.Cryptography.X509Certificates.X509Chain($true)
    try {
        $chain.ChainPolicy.RevocationMode = 'Online'
        $chain.ChainPolicy.RevocationFlag = 'ExcludeRoot'
        $chain.ChainPolicy.VerificationFlags = 'NoFlag'
        $chain.ChainPolicy.UrlRetrievalTimeout = [TimeSpan]::FromSeconds(15)
        $null = $chain.ChainPolicy.ApplicationPolicy.Add((New-Object System.Security.Cryptography.Oid('1.3.6.1.5.5.7.3.1')))
        if (-not $chain.Build($cert)) {
            throw "Certificate chain/revocation validation failed: $(@($chain.ChainStatus | ForEach-Object { $_.Status }) -join ',')"
        }
        if ($chain.ChainElements.Count -lt 2) { throw 'CA chain is missing.' }
        # Require machine-installed intermediates/root, not only a chain fetched through AIA.
        $machineCas = @(Get-ChildItem Cert:\LocalMachine\CA | ForEach-Object { $_.Thumbprint })
        $machineRoots = @(Get-ChildItem Cert:\LocalMachine\Root | ForEach-Object { $_.Thumbprint })
        for ($i = 1; $i -lt $chain.ChainElements.Count; $i++) {
            $hash = $chain.ChainElements[$i].Certificate.Thumbprint
            if ($i -eq $chain.ChainElements.Count - 1) {
                if ($hash -notin $machineRoots) { throw 'Chain root is not installed in LocalMachine\Root.' }
            } elseif ($hash -notin $machineCas) { throw 'Chain intermediate is not installed in LocalMachine\CA.' }
        }
    } finally { $chain.Dispose() }
    Assert-RdpCertificateKeyAccess $cert
    return $clean
}

function Assert-RdpCertificateKeyAccess($Certificate) {
    $rsa = [Security.Cryptography.X509Certificates.RSACertificateExtensions]::GetRSAPrivateKey($Certificate)
    if ($null -eq $rsa) { throw 'This conservative helper supports RSA machine keys only; use PKI-approved tooling for other providers.' }
    try {
        if ($rsa -is [Security.Cryptography.RSACryptoServiceProvider] -and $rsa.CspKeyContainerInfo.MachineKeyStore) {
            $keyFile = Join-Path $env:ProgramData "Microsoft\Crypto\RSA\MachineKeys\$($rsa.CspKeyContainerInfo.UniqueKeyContainerName)"
        } elseif ($rsa -is [Security.Cryptography.RSACng] -and $rsa.Key.IsMachineKey) {
            $keyFile = Join-Path $env:ProgramData "Microsoft\Crypto\Keys\$($rsa.Key.UniqueName)"
        } else { throw 'Unsupported key provider/storage; private-key permissions need PKI-owner review.' }
        $acl = Get-Acl -LiteralPath $keyFile
        $read = [Security.AccessControl.FileSystemRights]::Read
        $networkServiceRead = $false
        foreach ($ace in $acl.GetAccessRules($true, $true, [Security.Principal.SecurityIdentifier])) {
            if ($ace.AccessControlType -eq 'Deny' -and ($ace.FileSystemRights -band $read) -ne 0) {
                throw 'Key file has a deny ACE; effective service access needs manual review.'
            }
            if ($ace.IdentityReference.Value -eq 'S-1-5-20' -and $ace.AccessControlType -eq 'Allow' -and
                ($ace.FileSystemRights -band $read) -eq $read) { $networkServiceRead = $true }
        }
        if (-not $networkServiceRead) { throw 'NETWORK SERVICE needs explicit Read on the private key; this script does not change key ACLs.' }
    } finally { $rsa.Dispose() }
    $service = Get-CimInstance Win32_Service -Filter "Name='TermService'"
    if ($service.StartName -notin @('NT AUTHORITY\NetworkService','NT AUTHORITY\NETWORK SERVICE')) {
        throw 'Unexpected TermService identity; review private-key access with the Windows owner.'
    }
}

function New-EvidenceDirectory {
    if ([string]::IsNullOrWhiteSpace($EvidenceDirectory)) {
        $script:EvidenceDirectory = Join-Path $env:ProgramData "FleetOps\SecurityEvidence\$(Get-Date -Format yyyyMMdd-HHmmss)-$([guid]::NewGuid().ToString('N'))"
    }
    if (-not [IO.Path]::IsPathRooted($EvidenceDirectory) -or $EvidenceDirectory.StartsWith('\\')) {
        throw 'EvidenceDirectory must be a new absolute directory on a local disk.'
    }
    if (Test-Path -LiteralPath $EvidenceDirectory) { throw 'EvidenceDirectory already exists; use a fresh directory to preserve evidence.' }
    New-Item -ItemType Directory -Path $EvidenceDirectory | Out-Null
    $acl = New-Object Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in @('S-1-5-18','S-1-5-32-544')) {
        $identity = New-Object Security.Principal.SecurityIdentifier($sid)
        $ace = New-Object Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
        $acl.AddAccessRule($ace)
    }
    Set-Acl -LiteralPath $EvidenceDirectory -AclObject $acl
}

function Write-JsonEvidence($Value, [string]$Name) {
    $Value | ConvertTo-Json -Depth 14 | Set-Content -LiteralPath (Join-Path $EvidenceDirectory $Name) -Encoding UTF8
}

function Get-FirewallProfileInvariant {
    $profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore | Sort-Object Name | Select-Object Name,Enabled,DefaultInboundAction,AllowInboundRules,AllowLocalFirewallRules)
    return (ConvertTo-Json -InputObject $profiles -Compress)
}

function Assert-RollbackState($Saved) {
    # Check all affected values before any rollback write; no clobbering later operator changes.
    switch ($saved.Action) {
        'RdpCertificate' {
            if ([string](Get-RdpListener).SSLCertificateSHA1Hash -notin @([string]$saved.Before,[string]$saved.After)) { throw 'Certificate binding changed after snapshot; manual review required.' }
        }
        'SmbSigning' {
            if ([bool](Get-SmbServerConfiguration).RequireSecuritySignature -notin @([bool]$saved.Before,[bool]$saved.After)) { throw 'SMB state differs from snapshot.' }
        }
        'RdpFirewall' {
            if ((Get-FirewallProfileInvariant) -ne $saved.FirewallProfiles) { throw 'Firewall profiles changed since snapshot; manual review required.' }
            $activeRules = @(Get-RdpRules)
            foreach ($item in $saved.Rules) {
                $localRule = Assert-LocalRdpRule $item.Name
                if ((Get-RuleInvariant $localRule) -ne $item.Invariant) { throw "Rule conditions changed since snapshot: $($item.Name)" }
                $addresses = @($localRule | Get-NetFirewallAddressFilter | Select-Object -ExpandProperty RemoteAddress)
                $active = @($activeRules | Where-Object { $_.Name -eq $item.Name })
                if ($active.Count -ne 1 -or $active[0].PolicyStoreSourceType -ne 'Local' -or
                    $active[0].Scope -ne 'Exclusive' -or $active[0].Action -ne 'Allow' -or
                    -not (Test-SameAddresses $active[0].RemoteAddress $addresses)) {
                    throw "Effective rule source/state changed since snapshot: $($item.Name)"
                }
                if (-not (Test-SameAddresses $addresses $item.Before) -and -not (Test-SameAddresses $addresses $item.After)) {
                    throw "Rule addresses changed since snapshot: $($item.Name)"
                }
            }
        }
    }
}

function Invoke-VaptRollback($Saved, [scriptblock]$ConfirmRestore) {
    Assert-RollbackState $Saved
    if (-not (& $ConfirmRestore)) { return }
    # Re-read after confirmation, which may have been open during another change.
    Assert-RollbackState $Saved
    switch ($saved.Action) {
        'RdpCertificate' {
            Assert-RollbackState $Saved
            # An automatic self-signed certificate can live outside LocalMachine\My.
            # Restore the previous explicit binding (or its absence), not a new custom
            # WMI binding to that automatic certificate's thumbprint.
            if ($saved.BeforeExplicitBinding.Exists) {
                New-ItemProperty -LiteralPath $rdpRegistryPath -Name SSLCertificateSHA1Hash -PropertyType Binary -Value ([byte[]]$saved.BeforeExplicitBinding.Bytes) -Force | Out-Null
            } elseif ($null -ne (Get-ItemProperty -LiteralPath $rdpRegistryPath).PSObject.Properties['SSLCertificateSHA1Hash']) {
                Remove-ItemProperty -LiteralPath $rdpRegistryPath -Name SSLCertificateSHA1Hash
            }
        }
        'SmbSigning' {
            Assert-RollbackState $Saved
            Set-SmbServerConfiguration -RequireSecuritySignature ([bool]$saved.Before) -Force
        }
        'RdpFirewall' {
            foreach ($item in $saved.Rules) {
                # Check all affected rules and profiles before each individual write.
                Assert-RollbackState $Saved
                Assert-LocalRdpRule $item.Name | Set-NetFirewallRule -RemoteAddress @($item.Before)
            }
        }
    }
    switch ($saved.Action) {
        'RdpCertificate' {
            $restored = (Get-ItemProperty -LiteralPath $rdpRegistryPath).PSObject.Properties['SSLCertificateSHA1Hash']
            if ($saved.BeforeExplicitBinding.Exists) {
                if ($null -eq $restored -or (@($restored.Value) -join ',') -ne (@($saved.BeforeExplicitBinding.Bytes) -join ',')) { throw 'Certificate registry rollback readback failed.' }
            } elseif ($null -ne $restored) { throw 'Automatic certificate binding was not restored.' }
        }
        'SmbSigning' {
            if ([bool](Get-SmbServerConfiguration).RequireSecuritySignature -ne [bool]$saved.Before) { throw 'SMB rollback readback failed.' }
        }
        'RdpFirewall' {
            foreach ($item in $saved.Rules) {
                $restored = @(Assert-LocalRdpRule $item.Name | Get-NetFirewallAddressFilter | Select-Object -ExpandProperty RemoteAddress)
                if (-not (Test-SameAddresses $restored $item.Before)) { throw "Firewall rollback readback failed: $($item.Name)" }
            }
        }
    }
    Write-Output 'Rollback local readback passed. Certificate registry restoration may need an operator-controlled listener reload. Run Audit and verify fresh admin, SMB and public mobile HTTPS connections.'
}

if ($env:OS -ne 'Windows_NT') { throw 'Run locally on the affected Windows server. No remote connection is attempted.' }
$identity = [Security.Principal.WindowsIdentity]::GetCurrent()
if (-not (New-Object Security.Principal.WindowsPrincipal($identity)).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'An elevated Windows PowerShell session is required.'
}
if ($env:COMPUTERNAME -ine $ExpectedComputerName) { throw "Wrong host: expected $ExpectedComputerName, got $env:COMPUTERNAME." }
$machineGuid = (Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Cryptography').MachineGuid
$rdpRegistryPath = 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server\WinStations\RDP-Tcp'
$rdpConfiguredPort = [int](Get-ItemProperty -LiteralPath $rdpRegistryPath).PortNumber
$listener = Get-RdpListener
$smb = Get-SmbServerConfiguration
$rules = @(Get-RdpRules)
$profiles = @(Get-NetFirewallProfile -PolicyStore ActiveStore)
$current = [ordered]@{
    SchemaVersion = 1; ComputerName = $env:COMPUTERNAME; MachineGuid = $machineGuid
    CapturedUtc = [DateTime]::UtcNow.ToString('o'); RdpDnsName = $RdpDnsName
    RdpConfiguredPort = $rdpConfiguredPort
    RdpListener = $listener | Select-Object TerminalName,SSLCertificateSHA1Hash,SSLCertificateSHA1HashType,UserAuthenticationRequired,SecurityLayer
    SmbServer = $smb | Select-Object EnableSecuritySignature,RequireSecuritySignature,EnableSMB1Protocol
    FirewallProfiles = $profiles | Select-Object Name,Enabled,DefaultInboundAction,AllowInboundRules,AllowLocalFirewallRules
    PotentialRdpRules = $rules
    Certificates = @(Get-ChildItem Cert:\LocalMachine\My | Select-Object Subject,Issuer,Thumbprint,NotBefore,NotAfter,HasPrivateKey,DnsNameList)
    TcpListeners = @(Get-NetTCPConnection -State Listen | Where-Object { $_.LocalPort -in @(443,3389,445) } | Select-Object LocalAddress,LocalPort,OwningProcess)
}

if ($Mode -eq 'Audit') {
    if ($RestrictRdp -or $RequireSmbSigning -or $SnapshotPath) { throw 'Mutation/rollback options require the corresponding explicit Mode.' }
    if ($RdpCertificateThumbprint) { $current['ValidatedCandidateCertificate'] = Assert-RdpCertificate $RdpCertificateThumbprint }
    New-EvidenceDirectory
    Write-JsonEvidence $current 'audit.json'
    & gpresult.exe /SCOPE COMPUTER /X (Join-Path $EvidenceDirectory 'computer-policy.xml') /F | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "gpresult failed. Partial audit is in $EvidenceDirectory; effective policy remains unverified." }
    Write-Output "Audit saved: $EvidenceDirectory. No host settings changed; external reachability/client trust are unverified."
    return
}

if (-not $ConsoleRecoveryVerified -or -not $EffectivePolicyReviewed) {
    throw 'Apply/Rollback requires -ConsoleRecoveryVerified and -EffectivePolicyReviewed after actual operator verification.'
}

if ($Mode -eq 'Rollback') {
    if (-not $SnapshotPath -or $RdpCertificateThumbprint -or $RestrictRdp -or $RequireSmbSigning) { throw 'Rollback requires only SnapshotPath and recovery/policy confirmations.' }
    $saved = Get-Content -LiteralPath $SnapshotPath -Raw | ConvertFrom-Json
    if ($saved.SchemaVersion -ne 1 -or $saved.ComputerName -ine $env:COMPUTERNAME -or $saved.MachineGuid -ne $machineGuid) {
        throw 'Snapshot does not belong to this host/schema.'
    }
    if ($saved.Action -notin @('RdpCertificate','RdpFirewall','SmbSigning')) { throw 'Unknown snapshot action.' }
    Invoke-VaptRollback $saved { $PSCmdlet.ShouldProcess($env:COMPUTERNAME, "Restore $($saved.Action) from $SnapshotPath") }
    return
}

$actions = [int][bool]$RdpCertificateThumbprint + [int][bool]$RestrictRdp + [int][bool]$RequireSmbSigning
if ($actions -ne 1 -or $SnapshotPath) { throw 'Apply requires exactly one of RdpCertificateThumbprint, RestrictRdp, RequireSmbSigning.' }
$snapshot = [ordered]@{
    SchemaVersion = 1; ComputerName = $env:COMPUTERNAME; MachineGuid = $machineGuid; CapturedUtc = [DateTime]::UtcNow.ToString('o')
}
if ($RdpCertificateThumbprint) {
    $candidate = Assert-RdpCertificate $RdpCertificateThumbprint
    if ([string]::IsNullOrWhiteSpace([string]$listener.SSLCertificateSHA1Hash)) { throw 'No previous listener thumbprint to restore; review binding/rollback with the Windows owner.' }
    if ($listener.SSLCertificateSHA1Hash -eq $candidate) { Write-Output 'Certificate already bound and preflight valid; fresh client trust still needs verification.'; return }
    $snapshot['Action'] = 'RdpCertificate'; $snapshot['Before'] = [string]$listener.SSLCertificateSHA1Hash; $snapshot['After'] = $candidate
    $previousBinding = (Get-ItemProperty -LiteralPath $rdpRegistryPath).PSObject.Properties['SSLCertificateSHA1Hash']
    $snapshot['BeforeExplicitBinding'] = [ordered]@{ Exists = ($null -ne $previousBinding); Bytes = @() }
    if ($null -ne $previousBinding) {
        if ($previousBinding.Value -isnot [byte[]] -or $previousBinding.Value.Length -ne 20) { throw 'Unexpected registry certificate binding format; manual review required.' }
        $snapshot.BeforeExplicitBinding.Bytes = @($previousBinding.Value)
    }
} elseif ($RequireSmbSigning) {
    if ($smb.RequireSecuritySignature) { Write-Output 'SMB server signing already required; verify policy persistence and client sessions.'; return }
    $snapshot['Action'] = 'SmbSigning'; $snapshot['Before'] = [bool]$smb.RequireSecuritySignature; $snapshot['After'] = $true
} else {
    if ($rdpConfiguredPort -ne 3389) { throw 'RDP-tcp is not configured on 3389; use a listener-specific reviewed network change.' }
    if ($ApprovedRdpSources.Count -eq 0 -or -not $AdminSourceAddress) { throw 'RDP restriction requires approved literal subnets/IPs and the actual admin source IP seen by the server.' }
    $approved = @($ApprovedRdpSources | ForEach-Object { (ConvertTo-ApprovedNetwork $_).Cidr } | Sort-Object -Unique)
    $admin = (ConvertTo-ApprovedNetwork $AdminSourceAddress).Address.ToString()
    if ($AdminSourceAddress.Contains('/') -or -not @($approved | Where-Object { Test-IpInNetwork $admin $_ }).Count) { throw 'Admin source is not a literal address inside the approved scope.' }
    $connections = @(Get-NetTCPConnection -State Established | Where-Object { $_.LocalPort -eq 3389 })
    if ($admin -notin @($connections.RemoteAddress)) { throw 'Open and verify a fresh admin RDP session from AdminSourceAddress first, keeping console access open.' }
    foreach ($connection in $connections) {
        if (-not @($approved | Where-Object { Test-IpInNetwork $connection.RemoteAddress $_ }).Count) { throw 'An existing RDP session is outside the proposed scope; coordinate with its operator before applying.' }
    }
    foreach ($profile in $profiles) {
        if ([string]$profile.Enabled -ne 'True' -or [string]$profile.DefaultInboundAction -ne 'Block' -or
            [string]$profile.AllowInboundRules -eq 'False' -or [string]$profile.AllowLocalFirewallRules -eq 'False') {
            throw "Firewall profile $($profile.Name) needs policy-owner review (enabled/default-block/local-merge/inbound-allow)."
        }
    }
    foreach ($rule in $rules) {
        if ($rule.Scope -ne 'Exclusive' -or $rule.Action -ne 'Allow' -or $rule.PolicyStoreSourceType -ne 'Local') {
            throw "Potential RDP rule needs policy-owner review: $($rule.Name), $($rule.Scope), $($rule.Action), $($rule.PolicyStoreSourceType). Shared/Any/range/block/GPO rules are never rewritten."
        }
    }
    if (-not @($rules | Where-Object { $_.Protocol -in @('TCP','6') }).Count) { throw 'No existing exact TCP3389 allow rule; this helper never creates a new admin access path.' }
    $changes = @()
    foreach ($rule in $rules) {
        $localRule = Assert-LocalRdpRule $rule.Name
        if (Test-SameAddresses $rule.RemoteAddress $approved) { continue }
        $changes += [pscustomobject]@{ Name = $rule.Name; Before = @($rule.RemoteAddress); After = $approved; Invariant = Get-RuleInvariant $localRule }
    }
    if ($changes.Count -eq 0) { Write-Output 'Existing RDP-only rules already have approved source scope; external validation remains required.'; return }
    $snapshot['Action'] = 'RdpFirewall'; $snapshot['Rules'] = $changes
    $snapshot['FirewallProfiles'] = Get-FirewallProfileInvariant
}

if (-not $PSCmdlet.ShouldProcess($env:COMPUTERNAME, "Apply $($snapshot.Action); preserve public HTTPS/443")) { return }
New-EvidenceDirectory
Write-JsonEvidence $current 'before.json'
Write-JsonEvidence $snapshot 'rollback.json'
$rollbackFile = Join-Path $EvidenceDirectory 'rollback.json'
try {
    # The confirmation prompt may have been open for a while. Refuse drift before writing.
    switch ($snapshot.Action) {
        'RdpCertificate' {
            if ((Get-RdpListener).SSLCertificateSHA1Hash -ne $snapshot.Before) { throw 'Listener changed since preflight.' }
            $null = Assert-RdpCertificate $snapshot.After
        }
        'SmbSigning' {
            if ([bool](Get-SmbServerConfiguration).RequireSecuritySignature -ne $snapshot.Before) { throw 'SMB configuration changed since preflight.' }
        }
        'RdpFirewall' {
            foreach ($profile in @(Get-NetFirewallProfile -PolicyStore ActiveStore)) {
                if ([string]$profile.Enabled -ne 'True' -or [string]$profile.DefaultInboundAction -ne 'Block' -or
                    [string]$profile.AllowInboundRules -eq 'False' -or [string]$profile.AllowLocalFirewallRules -eq 'False') { throw 'Firewall profile policy changed since preflight.' }
            }
            $freshConnections = @(Get-NetTCPConnection -State Established | Where-Object { $_.LocalPort -eq 3389 })
            if ($admin -notin @($freshConnections.RemoteAddress)) { throw 'Verified admin RDP connection is no longer established.' }
            foreach ($connection in $freshConnections) {
                if (-not @($approved | Where-Object { Test-IpInNetwork $connection.RemoteAddress $_ }).Count) { throw 'A new RDP session is outside approved scope.' }
            }
            foreach ($item in $snapshot.Rules) {
                $localRule = Assert-LocalRdpRule $item.Name
                $addresses = @($localRule | Get-NetFirewallAddressFilter | Select-Object -ExpandProperty RemoteAddress)
                if ((Get-RuleInvariant $localRule) -ne $item.Invariant -or -not (Test-SameAddresses $addresses $item.Before)) { throw "Rule changed since preflight: $($item.Name)" }
            }
            $freshRules = @(Get-RdpRules)
            if ((@($freshRules.Name | Sort-Object) -join ',') -ne (@($rules.Name | Sort-Object) -join ',')) { throw 'Effective RDP rule set changed since preflight.' }
            foreach ($rule in $freshRules) {
                if ($rule.Scope -ne 'Exclusive' -or $rule.Action -ne 'Allow' -or $rule.PolicyStoreSourceType -ne 'Local') { throw 'Effective RDP policy changed since preflight.' }
            }
        }
    }
    switch ($snapshot.Action) {
        'RdpCertificate' {
            $listener | Set-CimInstance -Property @{ SSLCertificateSHA1Hash = $snapshot.After } | Out-Null
            if ((Get-RdpListener).SSLCertificateSHA1Hash -ne $snapshot.After) { throw 'Listener did not retain the requested certificate binding.' }
        }
        'SmbSigning' {
            Set-SmbServerConfiguration -RequireSecuritySignature $true -Force
            if (-not (Get-SmbServerConfiguration).RequireSecuritySignature) { throw 'SMB signing requirement did not persist.' }
        }
        'RdpFirewall' {
            foreach ($item in $snapshot.Rules) {
                Assert-LocalRdpRule $item.Name | Set-NetFirewallRule -RemoteAddress @($item.After)
            }
            $effectiveRules = @(Get-RdpRules)
            if ($effectiveRules.Count -eq 0) { throw 'No effective RDP rules after apply.' }
            foreach ($rule in $effectiveRules) {
                if ($rule.Scope -ne 'Exclusive' -or $rule.Action -ne 'Allow' -or
                    -not (Test-SameAddresses $rule.RemoteAddress $approved)) { throw 'Effective RDP firewall rules did not converge to approved scope.' }
            }
        }
    }
    Write-JsonEvidence ([ordered]@{ Action = $snapshot.Action; CompletedUtc = [DateTime]::UtcNow.ToString('o'); Status = 'Local readback passed; external/client validation pending' }) 'result.json'
    Write-Output "Local $($snapshot.Action) readback passed. Rollback snapshot: $rollbackFile. Run Audit, fresh client connections, public mobile HTTPS check, and assessor rescan; this is not VAPT closure."
} catch {
    Write-Warning "Apply failed or may be partial. No automatic retry. Keep console access; inspect $rollbackFile and use explicit Rollback if needed."
    throw
}
