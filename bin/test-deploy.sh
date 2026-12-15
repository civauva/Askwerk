#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Runs the deployment tests in deploy/tests/: the smoke test always; with --release (release candidates) also the
# backup/restore test and the upgrade test (agents/testing.md).
# CI runs exactly this script (agents/architecture.md, Test architecture).
set -euo pipefail

repo_root="$(cd "$(dirname "$0")/.." && pwd)"
"$repo_root/deploy/tests/smoke.sh"

if [ "${1:-}" = "--release" ]; then
  "$repo_root/deploy/tests/backup-restore.sh"
  "$repo_root/deploy/tests/upgrade.sh"
fi
