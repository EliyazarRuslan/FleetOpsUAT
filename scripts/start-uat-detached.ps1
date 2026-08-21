# Starts FleetOps HTTPS outside Cursor's process tree so UAT stays up
# after Cursor closes. Safe to re-run (stops listeners on 4010/4011/3004 first).
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

$node = (Get-Command node -ErrorAction Stop).Source
$ports = 4010, 4011, 3004

function Stop-UatListeners {
  $pids = @()
  foreach ($port in $ports) {
    $hits = netstat -ano | Select-String ":$port\s+.*LISTENING\s+(\d+)$"
    foreach ($hit in $hits) {
      if ($hit.Matches.Count -gt 0 -and $hit.Matches[0].Groups.Count -gt 1) {
        $pids += [int]$hit.Matches[0].Groups[1].Value
      }
    }
  }
  $pids = @($pids | Where-Object { $_ -gt 0 } | Sort-Object -Unique)
  foreach ($procId in $pids) {
    Stop-Process -Id $procId -Force -ErrorAction SilentlyContinue
  }
  if ($pids.Count -gt 0) { Start-Sleep -Seconds 2 }
}

Stop-UatListeners

# Win32_Process.Create is not a child of this shell / Cursor job object.
$startup = ([wmiclass] 'Win32_ProcessStartup').CreateInstance()
$startup.ShowWindow = 0
$result = ([wmiclass] 'Win32_Process').Create(
  "`"$node`" `"$Root\scripts\start-https.js`"",
  $Root,
  $startup
)
if ($result.ReturnValue -ne 0) {
  throw "Failed to start FleetOps UAT (WMI return $($result.ReturnValue))"
}
Write-Output "FleetOps UAT started detached pid=$($result.ProcessId) https://0.0.0.0:4010"
