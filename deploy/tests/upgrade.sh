#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-only
# Upgrade test (agents/testing.md, Deployment; release candidates): the previous release with data, upgraded in place
# to the image under test. The previous release is built from its git tag (ASKWERK_PREVIOUS_REF, default: the newest
# v* tag), or taken as an image (ASKWERK_PREVIOUS_IMAGE). Checks that Askwerk comes up, migrates, the owner signs in
# with the same authenticator app, the audit chain is intact and a backup can be made on the upgraded data.
set -euo pipefail

deploy_dir="$(cd "$(dirname "$0")/.." && pwd)"
repo_dir="$(cd "$deploy_dir/.." && pwd)"
project="askwerk-upgrade-$$"
port="${ASKWERK_UPGRADE_TEST_PORT:-18082}"
base="http://localhost:$port"
work="$(mktemp -d)"
current_image="${ASKWERK_IMAGE:-askwerk:smoke}"

export POSTGRES_PASSWORD="upgrade-$(date +%s)-$RANDOM"
export ASKWERK_DATA_KEY=""
export ASKWERK_HTTP_PORT="$port"

compose() {
  docker compose --project-name "$project" --project-directory "$deploy_dir" -f "$deploy_dir/docker-compose.yml" "$@"
}

cleanup() {
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  [ -d "$work/previous" ] && git -C "$repo_dir" worktree remove --force "$work/previous" >/dev/null 2>&1
  rm -rf "$work"
}
trap cleanup EXIT

fail() {
  echo "UPGRADE FAIL: $1" >&2
  compose logs --no-color --tail 80 askwerk >&2 || true
  exit 1
}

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

previous_image="${ASKWERK_PREVIOUS_IMAGE:-}"

if [ -z "$previous_image" ]; then
  ref="${ASKWERK_PREVIOUS_REF:-$(git -C "$repo_dir" tag --list 'v*' --sort=-v:refname | head -n 1)}"

  if [ -z "$ref" ]; then
    echo "UPGRADE SKIPPED: no previous release (no v* tag; set ASKWERK_PREVIOUS_REF or ASKWERK_PREVIOUS_IMAGE)" >&2
    exit 0
  fi

  echo "== build the previous release $ref" >&2
  git -C "$repo_dir" worktree add --detach "$work/previous" "$ref" >/dev/null
  previous_image="askwerk:upgrade-from"
  DOCKER_BUILDKIT=1 docker build -q -f "$work/previous/src/Dockerfile" --build-arg "ASKWERK_VERSION=${ref#v}" -t "$previous_image" "$work/previous" >/dev/null
fi

echo "== the previous release with data" >&2
ASKWERK_IMAGE="$previous_image" compose up -d
healthy
api -X POST "$base/api/app/setup" -d '{"owner":{"name":"Upgrade Owner","email":"owner@upgrade.test","password":"correct horse battery"},"instance":{"name":"Upgrade Test","baseAddress":"'"$base"'","defaultLanguage":"en","timeZone":"UTC"},"organisation":{"name":"Upgrade Org","slug":"upgrade-org"}}' >/dev/null || fail "setup on the previous release did not complete"
key="$(api "$base/api/app/account/two-factor" | field sharedKey)"
api -X POST "$base/api/app/account/two-factor" -d '{"code":"'"$(totp "$key")"'"}' >/dev/null || fail "two-factor setup failed"

echo "== upgrade to $current_image" >&2
ASKWERK_IMAGE="$current_image" compose up -d askwerk
healthy
rm -f "$jar"
api -X POST "$base/api/app/session" -d '{"email":"owner@upgrade.test","password":"correct horse battery"}' >/dev/null || fail "the password is not accepted after the upgrade"
api -X POST "$base/api/app/session/two-factor" -d '{"code":"'"$(totp "$key")"'","rememberBrowser":false}' >/dev/null || fail "the authenticator code is not accepted after the upgrade"
api -X POST "$base/api/app/installation/audit/verify" | grep -q '"intact":true' || fail "the audit chain is not intact after the upgrade"

id="$(api -X POST "$base/api/app/installation/backups/now" | field id)" || fail "no backup on the upgraded data"
for _ in $(seq 1 60); do
  list="$(api "$base/api/app/installation/backups")"
  grep -q '"id":"'"$id"'"[^}]*"status":"done"' <<<"$list" && break
  sleep 1
done
grep -q '"id":"'"$id"'"[^}]*"status":"done"' <<<"$list" || fail "the backup on the upgraded data did not finish: $list"

echo "UPGRADE OK" >&2
