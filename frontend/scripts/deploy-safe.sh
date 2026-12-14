#!/usr/bin/env bash
set -euo pipefail

# Safe atomic Next.js deployment script for EC2.
# Builds into .next-staging, validates BUILD_ID and all referenced CSS/JS assets,
# preserves the previous .next as .next.prev until all live checks pass,
# guarantees rollback on PM2 or live-check failure, and prints a deployment summary.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
FRONTEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
REPO_ROOT="$(cd "${FRONTEND_DIR}/.." && pwd)"
cd "${FRONTEND_DIR}"

MIN_FREE_MB="${MIN_FREE_MB:-1500}"
PORT="${PORT:-3000}"
PM2_APP_NAME="${PM2_APP_NAME:-}"
LISTEN_TIMEOUT_SEC="${LISTEN_TIMEOUT_SEC:-15}"

SWAPPED=0
ROLLING_BACK=0
PREV_BUILD_ID="none"
NEW_BUILD_ID="unknown"
PM2_STATUS="skipped (PM2_APP_NAME not set)"

GIT_COMMIT="$(git -C "${REPO_ROOT}" rev-parse --short HEAD 2>/dev/null || echo "unknown")"
GIT_SUBJECT="$(git -C "${REPO_ROOT}" log -1 --pretty=%s 2>/dev/null || echo "")"

cleanup_on_exit() {
  rm -rf .next-staging
}
trap cleanup_on_exit EXIT

rollback() {
  if [ "${ROLLING_BACK}" -eq 1 ]; then
    return 0
  fi
  ROLLING_BACK=1

  echo "[deploy-safe] ERROR: Deployment failed. Rolling back to previous build..."
  if [ -d .next.prev ]; then
    rm -rf .next.failed
    if [ -d .next ]; then
      mv .next .next.failed
    fi
    mv .next.prev .next
    if [ -d .next.prev.old ]; then
      mv .next.prev.old .next.prev
    fi

    local restored_build_id
    restored_build_id="$(tr -d '[:space:]' < "${FRONTEND_DIR}/.next/BUILD_ID" 2>/dev/null || echo "unknown")"
    echo "[deploy-safe] Restored .next (BUILD_ID=${restored_build_id}). Failed build moved to .next.failed."

    if [ -n "${PM2_APP_NAME}" ]; then
      if command -v pm2 >/dev/null 2>&1; then
        echo "[deploy-safe] Reloading PM2 app '${PM2_APP_NAME}' for rollback..."
        pm2 reload "${PM2_APP_NAME}" || pm2 restart "${PM2_APP_NAME}" || echo "[deploy-safe] WARNING: PM2 reload/restart failed during rollback."
      else
        echo "[deploy-safe] WARNING: 'pm2' command not found during rollback."
      fi
    fi
  else
    echo "[deploy-safe] WARNING: No .next.prev backup found to restore."
  fi

  echo "============================================================"
  echo "[deploy-safe] DEPLOYMENT SUMMARY"
  echo "============================================================"
  echo "  Status            : FAILED (ROLLED BACK)"
  echo "  Git Commit        : ${GIT_COMMIT}"
  echo "  Attempted Build   : ${NEW_BUILD_ID}"
  echo "  Restored Build ID : $(tr -d '[:space:]' < "${FRONTEND_DIR}/.next/BUILD_ID" 2>/dev/null || echo "none")"
  echo "============================================================"
  exit 1
}

on_error() {
  local exit_code=$?
  if [ "${SWAPPED}" -eq 1 ] && [ "${ROLLING_BACK}" -eq 0 ]; then
    echo "[deploy-safe] ERROR: Unexpected failure (exit ${exit_code}) after build swap."
    rollback
  fi
  exit "${exit_code}"
}
trap on_error ERR

avail_kb="$(df -Pk "${FRONTEND_DIR}" | awk 'NR==2 {print $4}')"
avail_mb=$((avail_kb / 1024))
echo "[deploy-safe] Available disk space: ${avail_mb} MB (minimum required: ${MIN_FREE_MB} MB)"
if [ "${avail_mb}" -lt "${MIN_FREE_MB}" ]; then
  echo "[deploy-safe] ERROR: Insufficient disk space (${avail_mb} MB < ${MIN_FREE_MB} MB). Aborting before touching live build."
  exit 1
fi

if [ -f "${FRONTEND_DIR}/.next/BUILD_ID" ]; then
  PREV_BUILD_ID="$(tr -d '[:space:]' < "${FRONTEND_DIR}/.next/BUILD_ID" 2>/dev/null || echo "unknown")"
fi
echo "[deploy-safe] Active production BUILD_ID before deploy: ${PREV_BUILD_ID}"

rm -rf .next-staging

echo "[deploy-safe] Building into .next-staging..."
if ! NEXT_DIST_DIR=".next-staging" npm run build; then
  echo "[deploy-safe] ERROR: Staging build failed. Active .next (${PREV_BUILD_ID}) was not modified."
  exit 1
fi

echo "[deploy-safe] Verifying .next-staging..."
if ! NEXT_DIST_DIR=".next-staging" npm run build:verify; then
  echo "[deploy-safe] ERROR: Staging build verification failed. Active .next (${PREV_BUILD_ID}) was not modified."
  exit 1
fi

