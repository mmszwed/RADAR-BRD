#!/bin/sh
# Each run owns a new Compose project and its disposable database.
set -eu
cd "$(dirname "$0")/.."
root=$(pwd)
project="radar-verify-$$"
export RADAR_DB_PORT=0 RADAR_API_PORT=0 RADAR_UI_PORT=0 LLM_MODE=mock DEMO_AUTH_ENABLED=true PCSS_API_KEY=''
dc() { docker compose --project-directory "$root" -p "$project" -f "$root/compose.yaml" -f "$root/compose.app.yaml" "$@"; }
trap 'dc down -v --remove-orphans' EXIT
dc up -d --build || { dc logs --tail=40 migrate; exit 1; }
dc exec -T backend ruff check app migrations tests
dc exec -T -e RADAR_TEST_DB=1 backend python -m pytest -q
address=$(dc port frontend 3000)
export RADAR_URL="http://$address"
cd frontend
npm ci
npm run typecheck
npm run lint
npm run test:e2e
cd ..
