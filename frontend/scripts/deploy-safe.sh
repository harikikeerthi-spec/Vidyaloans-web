#!/usr/bin/env bash
set -euo pipefail

# Safe atomic Next.js deployment script for EC2.
# Builds into .next-staging, validates BUILD_ID and all referenced CSS/JS assets,
# preserves the previous .next as .next.prev for rollback, and verifies live HTTP 200.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${FRONTEND_DIR}"

MIN_FREE_MB="${MIN_FREE_MB:-1500}"
PORT="${PORT:-3000}"
PM2_APP_NAME="${PM2_APP_NAME:-}"

avail_kb="$(df -Pk "${FRONTEND_DIR}" | awk 'NR==2 {print $4}')"
avail_mb=$((avail_kb / 1024))
echo "[deploy-safe] Available disk space: ${avail_mb} MB (minimum required: ${MIN_FREE_MB} MB)"
if [ "${avail_mb}" -lt "${MIN_FREE_MB}" ]; then
  echo "[deploy-safe] ERROR: Insufficient disk space (${avail_mb} MB < ${MIN_FREE_MB} MB). Aborting before touching live build."
  exit 1
fi

rm -rf .next-staging
trap 'rm -rf .next-staging' EXIT

echo "[deploy-safe] Building into .next-staging..."
NEXT_DIST_DIR=".next-staging" npm run build

echo "[deploy-safe] Verifying .next-staging..."
NEXT_DIST_DIR=".next-staging" npm run build:verify

echo "[deploy-safe] Swapping .next atomically (preserving .next.prev)..."
if [ -d .next ]; then
  rm -rf .next.prev.old
  if [ -d .next.prev ]; then
    mv .next.prev .next.prev.old
  fi
  mv .next .next.prev
  mv .next-staging .next
  rm -rf .next.prev.old
else
  mv .next-staging .next
fi

rollback() {
  echo "[deploy-safe] ERROR: Live verification failed. Rolling back to .next.prev..."
  if [ -d .next.prev ]; then
    rm -rf .next.failed
    [ -d .next ] && mv .next .next.failed
    mv .next.prev .next
    if [ -n "${PM2_APP_NAME}" ] && command -v pm2 >/dev/null 2>&1; then
      pm2 reload "${PM2_APP_NAME}" || pm2 restart "${PM2_APP_NAME}" || true
    fi
  fi
  exit 1
}

if [ -n "${PM2_APP_NAME}" ] && command -v pm2 >/dev/null 2>&1; then
  echo "[deploy-safe] Reloading PM2 app '${PM2_APP_NAME}'..."
  pm2 reload "${PM2_APP_NAME}" || pm2 restart "${PM2_APP_NAME}"
  sleep 2
fi

if curl -fsS "http://127.0.0.1:${PORT}/" >/dev/null 2>&1; then
  echo "[deploy-safe] Verifying live routes and CSS assets on port ${PORT}..."
  curl -fsSI "http://127.0.0.1:${PORT}/login" >/dev/null || rollback
  css_urls="$(curl -fsS "http://127.0.0.1:${PORT}/" | grep -oE '/_next/static/chunks/[^"\\]+\.css' | sort -u)"
  if [ -z "${css_urls}" ]; then
    echo "[deploy-safe] ERROR: No CSS URLs found in homepage HTML."
    rollback
  fi
  for css in ${css_urls}; do
    curl -fsSI "http://127.0.0.1:${PORT}${css}" >/dev/null || rollback
  done
  echo "[deploy-safe] Live verification passed."
else
  echo "[deploy-safe] Note: No server listening on 127.0.0.1:${PORT}; build swap completed and verified on disk."
fi