NEW_BUILD_ID="$(tr -d '[:space:]' < "${FRONTEND_DIR}/.next-staging/BUILD_ID" 2>/dev/null || echo "unknown")"

echo "[deploy-safe] Swapping .next atomically (preserving .next.prev until live checks pass)..."
if [ -d .next ]; then
  rm -rf .next.prev.old
  if [ -d .next.prev ]; then
    mv .next.prev .next.prev.old
  fi
  mv .next .next.prev
  mv .next-staging .next
else
  mv .next-staging .next
fi
SWAPPED=1

if [ -n "${PM2_APP_NAME}" ]; then
  if ! command -v pm2 >/dev/null 2>&1; then
    echo "[deploy-safe] ERROR: PM2_APP_NAME='${PM2_APP_NAME}' is set, but 'pm2' command was not found."
    rollback
  fi

  echo "[deploy-safe] Reloading PM2 app '${PM2_APP_NAME}'..."
  if pm2 reload "${PM2_APP_NAME}"; then
    PM2_STATUS="reloaded (${PM2_APP_NAME})"
  else
    echo "[deploy-safe] WARNING: pm2 reload failed; attempting pm2 restart '${PM2_APP_NAME}'..."
    if pm2 restart "${PM2_APP_NAME}"; then
      PM2_STATUS="restarted (${PM2_APP_NAME})"
    else
      echo "[deploy-safe] ERROR: Both pm2 reload and pm2 restart failed for '${PM2_APP_NAME}'."
      rollback
    fi
  fi
  sleep 2
fi

echo "[deploy-safe] Waiting for frontend listener on http://127.0.0.1:${PORT}/ (timeout: ${LISTEN_TIMEOUT_SEC}s)..."
listener_ready=0
for _ in $(seq 1 "${LISTEN_TIMEOUT_SEC}"); do
  if curl -fsS --max-time 5 "http://127.0.0.1:${PORT}/" >/dev/null 2>&1; then
    listener_ready=1
    break
  fi
  sleep 1
done

if [ "${listener_ready}" -ne 1 ]; then
  echo "[deploy-safe] ERROR: No frontend listener responding on http://127.0.0.1:${PORT}/ after ${LISTEN_TIMEOUT_SEC}s."
  rollback
fi

echo "[deploy-safe] Verifying homepage (/) on port ${PORT}..."
home_html="$(curl -fsS --max-time 10 "http://127.0.0.1:${PORT}/")" || {
  echo "[deploy-safe] ERROR: Homepage (/) failed HTTP 200 verification."
  rollback
}

echo "[deploy-safe] Verifying login page (/login) on port ${PORT}..."
login_html="$(curl -fsS --max-time 10 "http://127.0.0.1:${PORT}/login")" || {
  echo "[deploy-safe] ERROR: Login page (/login) failed HTTP 200 verification."
  rollback
}

combined_html="${home_html}"$'\n'"${login_html}"

css_urls="$(printf '%s\n' "${combined_html}" | grep -oE '/_next/static/[^"'\''\\[:space:]<>]+\.css' | sort -u || true)"
if [ -z "${css_urls}" ]; then
  echo "[deploy-safe] ERROR: No CSS asset URLs found in homepage or login HTML."
  rollback
fi

css_total=0
css_checked=0
for css in ${css_urls}; do
  css_total=$((css_total + 1))
  if ! curl -fsS --max-time 10 -o /dev/null "http://127.0.0.1:${PORT}${css}"; then
    echo "[deploy-safe] ERROR: CSS asset failed verification: ${css}"
    rollback
  fi
  css_checked=$((css_checked + 1))
done

js_urls="$(printf '%s\n' "${combined_html}" | grep -oE '/_next/static/[^"'\''\\[:space:]<>]+\.js' | sort -u || true)"
if [ -z "${js_urls}" ]; then
  echo "[deploy-safe] ERROR: No JS asset URLs found in homepage or login HTML."
  rollback
fi

js_total=0
js_checked=0
for js in ${js_urls}; do
  js_total=$((js_total + 1))
  if ! curl -fsS --max-time 10 -o /dev/null "http://127.0.0.1:${PORT}${js}"; then
    echo "[deploy-safe] ERROR: JS asset failed verification: ${js}"
    rollback
  fi
  js_checked=$((js_checked + 1))
done

# All live checks passed; clean up the older rotated backup while preserving .next.prev
rm -rf .next.prev.old

echo "============================================================"
echo "[deploy-safe] DEPLOYMENT SUMMARY"
echo "============================================================"
echo "  Status            : SUCCESS"
if [ -n "${GIT_SUBJECT}" ]; then
  echo "  Git Commit        : ${GIT_COMMIT} (${GIT_SUBJECT})"
else
  echo "  Git Commit        : ${GIT_COMMIT}"
fi
echo "  Active Build ID   : ${NEW_BUILD_ID}"
echo "  Previous Build ID : ${PREV_BUILD_ID}"
echo "  PM2 Action        : ${PM2_STATUS}"
echo "  Live Listener     : OK (http://127.0.0.1:${PORT})"
echo "  Homepage (/)      : HTTP 200 OK"
echo "  Login (/login)    : HTTP 200 OK"
echo "  CSS Assets        : ${css_checked}/${css_total} verified"
echo "  JS Assets         : ${js_checked}/${js_total} verified"
echo "  Rollback Backup   : .next.prev preserved"
echo "============================================================"
