param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [Parameter(Mandatory = $true)][string]$ApiUrl,
  [Parameter(Mandatory = $true)][string]$AdminSiteId,
  [string]$MobileSiteId = ""
)

$ErrorActionPreference = "Stop"

Write-Host "Building workspace packages + Admin & Mobile bundles for API: $ApiUrl"
$env:VITE_API_URL = $ApiUrl

pnpm --filter @xjobs/config build
pnpm --filter @xjobs/contracts build
pnpm --filter @xjobs/ui build
pnpm --filter @xjobs/admin build

firebase target:apply hosting admin $AdminSiteId --project $ProjectId
if ($MobileSiteId) {
  pnpm --filter @xjobs/mobile build
  firebase target:apply hosting mobile $MobileSiteId --project $ProjectId
  firebase deploy --only hosting:admin,hosting:mobile --project $ProjectId
} else {
  firebase deploy --only hosting:admin --project $ProjectId
}
