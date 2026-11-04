# Pure validation helpers. Compatible with Windows PowerShell 5.1; no host changes.
Set-StrictMode -Version Latest

function ConvertTo-ApprovedNetwork([string]$Value) {
    $parts = $Value.Split('/')
    $ip = $null
    if ($parts.Count -gt 2 -or -not [Net.IPAddress]::TryParse($parts[0], [ref]$ip)) {
        throw "Use a literal IP or canonical CIDR subnet: $Value"
    }
    if ($ip.IsIPv4MappedToIPv6 -or $parts[0].Contains('%')) { throw "Mapped/scoped IP not supported: $Value" }
    $bytes = $ip.GetAddressBytes()
    if ($bytes.Length -eq 4 -and $parts[0] -notmatch '^\d{1,3}(\.\d{1,3}){3}$') {
        throw "Abbreviated IPv4 is not allowed: $Value"
    }
    $prefix = $bytes.Length * 8
    if ($parts.Count -eq 2) {
        if ($parts[1] -notmatch '^\d{1,3}$') { throw "Invalid prefix: $Value" }
        $prefix = [int]$parts[1]
    }
    if ($prefix -le 0 -or $prefix -gt ($bytes.Length * 8)) { throw "Invalid/global subnet: $Value" }
    if ([Net.IPAddress]::IsLoopback($ip) -or $ip.Equals([Net.IPAddress]::Any) -or
        $ip.Equals([Net.IPAddress]::IPv6Any) -or $ip.IsIPv6Multicast -or
        ($bytes.Length -eq 4 -and $bytes[0] -ge 224)) { throw "Not an admin source address: $Value" }
    for ($i = 0; $i -lt $bytes.Length; $i++) {
        $bits = [Math]::Max(0, [Math]::Min(8, $prefix - ($i * 8)))
        $mask = (0xff -shl (8 - $bits)) -band 0xff
        if (($bytes[$i] -band $mask) -ne $bytes[$i]) { throw "Use the canonical subnet network address: $Value" }
    }
    [pscustomobject]@{ Address = $ip; Prefix = $prefix; Cidr = "$($ip.ToString())/$prefix" }
}

function Test-IpInNetwork([string]$Address, [string]$Network) {
    $candidate = (ConvertTo-ApprovedNetwork $Address).Address.GetAddressBytes()
    $subnet = ConvertTo-ApprovedNetwork $Network
    $networkBytes = $subnet.Address.GetAddressBytes()
    if ($candidate.Length -ne $networkBytes.Length) { return $false }
    for ($i = 0; $i -lt $candidate.Length; $i++) {
        $bits = [Math]::Max(0, [Math]::Min(8, $subnet.Prefix - ($i * 8)))
        $mask = (0xff -shl (8 - $bits)) -band 0xff
        if (($candidate[$i] -band $mask) -ne ($networkBytes[$i] -band $mask)) { return $false }
    }
    return $true
}

function Test-SameAddresses($Left, $Right) {
    $normalize = {
        param($Values)
        @($Values | ForEach-Object {
            try { (ConvertTo-ApprovedNetwork ([string]$_)).Cidr }
            catch { ([string]$_).ToLowerInvariant() } # Preserve Windows address keywords for before-state comparison.
        } | Sort-Object -Unique) -join ','
    }
    return ((& $normalize $Left) -eq (& $normalize $Right))
}

function Get-RdpPortScope([string]$Protocol, [string[]]$Ports) {
    if ($Protocol -notin @('TCP','UDP','6','17','Any','256')) { return 'Other' }
    $tokens = @($Ports | ForEach-Object { $_.Split(',') } | ForEach-Object { $_.Trim() })
    if ($tokens.Count -eq 0) { return 'Ambiguous' }
    if ($tokens.Count -eq 1 -and $tokens[0] -eq '3389' -and $Protocol -notin @('Any','256')) {
        return 'Exclusive'
    }
    $ambiguous = $false
    foreach ($port in $tokens) {
        if ($port -in @('Any','3389')) { return 'Shared' }
        if ($port -match '^(\d+)-(\d+)$') {
            if ([int]$Matches[1] -le 3389 -and [int]$Matches[2] -ge 3389) { return 'Shared' }
        } elseif ($port -notmatch '^\d+$') { $ambiguous = $true }
    }
    if ($ambiguous) { return 'Ambiguous' }
    return 'Other'
}

function Read-DerLength([byte[]]$Bytes, [ref]$Offset) {
    if ($Offset.Value -ge $Bytes.Length) { throw 'Truncated SAN DER length.' }
    $length = [int]$Bytes[$Offset.Value]; $Offset.Value++
    if (($length -band 0x80) -ne 0) {
        $count = $length -band 0x7f
        if ($count -lt 1 -or $count -gt 4 -or ($Offset.Value + $count) -gt $Bytes.Length) { throw 'Invalid SAN DER length.' }
        $length = 0
        for ($i = 0; $i -lt $count; $i++) {
            $length = ($length * 256) + $Bytes[$Offset.Value]; $Offset.Value++
        }
    }
    if ($length -lt 0 -or ($Offset.Value + $length) -gt $Bytes.Length) { throw 'Truncated SAN DER value.' }
    return $length
}

function Get-SanDnsNames([byte[]]$Bytes) {
    if ($Bytes.Length -lt 2 -or $Bytes[0] -ne 0x30) { throw 'Invalid SAN DER sequence.' }
    $offset = 1
    $length = Read-DerLength $Bytes ([ref]$offset)
    $end = $offset + $length
    if ($end -ne $Bytes.Length) { throw 'Trailing SAN DER data.' }
    while ($offset -lt $end) {
        $tag = $Bytes[$offset]; $offset++
        $itemLength = Read-DerLength $Bytes ([ref]$offset)
        if ($tag -eq 0x82) {
            if ($itemLength -eq 0) { throw 'Empty DNS SAN.' }
            for ($i = $offset; $i -lt ($offset + $itemLength); $i++) {
                if ($Bytes[$i] -gt 127 -or $Bytes[$i] -eq 0) { throw 'Invalid DNS SAN.' }
            }
            [Text.Encoding]::ASCII.GetString($Bytes, $offset, $itemLength)
        }
        $offset += $itemLength
    }
}
