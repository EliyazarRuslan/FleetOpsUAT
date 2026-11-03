# Pure guard tests: run with pwsh or Windows PowerShell; no Windows settings are read or changed.
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot/windows-vapt-guards.ps1"
$script:Checks = 0
function Assert-Equal($Actual, $Expected, $Message) {
    if ($Actual -ne $Expected) { throw "$Message : expected '$Expected', got '$Actual'" }
    $script:Checks++
}
function Assert-Rejected([scriptblock]$Action, $Message) {
    $rejected = $false
    try { & $Action | Out-Null } catch { $rejected = $true }
    Assert-Equal $rejected $true $Message
}

Assert-Equal (Test-IpInNetwork '10.22.8.50' '10.22.8.0/24') $true 'IPv4 approved source'
Assert-Equal (Test-IpInNetwork '10.22.9.50' '10.22.8.0/24') $false 'IPv4 outside approved subnet'
Assert-Equal (Test-IpInNetwork '2001:db8:5::12' '2001:db8:5::/64') $true 'IPv6 approved source'
Assert-Equal (Test-IpInNetwork '2001:db8:6::12' '2001:db8:5::/64') $false 'IPv6 outside approved subnet'
Assert-Equal (Test-IpInNetwork '10.22.8.50' '2001:db8:5::/64') $false 'Address families cannot cross'
Assert-Equal (ConvertTo-ApprovedNetwork '10.22.8.50').Cidr '10.22.8.50/32' 'Single host becomes /32'
Assert-Rejected { ConvertTo-ApprovedNetwork '0.0.0.0/0' } 'IPv4 global access forbidden'
Assert-Rejected { ConvertTo-ApprovedNetwork '::/0' } 'IPv6 global access forbidden'
Assert-Rejected { ConvertTo-ApprovedNetwork 'Any' } 'Firewall keyword forbidden'
Assert-Rejected { ConvertTo-ApprovedNetwork '10.1' } 'Abbreviated IPv4 forbidden'
Assert-Rejected { ConvertTo-ApprovedNetwork '10.22.8.50/24' } 'Non-canonical subnet forbidden'
Assert-Rejected { ConvertTo-ApprovedNetwork '10.22.8.0/33' } 'Invalid prefix forbidden'
Assert-Rejected { ConvertTo-ApprovedNetwork '::ffff:10.22.8.50' } 'Mapped IPv6 forbidden'
Assert-Equal (Get-RdpPortScope 'TCP' @('3389')) 'Exclusive' 'Only TCP3389 can be changed'
Assert-Equal (Get-RdpPortScope '17' @('3389')) 'Exclusive' 'Only UDP3389 can be changed'
Assert-Equal (Get-RdpPortScope 'TCP' @('443')) 'Other' 'HTTPS never targeted'
Assert-Equal (Get-RdpPortScope 'TCP' @('3389','443')) 'Shared' 'Mixed HTTPS/RDP rule must block apply'
Assert-Equal (Get-RdpPortScope 'Any' @('Any')) 'Shared' 'Any protocol and port must block apply'
Assert-Equal (Get-RdpPortScope 'TCP' @('3000-4000')) 'Shared' 'RDP in range must block apply'
Assert-Equal (Get-RdpPortScope 'TCP' @('3389-3389')) 'Shared' 'Range not rewritten automatically'
Assert-Equal (Get-RdpPortScope 'TCP' @('5000-6000')) 'Other' 'Unrelated range untouched'
Assert-Equal (Get-RdpPortScope 'TCP' @('RPC')) 'Ambiguous' 'Unknown port keyword fails closed'
Assert-Equal (Get-RdpPortScope 'ICMPv4' @('Any')) 'Other' 'Nontransport protocol untouched'
Assert-Equal (Get-RdpPortScope '256' @('3389')) 'Shared' 'Any protocol cannot be rewritten'

# DER SAN with one DNS name. Reject truncation rather than trusting CN fallback.
$dnsBytes = [Text.Encoding]::ASCII.GetBytes('FleetAPP01V.goldbell.com.sg')
$sanBytes = [byte[]](@(0x30, ($dnsBytes.Length + 2), 0x82, $dnsBytes.Length) + $dnsBytes)
Assert-Equal (@(Get-SanDnsNames $sanBytes)[0]) 'FleetAPP01V.goldbell.com.sg' 'Parse SAN DNS bytes'
Assert-Rejected { Get-SanDnsNames ([byte[]]@(0x30,0x05,0x82,0x03,65)) } 'Truncated SAN rejected'
Assert-Equal (Test-SameAddresses @('10.22.8.50') @('10.22.8.50/32')) $true 'Windows may return /32 as a bare host'
Assert-Equal (Test-SameAddresses @('2001:db8::1/128') @('2001:0db8:0000::1')) $true 'IPv6 rendering does not break idempotency'
Assert-Equal (Test-SameAddresses @('10.22.8.50') @('10.22.8.51')) $false 'Different remote sources remain different'
Assert-Equal (Test-SameAddresses @('Any') @('10.22.8.50')) $false 'Broad source never equals a specific host'

