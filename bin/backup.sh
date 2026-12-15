#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Usage: bin/backup.sh [target-directory]
# Writes one backup (database and files) to the target directory (default: the current one), in the same format as
# Administration → This Askwerk → Backups (AWK-108); restore it with bin/restore.sh or in a fresh install's setup.
# Works while Askwerk runs and when it does not start. For cron, e.g. daily at 03:00:
#   0 3 * * * cd /srv/askwerk && ASKWERK_BACKUP_PASSWORD=… bin/backup.sh /srv/backups
# ASKWERK_BACKUP_PASSWORD encrypts the backup (recommended); ASKWERK_COMPOSE_DIR is where docker-compose.yml and .env
# are (default: deploy/ next to this script).
set -euo pipefail

target="${1:-.}"
compose_dir="${ASKWERK_COMPOSE_DIR:-$(cd "$(dirname "$0")/../deploy" && pwd)}"
compose=(docker compose --project-directory "$compose_dir" -f "$compose_dir/docker-compose.yml")

mkdir -p "$target"
file="$target/askwerk-$(date -u +%Y%m%d-%H%M%S).askwerk-backup"
trap 'rm -f "$file.part"' EXIT

if [ -n "$("${compose[@]}" ps --status running --quiet askwerk 2>/dev/null)" ]; then
  "${compose[@]}" exec -T -e ASKWERK_BACKUP_PASSWORD askwerk dotnet Askwerk.Api.dll backup >"$file.part"
else
  "${compose[@]}" run --rm -T -e ASKWERK_BACKUP_PASSWORD --entrypoint dotnet askwerk Askwerk.Api.dll backup >"$file.part"
fi

mv "$file.part" "$file"
echo "$file"
