#!/bin/bash
# Gateway'i başlatır, ürettiği yerel anahtarı bekleyip sunucuya verir. Biri düşerse konteyner
# çıkar ve Docker yeniden başlatır. Anahtar komut satırına ya da günlüğe yazılmaz.
set -euo pipefail
umask 077
mkdir -p "$HOME" "$TMPDIR" "$STATE_DIR" "$JOBS_DIR"

node /app/gateway/gateway.mjs &
gw=$!

key="$TMPDIR/setustu-gateway-$(id -u)/local.key"
for _ in $(seq 1 30); do [ -s "$key" ] && break; sleep 1; done
[ -s "$key" ] || { echo "Gateway anahtarı oluşmadı" >&2; exit 1; }
GATEWAY_KEY="$(cat "$key")"
export GATEWAY_KEY

node /app/server/main.mjs &
srv=$!
trap 'kill -TERM $gw $srv 2>/dev/null' TERM INT
wait -n $gw $srv
code=$?
kill -TERM $gw $srv 2>/dev/null || true
exit $code
