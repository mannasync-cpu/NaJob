param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [Parameter(Mandatory = $true)][string]$BucketName,
  [string]$Location = "EUROPE-WEST2",
  [string]$ServiceAccountName = "xjobs-storage-sa"
)

$ErrorActionPreference = "Stop"

Write-Host "Configuring Google Cloud Storage bucket '$BucketName' in project '$ProjectId' ($Location)..."
gcloud services enable storage.googleapis.com --project $ProjectId

$existing = gcloud storage buckets list --project $ProjectId --filter="name=$BucketName" --format="value(name)" 2>$null
if (-not $existing) {
  gcloud storage buckets create "gs://$BucketName" `
    --project $ProjectId `
    --location $Location `
    --uniform-bucket-level-access `
    --public-access-prevention
}

$saEmail = "$ServiceAccountName@$ProjectId.iam.gserviceaccount.com"
$saExists = gcloud iam service-accounts list --project $ProjectId --filter="email=$saEmail" --format="value(email)" 2>$null
if (-not $saExists) {
  gcloud iam service-accounts create $ServiceAccountName `
    --project $ProjectId `
    --display-name "Xjobs & Frappe GCS Storage"
}

gcloud storage buckets add-iam-policy-binding "gs://$BucketName" `
  --member "serviceAccount:$saEmail" `
  --role "roles/storage.objectAdmin" | Out-Null

Write-Host ""
Write-Host "Bucket ready: gs://$BucketName"
Write-Host "To generate S3-interop HMAC keys for .env (do NOT commit keys to Git):"
Write-Host "  gcloud storage hmac create $saEmail --project $ProjectId"
Write-Host ""
Write-Host "Then set in .env:"
Write-Host "  STORAGE_MODE=s3"
Write-Host "  S3_ENDPOINT=https://storage.googleapis.com"
Write-Host "  S3_REGION=auto"
Write-Host "  S3_BUCKET=$BucketName"
