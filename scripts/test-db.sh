#!/usr/bin/env bash
# Geçici bir Postgres konteyneri açar, sunucu testlerini ona karşı çalıştırır ve konteyneri siler.
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE="${TEST_PG_IMAGE:-postgres:17-alpine}"
NAME="setustu-studio-testdb-$$"
PASS="$(openssl rand -hex 16)"
cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
docker run -d --rm --name "$NAME" -e POSTGRES_PASSWORD="$PASS" -e POSTGRES_DB=studio_test \
  -p 127.0.0.1::5432 "$IMAGE" >/dev/null
PORT="$(docker port "$NAME" 5432/tcp | head -1 | sed 's/.*://')"
for _ in $(seq 1 60); do
  docker exec "$NAME" pg_isready -U postgres -d studio_test >/dev/null 2>&1 && break
  sleep 1
done
export TEST_DATABASE_URL="postgres://postgres:${PASS}@127.0.0.1:${PORT}/studio_test"
pnpm --filter @setustu/server test
