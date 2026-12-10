#!/usr/bin/env bash
set -euo pipefail

# Provision an isolated Nigerian corporate client HR & Payroll tenant in Frappe Bench
# Usage: ./provision-tenant.sh acme.hr.yourdomain.com "Acme Nigeria Ltd" <admin-password>

if [ "$#" -lt 3 ]; then
  echo "Usage: $0 <site-domain> <company-name> <admin-password>"
  exit 1
fi

SITE_DOMAIN="$1"
COMPANY_NAME="$2"
ADMIN_PASSWORD="$3"
DB_ROOT_PASSWORD="${DB_ROOT_PASSWORD:?DB_ROOT_PASSWORD must be set}"

bench new-site "$SITE_DOMAIN" \
  --mariadb-root-password "$DB_ROOT_PASSWORD" \
  --admin-password "$ADMIN_PASSWORD" \
  --install-app erpnext \
  --install-app hrms \
  --install-app lms \
  --install-app bvodac_ng_hr

bench --site "$SITE_DOMAIN" set-config -g enable_scheduler 1
bench --site "$SITE_DOMAIN" migrate

echo "Provisioned isolated Nigerian HR + LMS tenant: https://$SITE_DOMAIN ($COMPANY_NAME)"
