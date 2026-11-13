#!/usr/bin/env bash
# Minimal deployment script for an already provisioned Ouro environment.
# Initial setup must be run separately; this script only reconciles the
# existing installation.
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required." >&2
  exit 1
fi

npm ci
npm run build
node dist/src/app/reconcile.js

if [[ "${OURO_START_APP:-}" == "1" ]]; then
  node dist/src/app/api.js &
fi

if [[ "${OURO_START_WORKER:-}" == "1" ]]; then
  node dist/src/app/worker.js &
fi

wait
