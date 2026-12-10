param(
  [Parameter(Mandatory = $true)][string]$ProjectId,
  [string]$InstanceName = "bvodac-recruit-vm",
  [string]$Zone = "europe-west2-a",
  [string]$MachineType = "e2-medium",
  [int]$DiskGb = 50
)

$ErrorActionPreference = "Stop"

Write-Host "Enabling Compute Engine API and provisioning '$InstanceName' ($MachineType) in '$ProjectId'..."
gcloud services enable compute.googleapis.com --project $ProjectId

gcloud compute instances create $InstanceName `
  --project $ProjectId `
  --zone $Zone `
  --machine-type $MachineType `
  --boot-disk-size "${DiskGb}GB" `
  --boot-disk-type pd-balanced `
  --image-family ubuntu-2404-lts-amd64 `
  --image-project ubuntu-os-cloud `
  --tags http-server,https-server `
  --metadata startup-script='#!/bin/bash
apt-get update -y
apt-get install -y docker.io docker-compose-plugin git ufw
systemctl enable --now docker
ufw allow OpenSSH
ufw allow 80/tcp
ufw allow 443/tcp
'

Write-Host "Ensuring firewall rules allow 80/tcp and 443/tcp..."
gcloud compute firewall-rules create allow-http-https-xjobs `
  --project $ProjectId `
  --allow tcp:80,tcp:443 `
  --target-tags http-server,https-server 2>$null | Out-Null

$ip = gcloud compute instances describe $InstanceName --project $ProjectId --zone $Zone --format="value(networkInterfaces[0].accessConfigs[0].natIP)"
Write-Host ""
Write-Host "GCP VM ready! External IP: $ip"
Write-Host "Point A records for your root/subdomains (api, hr, academy, jobs) to $ip, then SSH in:"
Write-Host "  gcloud compute ssh $InstanceName --project $ProjectId --zone $Zone"
