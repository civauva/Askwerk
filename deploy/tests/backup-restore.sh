#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Backup and restore test (agents/testing.md, Deployment; AWK-108), against the real image and PostgreSQL:
#   1. a set-up Askwerk with an owner who signs in with a password and an authenticator app;
#   2. an encrypted backup made in the app (Back up now, then Download) and one made by bin/backup.sh;
#   3. everything wiped, a fresh Askwerk, the app's backup restored through the setup wizard's API;
#      Askwerk restarts by itself, the owner signs in with the same code app (its secret needs the data key),
#      the audit chain is intact;
#   4. bin/restore.sh --yes puts the script's backup over it, and the owner signs in again.
set -euo pipefail

deploy_dir="$(cd "$(dirname "$0")/.." && pwd)"
repo_dir="$(cd "$deploy_dir/.." && pwd)"
project="askwerk-backup-$$"
port="${ASKWERK_BACKUP_TEST_PORT:-18081}"
base="http://localhost:$port"
work="$(mktemp -d)"

export COMPOSE_PROJECT_NAME="$project"
export POSTGRES_PASSWORD="backup-$(date +%s)-$RANDOM"
export ASKWERK_DATA_KEY=""
export ASKWERK_HTTP_PORT="$port"
export ASKWERK_IMAGE="${ASKWERK_IMAGE:-askwerk:smoke}"
export ASKWERK_COMPOSE_DIR="$deploy_dir"
export ASKWERK_BACKUP_PASSWORD="backup secret 42"

compose() {
  docker compose --project-name "$project" --project-directory "$deploy_dir" -f "$deploy_dir/docker-compose.yml" "$@"
}

cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

fail() {
  echo "BACKUP-RESTORE FAIL: $1" >&2
  compose logs --no-color --tail 80 askwerk >&2 || true
  exit 1
}

