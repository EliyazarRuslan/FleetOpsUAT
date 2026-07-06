Param(
  [string]$Uri = "https://fleetopsuat.goldbell.com.sg:4010/api/auth/sso/callback",
  [string]$TargetAppId = "a98074a4-8382-4e01-8890-8b7642f925a3",
  [string]$TenantId = "6ab08777-0e0a-4b6f-b5cf-bef4509b03d2"
)

# Uses device code flow with Microsoft Graph Command Line Tools (well-known public client)
# so an admin can sign in interactively and patch the app registration.
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$MgCliClientId = "14d82eec-204b-4c2f-b7e8-296a70dab67e"
$scope = "https://graph.microsoft.com/Application.ReadWrite.All offline_access"

Write-Host "Requesting device code..." -ForegroundColor Cyan
$dcBody = @{ client_id = $MgCliClientId; scope = $scope }
$dc = Invoke-RestMethod -Method POST -Uri "https://login.microsoftonline.com/$TenantId/oauth2/v2.0/devicecode" -Body $dcBody

Write-Host ""
Write-Host "============================================================" -ForegroundColor Yellow
Write-Host " Open this URL:   $($dc.verification_uri)" -ForegroundColor Yellow
Write-Host " Enter the code:  $($dc.user_code)" -ForegroundColor Yellow
Write-Host " Sign in as an Azure AD ADMIN (owner of app $TargetAppId)" -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Yellow
Write-Host ""

try { Start-Process $dc.verification_uri } catch {}

$interval = [int]$dc.interval
if ($interval -lt 5) { $interval = 5 }
$deadline = (Get-Date).AddSeconds([int]$dc.expires_in)
$token = $null
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds $interval
  try {
    $tokBody = @{
      grant_type = "urn:ietf:params:oauth:grant-type:device_code"
      client_id  = $MgCliClientId
      device_code = $dc.device_code
    }
    $tokResp = Invoke-RestMethod -Method POST -Uri "https://login.microsoftonline.com/$TenantId/oauth2/v2.0/token" -Body $tokBody -ErrorAction Stop
    $token = $tokResp.access_token
    break
  } catch {
    $raw = $null
    if ($_.ErrorDetails) { $raw = $_.ErrorDetails.Message }
    if ($raw -and $raw -match '"error"\s*:\s*"authorization_pending"') { Write-Host "." -NoNewline; continue }
    if ($raw -and $raw -match '"error"\s*:\s*"slow_down"') { $interval += 5; Write-Host "~" -NoNewline; continue }
    Write-Host ""; Write-Host "Token error: $raw" -ForegroundColor Red; exit 1
  }
}
if (-not $token) { Write-Host "Timed out waiting for sign-in."; exit 1 }
Write-Host ""
Write-Host "Admin token acquired." -ForegroundColor Green

$headers = @{ Authorization = "Bearer $token"; "Content-Type" = "application/json" }
$app = Invoke-RestMethod -Method GET -Uri "https://graph.microsoft.com/v1.0/applications(appId='$TargetAppId')" -Headers $headers
$objectId = $app.id
Write-Host "Found app '$($app.displayName)' (objectId=$objectId)"

$existing = @($app.web.redirectUris)
Write-Host "Current Web redirect URIs:"
$existing | ForEach-Object { Write-Host "  - $_" }

if ($existing -contains $Uri) {
  Write-Host "URI already registered: $Uri" -ForegroundColor Yellow
  exit 0
}
$updated = $existing + $Uri
$patch = @{ web = @{ redirectUris = $updated } } | ConvertTo-Json -Depth 5
Write-Host "Adding: $Uri"
Invoke-RestMethod -Method PATCH -Uri "https://graph.microsoft.com/v1.0/applications/$objectId" -Headers $headers -Body $patch | Out-Null

$after = Invoke-RestMethod -Method GET -Uri "https://graph.microsoft.com/v1.0/applications/$objectId" -Headers $headers
Write-Host ""
Write-Host "Updated Web redirect URIs:" -ForegroundColor Green
$after.web.redirectUris | ForEach-Object { Write-Host "  - $_" }