# Execute the actual certificate helper without running the script entrypoint.
# Stub only Windows certificate-store, chain-build and key-access boundaries.
# Keep the real .NET OidCollection: Add returns an integer which must not leak
# into the successful thumbprint result consumed by Set-CimInstance.
& {
    $tokens = $null; $parseErrors = $null
    $ast = [Management.Automation.Language.Parser]::ParseFile("$PSScriptRoot/windows-vapt-remediation.ps1", [ref]$tokens, [ref]$parseErrors)
    Assert-Equal $parseErrors.Count 0 'Main Windows script parses'
    $helper = $ast.Find({ param($node)
        $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Assert-RdpCertificate'
    }, $true)
    . ([scriptblock]::Create($helper.Extent.Text))
    $RdpDnsName = 'FleetAPP01V.goldbell.com.sg'
    $thumbprint = '0123456789ABCDEF0123456789ABCDEF01234567'
    $rootThumbprint = 'ABCDEF0123456789ABCDEF0123456789ABCDEF01'
    $certificate = [pscustomobject]@{
        Subject = "CN=$RdpDnsName"; Issuer = 'CN=Test CA'; HasPrivateKey = $true
        NotBefore = (Get-Date).AddDays(-1); NotAfter = (Get-Date).AddDays(1)
        Extensions = @(
            [pscustomobject]@{ Oid = [pscustomobject]@{ Value = '2.5.29.17' }; RawData = $sanBytes },
            [pscustomobject]@{ Oid = [pscustomobject]@{ Value = '2.5.29.37' }; EnhancedKeyUsages = @([pscustomobject]@{ Value = '1.3.6.1.5.5.7.3.1' }) }
        )
    }
    $policy = New-Object Security.Cryptography.X509Certificates.X509ChainPolicy
    $chain = [pscustomobject]@{
        ChainPolicy = $policy
        ChainElements = @(
            [pscustomobject]@{ Certificate = [pscustomobject]@{ Thumbprint = $thumbprint } },
            [pscustomobject]@{ Certificate = [pscustomobject]@{ Thumbprint = $rootThumbprint } }
        )
    }
    $chain | Add-Member ScriptMethod Build { param($Candidate) return $true }
    $chain | Add-Member ScriptMethod Dispose { }
    function New-Object {
        param([string]$TypeName, [object[]]$ArgumentList)
        if ($TypeName -eq 'System.Security.Cryptography.X509Certificates.X509Chain') { return $chain }
        Microsoft.PowerShell.Utility\New-Object @PSBoundParameters
    }
    function Get-Item { param([string]$LiteralPath) return $certificate }
    function Get-ChildItem {
        param([string]$Path)
        if ($Path -eq 'Cert:\LocalMachine\Root') { [pscustomobject]@{ Thumbprint = $rootThumbprint } }
    }
    $script:KeyAccessCalls = 0
    function Assert-RdpCertificateKeyAccess { param($Certificate) $script:KeyAccessCalls++ }
    $result = @(Assert-RdpCertificate $thumbprint)
    Assert-Equal $result.Count 1 'Successful certificate validation emits exactly one pipeline item'
    Assert-Equal ($result[0] -is [string]) $true 'Certificate result is a string for WMI binding'
    Assert-Equal $result[0] $thumbprint 'Certificate result is the requested thumbprint'
    Assert-Equal $script:KeyAccessCalls 1 'Successful validation reaches the private-key guard'
    Assert-Equal $policy.ApplicationPolicy.Count 1 'Server authentication policy is registered'
}
# Exercise the actual production rollback function. Confirmation changes state after the
# initial preflight; the flow must reject it before broadening any address rule.
& {
    $tokens = $null; $parseErrors = $null
    $ast = [Management.Automation.Language.Parser]::ParseFile("$PSScriptRoot/windows-vapt-remediation.ps1", [ref]$tokens, [ref]$parseErrors)
    foreach ($name in @('Get-RuleInvariant','Get-FirewallProfileInvariant','Assert-RollbackState','Invoke-VaptRollback')) {
        $fn = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
        if ($null -ne $fn) { . ([scriptblock]::Create($fn.Extent.Text)) }
    }
    $machineGuid = 'synthetic-machine'
    function Assert-LocalRdpRule { param($Name) return $script:TestRollbackRule }
    function Get-NetFirewallPortFilter { process { [pscustomobject]@{ Protocol = 'TCP'; LocalPort = '3389'; RemotePort = 'Any'; DynamicTarget = 'Any' } } }
    function Get-NetFirewallApplicationFilter { process { [pscustomobject]@{ Program = 'Any'; Package = 'Any' } } }
    function Get-NetFirewallServiceFilter { process { [pscustomobject]@{ Service = 'TermService' } } }
    function Get-NetFirewallInterfaceFilter { process { [pscustomobject]@{ InterfaceAlias = 'Any' } } }
    function Get-NetFirewallInterfaceTypeFilter { process { [pscustomobject]@{ InterfaceType = 'Any' } } }
    function Get-NetFirewallSecurityFilter { process { [pscustomobject]@{ Authentication = 'NotRequired'; Encryption = 'NotRequired'; OverrideBlockRules = $false; LocalUser = 'Any'; RemoteUser = 'Any'; RemoteMachine = 'Any' } } }
    function Get-NetFirewallAddressFilter { process { [pscustomobject]@{ LocalAddress = @('Any'); RemoteAddress = @($script:TestRollbackAddress) } } }
    function Get-NetFirewallProfile {
        param($PolicyStore)
        $script:TestProfileReads++
        if ($script:TestRollbackScenario -eq 'BeforeWrite' -and $script:TestProfileReads -eq 3) {
            $script:TestRollbackProfile.DefaultInboundAction = 'Allow'
        }
        return $script:TestRollbackProfile
    }
    function Get-RdpRules { [pscustomobject]@{ Name = 'Test-RDP'; Scope = 'Exclusive'; Action = 'Allow'; PolicyStoreSourceType = $script:TestRollbackSource; RemoteAddress = @($script:TestRollbackAddress) } }
    function Set-NetFirewallRule {
        param([string[]]$RemoteAddress)
        process { $script:TestRollbackWrites++; $script:TestRollbackAddress = $RemoteAddress }
    }
    foreach ($scenario in @('RuleProfile','RemoteAddress','PolicySource','FirewallProfile','BeforeWrite','Unchanged','Declined')) {
        $script:TestRollbackRule = [pscustomobject]@{ Name = 'Test-RDP'; Enabled = 'True'; Direction = 'Inbound'; Action = 'Allow'; Profile = 'Domain'; EdgeTraversalPolicy = 'Block'; LooseSourceMapping = $false; LocalOnlyMapping = $false }
        $script:TestRollbackProfile = [pscustomobject]@{ Name = 'Domain'; Enabled = 'True'; DefaultInboundAction = 'Block'; AllowInboundRules = 'True'; AllowLocalFirewallRules = 'True' }
        $script:TestRollbackAddress = @('10.22.8.50'); $script:TestRollbackSource = 'Local'; $script:TestRollbackWrites = 0; $script:TestConfirmationCalls = 0; $script:TestProfileReads = 0
        $script:TestRollbackScenario = $scenario
        $script:TestRollbackSnapshot = [pscustomobject]@{
            SchemaVersion = 1; ComputerName = $env:COMPUTERNAME; MachineGuid = $machineGuid; Action = 'RdpFirewall'
            FirewallProfiles = Get-FirewallProfileInvariant
            Rules = @([pscustomobject]@{ Name = 'Test-RDP'; Invariant = Get-RuleInvariant $script:TestRollbackRule; Before = @('Any'); After = @('10.22.8.50') })
        }
        $script:TestProfileReads = 0
        $confirmRestore = {
            $script:TestConfirmationCalls++
            switch ($script:TestRollbackScenario) {
                'RuleProfile' { $script:TestRollbackRule.Profile = 'Public' }
                'RemoteAddress' { $script:TestRollbackAddress = @('10.22.8.99') }
                'PolicySource' { $script:TestRollbackSource = 'GroupPolicy' }
                'FirewallProfile' { $script:TestRollbackProfile.DefaultInboundAction = 'Allow' }
            }
            return ($script:TestRollbackScenario -ne 'Declined')
        }
        $rejected = $false
        $failure = $null
        try { Invoke-VaptRollback $script:TestRollbackSnapshot $confirmRestore | Out-Null } catch { $rejected = $true; $failure = $_ }
        Assert-Equal $script:TestConfirmationCalls 1 "Rollback reaches confirmation before $scenario drift; error: $failure"
        $expectedWrites = 0
        if ($scenario -eq 'Unchanged') { $expectedWrites = 1 }
        $expectedRejection = $scenario -notin @('Unchanged','Declined')
        Assert-Equal $script:TestRollbackWrites $expectedWrites "Rollback writes for $scenario"
        Assert-Equal $rejected $expectedRejection "Rollback rejection for $scenario; error: $failure"
    }
}
Write-Output "$script:Checks guard checks passed. Windows integration and live network validation are separate."