# An authenticator app in a few lines (RFC 6238: HMAC-SHA1, 30-second steps, 6 digits).
totp() {
  local python=python3
  "$python" -c "" 2>/dev/null || python=python
  "$python" -c '
import base64, hashlib, hmac, struct, sys, time
key = base64.b32decode(sys.argv[1] + "=" * (-len(sys.argv[1]) % 8))
digest = hmac.new(key, struct.pack(">Q", int(time.time()) // 30), hashlib.sha1).digest()
offset = digest[-1] & 15
print("%06d" % ((struct.unpack(">I", digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1000000))
' "$1"
}

healthy() {
  local state=starting
  for _ in $(seq 1 120); do
    state="$(docker inspect --format '{{.State.Health.Status}}' "$(compose ps -q askwerk)" 2>/dev/null || echo starting)"
    [ "$state" = "healthy" ] && return 0
    sleep 2
  done
  fail "askwerk did not become healthy (last state: $state)"
}

jar="$work/cookies"
api() { curl -fsS -b "$jar" -c "$jar" -H 'Content-Type: application/json' "$@"; }
field() { sed -E 's/.*"'"$1"'":"?([^",}]*)"?.*/\1/'; }

sign_in() {
  rm -f "$jar"
  api -X POST "$base/api/app/session" -d '{"email":"owner@backup.test","password":"correct horse battery"}' >/dev/null || fail "$1: the password is not accepted"
  api -X POST "$base/api/app/session/two-factor" -d '{"code":"'"$(totp "$key")"'","rememberBrowser":false}' >/dev/null || fail "$1: the authenticator code is not accepted (is the data key the old one?)"
  api -X POST "$base/api/app/installation/audit/verify" | grep -q '"intact":true' || fail "$1: the audit chain is not intact"
}

if [ "${ASKWERK_SKIP_BUILD:-}" != "1" ]; then
  echo "== build" >&2
  compose build askwerk
fi

echo "== a set-up Askwerk" >&2
compose up -d
healthy
api -X POST "$base/api/app/setup" -d '{"owner":{"name":"Backup Owner","email":"owner@backup.test","password":"correct horse battery"},"instance":{"name":"Backup Test","baseAddress":"'"$base"'","defaultLanguage":"en","timeZone":"Europe/Vienna"},"organisation":{"name":"Backup Org","slug":"backup-org"}}' >/dev/null || fail "setup did not complete"
key="$(api "$base/api/app/account/two-factor" | field sharedKey)"
api -X POST "$base/api/app/account/two-factor" -d '{"code":"'"$(totp "$key")"'"}' >/dev/null || fail "two-factor setup failed"

echo "== a backup in the app, encrypted" >&2
api -X PUT "$base/api/app/installation/backups/schedule" -d '{"frequency":"off","at":"03:00","weekday":1,"keep":14,"target":"server","password":"'"$ASKWERK_BACKUP_PASSWORD"'"}' >/dev/null || fail "the backup password is not saved"
id="$(api -X POST "$base/api/app/installation/backups/now" | field id)"
for _ in $(seq 1 60); do
  list="$(api "$base/api/app/installation/backups")"
  grep -q '"id":"'"$id"'"[^}]*"status":"done"' <<<"$list" && break
  grep -q '"id":"'"$id"'"[^}]*"status":"failed"' <<<"$list" && fail "the backup failed: $list"
  sleep 1
done
grep -q '"id":"'"$id"'"[^}]*"status":"done"' <<<"$list" || fail "the backup did not finish: $list"
api "$base/api/app/installation/backups/$id/download" -o "$work/app.askwerk-backup" || fail "the backup does not download"
[ "$(head -c 8 "$work/app.askwerk-backup")" = "AWKBACK1" ] || fail "the download is not a backup"

echo "== a backup by bin/backup.sh" >&2
script_file="$("$repo_dir/bin/backup.sh" "$work")" || fail "bin/backup.sh failed"
[ "$(head -c 8 "$script_file")" = "AWKBACK1" ] || fail "bin/backup.sh did not write a backup"

echo "== wipe, a fresh Askwerk" >&2
compose down --volumes >/dev/null
compose up -d
healthy

echo "== restore in the setup wizard" >&2
token="$(curl -fsS -X PUT -H 'Content-Type: application/octet-stream' -T "$work/app.askwerk-backup" "$base/api/app/setup/restore/upload" | field token)" || fail "the upload failed"
[ "$(curl -sS -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -X POST "$base/api/app/setup/restore/check" -d '{"token":"'"$token"'","password":"wrong one"}')" = "400" ] || fail "a wrong password is not refused"
facts="$(api -X POST "$base/api/app/setup/restore/check" -d '{"token":"'"$token"'","password":"'"$ASKWERK_BACKUP_PASSWORD"'"}')" || fail "the check failed"
grep -q '"instanceName":"Backup Test"' <<<"$facts" || fail "the facts are wrong: $facts"
grep -q '"organisations":1' <<<"$facts" || fail "the counts are wrong: $facts"
api -X POST "$base/api/app/setup/restore/start" -d '{"token":"'"$token"'","password":"'"$ASKWERK_BACKUP_PASSWORD"'"}' >/dev/null || fail "the restore did not start"

# The progress, until Askwerk stops to restart; then it comes back, set up.
for _ in $(seq 1 120); do
  progress="$(curl -fsS "$base/api/app/setup/restore/progress" 2>/dev/null || echo gone)"
  grep -q '"state":"failed"' <<<"$progress" && fail "the restore failed: $progress"
  grep -q '"state":"done"\|gone' <<<"$progress" && break
  sleep 1
done
for _ in $(seq 1 120); do
  [ "$(curl -sS -o /dev/null -w '%{http_code}' "$base/api/app/setup" 2>/dev/null || true)" = "404" ] && break
  sleep 2
done
healthy
sign_in "after the restore in the wizard"
api "$base/api/app/installation/backups" >/dev/null || fail "the restored owner is not an installation administrator"

echo "== bin/restore.sh --yes over it" >&2
"$repo_dir/bin/restore.sh" "$script_file" >/dev/null 2>&1 && fail "bin/restore.sh replaced a set-up Askwerk without --yes"
"$repo_dir/bin/restore.sh" "$script_file" --yes || fail "bin/restore.sh failed"
healthy
sign_in "after bin/restore.sh"

echo "BACKUP-RESTORE OK" >&2
