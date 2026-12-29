#!/usr/bin/env bash
# Setup dan deploy backend JasaKita di VPS Ubuntu/Debian x86_64. Jalankan sebagai root.
# Aman dijalankan ulang: .env.production yang sudah ada tidak ditimpa.
#
#   bash setup-vps.sh
#
# Opsional (hanya dipakai saat .env.production pertama kali dibuat):
#   API_DOMAIN=api.domainku.com WEB_ORIGIN=https://app.domainku.com bash setup-vps.sh
set -euo pipefail

REPO="${REPO:-binta-13/Jasa-Lokal-BE}"
REF="${REF:-main}"
DEPLOY_PATH="${DEPLOY_PATH:-/opt/jasakita}"

[ "$(id -u)" = "0" ] || { echo "Jalankan sebagai root (sudo)." >&2; exit 1; }
[ "$(uname -m)" = "x86_64" ] || { echo "Image hanya tersedia untuk x86_64/amd64." >&2; exit 1; }

echo "==> Memasang dependensi"
apt-get update -qq
apt-get install -y -qq ca-certificates curl openssl
if ! docker compose version >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi

# Cadangan memori untuk VPS kecil.
if [ -z "$(swapon --show --noheadings)" ] && [ ! -e /swapfile ]; then
  echo "==> Membuat swap 2 GB"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  echo "/swapfile none swap sw 0 0" >> /etc/fstab
fi

echo "==> Mengunduh konfigurasi ($REPO@$REF)"
mkdir -p "$DEPLOY_PATH/infra/postgres"
cd "$DEPLOY_PATH"
for file in docker-compose.prod.yml infra/postgres/bootstrap.sh; do
  curl -fsSL "https://raw.githubusercontent.com/$REPO/$REF/$file" -o "$file"
done

if [ ! -f .env.production ]; then
  echo "==> Membuat .env.production"
  if [ -z "${API_DOMAIN:-}" ]; then
    public_ip="$(curl -4fsS https://api.ipify.org)"
    API_DOMAIN="${public_ip//./-}.sslip.io"
  fi
  WEB_ORIGIN="${WEB_ORIGIN:-http://localhost:3000}"
  owner="${REPO%%/*}"
  # Hex: aman dipakai di dalam URL koneksi tanpa encoding.
  secret() { openssl rand -hex 24; }
  rabbit_password="$(secret)"

  umask 077
  {
    cat <<ENV
IMAGE_REGISTRY=ghcr.io
IMAGE_OWNER=${owner,,}
IMAGE_TAG=latest
API_DOMAIN=$API_DOMAIN
GATEWAY_PORT=4000
WEB_ORIGIN=$WEB_ORIGIN
CORS_ORIGIN=$WEB_ORIGIN
LOG_LEVEL=info
RATE_LIMIT_WINDOW_MS=60000
# Di belakang Caddy semua client terhitung sebagai satu IP, jadi batas ini berlaku global.
RATE_LIMIT_MAX=1200
JWT_SECRET=$(openssl rand -hex 48)
# SameSite=None diperlukan selama FE (localhost) dan API berbeda situs.
# Ganti ke lax setelah keduanya berada di bawah satu domain induk.
COOKIE_SECURE=true
COOKIE_SAMESITE=none
COOKIE_DOMAIN=
PAYMENT_PROVIDER=mock
PAYMENT_WEBHOOK_SECRET=$(secret)
POSTGRES_USER=jasakita
POSTGRES_DB=jasakita
POSTGRES_ADMIN_PASSWORD=$(secret)
RABBITMQ_USER=jasakita
RABBITMQ_PASSWORD=$rabbit_password
MESSAGE_BROKER_URL=amqp://jasakita:$rabbit_password@rabbitmq:5672
ENV
    for name in auth provider catalog order payment search notification review; do
      password="$(secret)"
      echo "${name^^}_DB_PASSWORD=$password"
      echo "${name^^}_DATABASE_URL=postgresql://jasakita_$name:$password@postgres:5432/jasakita_$name"
    done
  } > .env.production.tmp
  mv .env.production.tmp .env.production
fi

compose() {
  docker compose --env-file .env.production -f docker-compose.prod.yml "$@"
}

echo "==> Menjalankan service"
compose pull
compose run --rm db-bootstrap
compose run --rm migrations
compose up -d --remove-orphans

domain="$(sed -n 's/^API_DOMAIN=//p' .env.production)"
echo "==> Menunggu https://$domain/ready"
for _ in $(seq 1 36); do
  if body="$(curl -fsS --max-time 5 "https://$domain/ready" 2>/dev/null)" &&
    [[ "$body" == *'"status":"ready"'* ]]; then
    echo "Berhasil. Base URL untuk FE: https://$domain/api/v1"
    exit 0
  fi
  sleep 5
done

echo "API belum siap lewat HTTPS. Pastikan port 80 dan 443 terbuka di firewall provider." >&2
compose ps
compose logs --tail 30 caddy api-gateway
exit 1
