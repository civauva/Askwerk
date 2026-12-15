#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Type-checks and runs all Vitest suites of the frontend packages and apps.
# CI runs exactly this script (agents/architecture.md, Test architecture).
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$repo_root/src"
export COREPACK_ENABLE_DOWNLOAD_PROMPT=0

corepack pnpm install --frozen-lockfile
corepack pnpm -r --filter "./frontend/**" typecheck
# pnpm runs up to four packages at once and bin/test-all.sh runs the backend beside them: each Vitest gets a
# quarter of the cores (its own default is half), so jsdom tests are not starved into their timeouts.
corepack pnpm -r --filter "./frontend/**" test -- --maxWorkers=25%

# The runner's first-page budget: 120 kB gzipped (coding-standards.md).
corepack pnpm --filter @askwerk/runner build >/dev/null
node frontend/apps/runner/scripts/check-budget.mjs
