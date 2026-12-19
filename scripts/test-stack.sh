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
# Public city data, map layers, the officer inbox and the SOR sample for the E2E flow (T20-T23).
dc exec -T backend python -m app.city_reports >/dev/null
dc exec -T backend python -m app.city_map >/dev/null
dc exec -T backend python -c "import httpx; h={'Authorization': 'Bearer demo-analyst'}; b='http://127.0.0.1:8000/api/v1'; httpx.post(b + '/demo/import', headers=h, timeout=120).raise_for_status(); httpx.post(b + '/inbox/rebuild', headers=h, timeout=120).raise_for_status()"
address=$(dc port frontend 3000)
export RADAR_URL="http://$address"
cd frontend
npm ci
npm run typecheck
npm run lint
npm run test:e2e
cd ..
