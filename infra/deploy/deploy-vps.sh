#!/usr/bin/env bash
set -euo pipefail

# Universal Linux VM bootstrap & deploy script (works on GCP Compute Engine VM or Hostinger KVM VPS)

if [ ! -f ".env" ]; then
  echo "ERROR: .env missing in repository root. Copy .env.example to .env and populate production secrets."
  exit 1
fi

docker compose -f infra/docker-compose.prod.yml pull postgres caddy frappe-mariadb frappe-redis-cache frappe-redis-queue || true
docker compose -f infra/docker-compose.prod.yml build --pull
docker compose -f infra/docker-compose.prod.yml up -d

echo "Waiting for API health check..."
for i in $(seq 1 20); do
  if curl -fsS http://127.0.0.1:4000/health >/dev/null 2>&1; then
    echo "API healthy!"
    exit 0
  fi
  sleep 3
done

echo "API did not report healthy in time; inspect logs with: docker compose -f infra/docker-compose.prod.yml logs -f xjobs-api"
exit 1
