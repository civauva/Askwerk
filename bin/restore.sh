#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Usage: bin/restore.sh <backup-file> [--yes]
# Restores a backup made by Askwerk (Backups page or bin/backup.sh, AWK-108): stops Askwerk, checks the whole file
# (password, completeness, not from a newer Askwerk, the same data key), replaces the database and the files, and
# starts Askwerk again, which updates the data to its version. Into a set-up Askwerk only with --yes: everything in it
# is replaced (its files are kept in the volume's .before-restore folder).
# ASKWERK_BACKUP_PASSWORD is the backup's password; ASKWERK_COMPOSE_DIR as for bin/backup.sh.
set -euo pipefail

if [ $# -lt 1 ] || [ ! -f "$1" ]; then
  echo "Usage: bin/restore.sh <backup-file> [--yes]" >&2
  exit 2
fi

file="$1"
shift
compose_dir="${ASKWERK_COMPOSE_DIR:-$(cd "$(dirname "$0")/../deploy" && pwd)}"
compose=(docker compose --project-directory "$compose_dir" -f "$compose_dir/docker-compose.yml")

"${compose[@]}" stop askwerk >/dev/null 2>&1 || true
status=0
"${compose[@]}" run --rm -T -e ASKWERK_BACKUP_PASSWORD --entrypoint dotnet askwerk Askwerk.Api.dll restore "$@" <"$file" || status=$?
"${compose[@]}" up -d askwerk >/dev/null
exit "$status"
