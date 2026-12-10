# Multi-Cloud Deployment Guide (Google Cloud + Firebase Hosting + Domain DNS)

This architecture gives users **one unified platform under a single root domain** (for example `bvodacrecruit.com`) using subdomains, without paying per-seat SaaS fees.

---

## 1. Website & Subdomain Map

| Subdomain | Purpose | Where It Runs |
|---|---|---|
| `bvodacrecruit.com` / `jobs.<domain>` | Main website: Homepage, Job Board, Candidate Portal, Employer Portal, Career Services + AI ATS Scorer, Academy + Certificates, HR Solutions, Partnerships, Talent & Community | Docker container (`xjobs-web`, Next.js 16 SSR) on GCP Compute Engine VM *(or Hostinger KVM VPS)* |
| `admin.<domain>` | Admin Console SPA (10 MFA-protected routes) | **Firebase Hosting** (`apps/admin/dist`) — `$0/mo` Spark tier |
| `app.<domain>` *(optional)* | Mobile web preview | **Firebase Hosting** (`apps/mobile/dist`) |
| `api.<domain>` | Shared REST API + Swagger `/docs` | Docker container (`xjobs-api`) + PostgreSQL 16 + GCS CV storage |
| `hr.<domain>` (and `<client>.hr.<domain>`) | **Frappe HR + `bvodac_ng_hr`** (Employee Self-Service, Nigerian NTA 2025 Payroll, Attendance, EWA, 360 Appraisals) | Docker (`frappe-backend`, `frappe-worker`, `frappe-scheduler`, MariaDB, Redis) |
| `academy.<domain>` | **Frappe LMS** (Self-paced courses & corporate cohorts) | Served by the same Frappe Docker bench |

> **Why Google Colab cannot host Frappe HR or APIs:** Google Colab notebooks run in temporary sessions that sleep/disconnect and wipe ephemeral containers, and do not expose persistent HTTPS subdomains, MariaDB/PostgreSQL, or background RQ workers. Use **Google Cloud Compute Engine + Cloud Storage + Firebase Hosting** instead (which *does* support GCP credits!).

---

## 2. Monthly Hosting Cost Breakdown (Google Cloud + Firebase)

### Option A — Single Budget GCP VM + Firebase + GCS (Recommended Launch)
1. **Firebase Hosting** (`admin.<domain>`, static assets): **$0 / mo** (Spark free tier: 10 GB storage, 360 MB/day transfer).
2. **Google Cloud Storage** (private CVs, payslips, encrypted backups): **~$0.50 – $2 / mo** ($0.02/GB/mo).
3. **GCP Compute Engine `e2-medium`** (2 vCPU, 4 GB RAM + 50 GB `pd-balanced` disk, running Xjobs API + Web + Postgres + Frappe HR/LMS in Docker):
   - `us-central1`: **~$24.46 / mo** compute + ~$5 disk = **~$29–$32 / mo** (or ~$15–$20/mo with 1-yr/3-yr CUD).
   - `europe-west2` (London — lowest latency to Lagos/Nigeria): **~$31.51 / mo** compute + ~$5 disk = **~$36–$40 / mo**.
   - **Total Budget Launch:** **~$30 – $42 / month** (covered by GCP credits if you have them!).

### Option B — Scaled Production GCP VM (`e2-standard-2`, 2 dedicated vCPU, 8 GB RAM)
- Better headroom when onboarding multiple corporate Frappe HR tenants simultaneously:
  - `us-central1`: **~$48.92 / mo** compute + disk/GCS ≈ **$55–$60 / mo**.
  - `europe-west2` (London): **~$65.06 / mo** compute + disk/GCS ≈ **$72–$78 / mo**.

### Option C — Managed Frappe Cloud (Zero Server Ops for Frappe Only)
- If you prefer **not** to manage Frappe's MariaDB/Redis containers yourself, **Frappe Cloud** (`frappecloud.com`) hosts Frappe HR + LMS with unlimited users:
  - Shared Site Plans start at **$5/mo** (Tiny), **$25/mo** (supports custom private bench apps like `bvodac_ng_hr`), **$50/mo+** for heavier traffic.
  - Dedicated managed VMs start around **$5–$20/mo** (single VM) or **$40–$125+/mo** (managed multi-node production).
  - You still keep Xjobs API/Web on GCP/Firebase and set `FRAPPE_HR_URL=https://<your-site>.frappe.cloud`.

---

## 3. Step-by-Step Deployment Commands

### Step 1: Provision Google Cloud Storage (CVs & Backups)
```powershell
./infra/deploy/setup-gcs.ps1 -ProjectId "<YOUR_GCP_PROJECT_ID>" -BucketName "bvodac-recruit-prod-storage" -Location "EUROPE-WEST2"
gcloud storage hmac create xjobs-storage-sa@<YOUR_GCP_PROJECT_ID>.iam.gserviceaccount.com --project <YOUR_GCP_PROJECT_ID>
```
Copy the printed `Access ID` and `Secret` into `.env` (`STORAGE_MODE=s3`, `S3_ENDPOINT=https://storage.googleapis.com`, `S3_REGION=auto`, `S3_BUCKET=...`).

### Step 2: Provision GCP Compute Engine VM (or Hostinger KVM VPS)
```powershell
./infra/deploy/setup-gcp-vm.ps1 -ProjectId "<YOUR_GCP_PROJECT_ID>" -Zone "europe-west2-a" -MachineType "e2-medium"
```
Point DNS `A` records in your domain registrar (e.g., Hostinger DNS) to the VM's external IP for `@`, `jobs`, `api`, `hr`, and `academy`.

### Step 3: Deploy Backend Stack on the VM
SSH into the VM, clone your Git repo, copy `.env.example` to `.env` with production secrets (`PAYSTACK_*`, `JWT_*`, `MFA_ENCRYPTION_KEY`, `S3_*`, `POSTGRES_PASSWORD`, `FRAPPE_DB_ROOT_PASSWORD`), and run:
```bash
export WEB_DOMAIN="jobs.yourdomain.com"
export API_DOMAIN="api.yourdomain.com"
export HR_DOMAIN="hr.yourdomain.com"
export LMS_DOMAIN="academy.yourdomain.com"
./infra/deploy/deploy-vps.sh
```
Then initialize your main Frappe HR + LMS site:
```bash
docker compose -f infra/docker-compose.prod.yml exec frappe-backend \
  /bin/bash -c "DB_ROOT_PASSWORD='$FRAPPE_DB_ROOT_PASSWORD' /home/frappe/frappe-bench/apps/bvodac_ng_hr/../../provision-tenant.sh hr.yourdomain.com 'BVODAC Ltd' '<ADMIN_PASS>'"
```

### Step 4: Deploy Admin Console to Firebase Hosting
```powershell
./infra/deploy/deploy-firebase.ps1 `
  -ProjectId "<YOUR_FIREBASE_PROJECT_ID>" `
  -ApiUrl "https://api.yourdomain.com" `
  -AdminSiteId "<YOUR_ADMIN_SITE_ID>"
```
Finally, point `admin.<yourdomain>` CNAME/A records to Firebase Hosting as shown in the Firebase Console.
