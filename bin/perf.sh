#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# The performance proof (AWK-122): starts the production image with a fresh PostgreSQL, seeds one survey with
# 1 M responses, then checks the budgets in agents/AGENTS.md: API p95 under load (reads < 200 ms, writes < 500 ms)
# and the runner's first paint on a mid-range phone (< 1 s). Exits 1 when a budget fails. Not part of test-all.sh:
# seeding takes minutes. Reports land in perf-results/ (git-ignored).
#   ASKWERK_PERF_RESPONSES=1000000   how many responses the survey gets
#   ASKWERK_PERF_USERS=20            concurrent users per measured request
#   ASKWERK_PERF_SECONDS=30          how long each request is measured
#   ASKWERK_PERF_KEEP=1              leave the stack running (and reuse it with ASKWERK_PERF_REUSE=1)
#   ASKWERK_SKIP_BUILD=1             use the askwerk:test image as it is
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
deploy_dir="$repo_root/deploy"
project="askwerk-perf"
port="${ASKWERK_PERF_PORT:-18091}"
responses="${ASKWERK_PERF_RESPONSES:-1000000}"
out="$repo_root/perf-results"
# Node on Windows (Git Bash) needs a Windows path.
state="$out/state.json"; command -v cygpath >/dev/null && state="$(cygpath -m "$state")"

export POSTGRES_PASSWORD="${POSTGRES_PASSWORD:-perf-only-password}"
export ASKWERK_DATA_KEY=""
export ASKWERK_HTTP_PORT="$port"
export ASKWERK_BASE_URL="http://localhost:$port"
export ASKWERK_IMAGE="askwerk:test"

# The Public API's own limit (600 calls a minute per key) would answer most measured calls with 429; the proof
# measures the server, so this stack lifts it.
mkdir -p "$out"
cat > "$out/compose.perf.yml" <<'YAML'
services:
  askwerk:
    environment:
      ASKWERK_API_RATE_LIMIT: "100000000"
YAML

compose() {
  docker compose --project-name "$project" --project-directory "$deploy_dir" -f "$deploy_dir/docker-compose.yml" -f "$out/compose.perf.yml" "$@"
}
[ "${ASKWERK_PERF_KEEP:-}" = "1" ] || trap 'compose down --volumes --remove-orphans >/dev/null 2>&1 || true' EXIT

mkdir -p "$out"
perf() { (cd "$repo_root/src" && corepack pnpm --silent --filter @askwerk/e2e exec node perf.mjs "$@"); }

if [ "${ASKWERK_PERF_REUSE:-}" != "1" ]; then
  [ "${ASKWERK_SKIP_BUILD:-}" = "1" ] || "$repo_root/bin/build-image.sh" >/dev/null
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  echo "== start the production image"
  compose up -d --no-build --wait --wait-timeout 180 >/dev/null
  echo "== set up an owner and a published survey"
  perf setup "http://localhost:$port" "$state"
  echo "== seed $responses responses"
  started=$SECONDS
  perf seed "$state" "$responses" | compose exec -T postgres psql -q -U askwerk -d askwerk
  echo "   seeded in $((SECONDS - started)) s"
fi

echo "== API under load"
load=0; perf load "$state" || load=$?
echo "== runner first paint"
paint=0; perf paint "$state" || paint=$?

if [ "$load" -ne 0 ] || [ "$paint" -ne 0 ]; then
  echo "perf: a budget failed (reports in perf-results/)"
  exit 1
fi
echo "perf: every budget met"
