<# File: add_auth_redirect_url.ps1 | Purpose: Add one exact URL to Supabase Auth Redirect URLs without touching other auth settings | Layer: tooling | Domain: auth | Deps: Supabase Management API, SUPABASE_ACCESS_TOKEN #>
# Usage (PowerShell):
#   $env:SUPABASE_ACCESS_TOKEN = '<personal access token>'   # https://supabase.com/dashboard/account/tokens
#   .\scripts\supabase\add_auth_redirect_url.ps1 -Url 'https://<extension-id>.chromiumapp.org/'
# Only uri_allow_list is PATCHed. Avoid `supabase config push`: it would overwrite the live
# auth config (site_url, providers, rate limits) with the local-dev values in supabase/config.toml.
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [string]$ProjectRef = 'lluidqwmyxuonvmcansp'
)
$ErrorActionPreference = 'Stop'

if (-not $env:SUPABASE_ACCESS_TOKEN) { throw 'Set $env:SUPABASE_ACCESS_TOKEN first (Dashboard > Account > Access Tokens).' }
if ($Url -match '\*') { throw 'Wildcards are refused: any extension could then receive Fitly sessions.' }

$api = "https://api.supabase.com/v1/projects/$ProjectRef/config/auth"
$headers = @{ Authorization = "Bearer $($env:SUPABASE_ACCESS_TOKEN)"; 'Content-Type' = 'application/json' }

$current = Invoke-RestMethod -Method Get -Uri $api -Headers $headers
$list = @()
if ($current.uri_allow_list) { $list = $current.uri_allow_list -split ',' | ForEach-Object { $_.Trim() } | Where-Object { $_ } }

Write-Host "site_url: $($current.site_url)"
Write-Host "Redirect URLs before ($($list.Count)):"; $list | ForEach-Object { Write-Host "  $_" }

if ($list -contains $Url) { Write-Host "Already present: $Url"; return }

$body = @{ uri_allow_list = (($list + $Url) -join ',') } | ConvertTo-Json
$updated = Invoke-RestMethod -Method Patch -Uri $api -Headers $headers -Body $body
Write-Host 'Redirect URLs after:'; ($updated.uri_allow_list -split ',') | ForEach-Object { Write-Host "  $_" }
