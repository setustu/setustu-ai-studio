#!/bin/bash
# Studio verisinin yedeği. Sunucuda root olarak çalışır (cron: her gece 03:40 UTC; deploy.sh kurar).
#
# Veri birimindeki HER ŞEY yedeklenir (yeni eklenen bir veri dosyası da kendiliğinden girer);
# yalnız şunlar dışarıda: guncelleme/ (masaüstü sürüm dosyaları, deploy'la yeniden gelir), run/
# (geçici), home/ (Claude/ChatGPT oturumları: anahtar taşır, kaybında Ayarlar'dan yeniden bağlanır),
# backup-status.json. search.db, SQLite'ın kendi backup API'siyle alınan tutarlı kopyadır.
#
# Her çalışmada:
#   1. Arşiv: $BACKUP_DIR/studio-<UTC>.tar.gz + .sha256 (yalnız root okur).
#   2. Tatbikat: restore.sh arşivi canlıya dokunmadan açıp denetler. Geçmezse yedek başarısız sayılır.
#   3. Şifreli kopya (age, backup.env'deki açık anahtar): en yenisi veri biriminin yedek/ klasörüne
#      konur; uygulama yalnız bunu yöneticiye indirtir, masaüstü uygulaması her gün bilgisayara kaydeder.
#      Uzak kopya (backup.env ile): rclone ile yollanır, Drive'daki md5 şifreli dosyayla karşılaştırılır.
#      Şifresiz yedek sunucudan ve uygulamadan çıkmaz.
#   4. Temizlik yalnız başarıdan sonra: yerelde $BACKUP_KEEP_DAYS günden eskiler (en yeni 7 kalır),
#      uzakta $BACKUP_REMOTE_KEEP_DAYS günden eskiler (en az 30 kopya kalır).
#   5. Durum: veri birimine backup-status.json yazılır; uygulama yöneticiye sorun varsa uyarı gösterir.
#      Gece çalışması hiç olmazsa dosya eskir, uygulama bunu da uyarı olarak gösterir.
#
# /opt/stacks/setustu-studio/backup.env:
#   BACKUP_RCLONE_REMOTE   ör. "gdrive:setustu-studio-yedek"
#   BACKUP_AGE_RECIPIENT   age açık anahtarı (age1…); gizli anahtar sunucuda durmaz.
set -euo pipefail

STACK=/opt/stacks/setustu-studio
[ -f "$STACK/backup.env" ] && . "$STACK/backup.env"
C=setustu-studio
VOLUME=setustu-studio_studio-data
DEST="${BACKUP_DIR:-/opt/backups/setustu-studio}"
KEEP="${BACKUP_KEEP_DAYS:-14}"
REMOTE_KEEP="${BACKUP_REMOTE_KEEP_DAYS:-90}"
REMOTE="${BACKUP_RCLONE_REMOTE:-}"
RECIPIENT="${BACKUP_AGE_RECIPIENT:-}"
APP_UID=10001

log() { echo "$(date -u +%FT%TZ) $*"; }
now() { date -u +%FT%TZ; }
umask 077
mkdir -p "$DEST"
chmod 700 "$DEST"

# Aynı anda iki yedek çalışmasın (elle çalıştırma + cron).
exec 9>"$DEST/.lock"
flock -n 9 || { log "Başka bir yedek çalışıyor; çıkılıyor."; exit 0; }

VOL=$(docker volume inspect "$VOLUME" -f '{{.Mountpoint}}' 2>/dev/null || true)
STATUS="${VOL:+$VOL/backup-status.json}"
prev() { [ -n "$STATUS" ] && [ -f "$STATUS" ] && jq -r "$1 // empty" "$STATUS" 2>/dev/null || true; }
LAST_OK=$(prev .lastSuccess)
REMOTE_LAST_OK=$(prev .remote.lastSuccess)

# Durum alanları (çalıştıkça dolar).
archive="" bytes=0 entries=0 drill_ok=false drill_summary="" remote_ok=false remote_error="" remote_count=0 local_count=0

write_status() { # $1: ok (true/false), $2: hata metni
  [ -n "$STATUS" ] || return 0
  local tmp="$STATUS.tmp"
  jq -n \
    --arg lastRun "$(now)" --argjson ok "$1" --arg error "${2:-}" \
    --arg lastSuccess "$LAST_OK" --arg archive "$archive" --argjson bytes "$bytes" --argjson entries "$entries" \
    --argjson localCount "$local_count" --argjson drillOk "$drill_ok" --arg drillSummary "$drill_summary" \
    --argjson remoteEnabled "$([ -n "$REMOTE" ] && echo true || echo false)" --argjson remoteOk "$remote_ok" \
    --arg remoteTarget "$REMOTE" --arg remoteError "$remote_error" --arg remoteLast "$REMOTE_LAST_OK" \
    --argjson remoteCount "$remote_count" \
    '{version: 1, lastRun: $lastRun, ok: $ok, error: (if $error == "" then null else $error end),
      lastSuccess: (if $lastSuccess == "" then null else $lastSuccess end),
      archive: (if $archive == "" then null else $archive end), bytes: $bytes, entries: $entries, localCount: $localCount,
      drill: {ok: $drillOk, summary: (if $drillSummary == "" then null else $drillSummary end)},
      remote: {enabled: $remoteEnabled, ok: $remoteOk, target: (if $remoteTarget == "" then null else $remoteTarget end),
        error: (if $remoteError == "" then null else $remoteError end),
        lastSuccess: (if $remoteLast == "" then null else $remoteLast end), count: $remoteCount}}' > "$tmp"
  chown "$APP_UID:$APP_UID" "$tmp"; chmod 600 "$tmp"; mv "$tmp" "$STATUS"
}

fail() {
  trap - ERR
  log "HATA: $1"
  write_status false "$1" || log "UYARI: durum dosyası yazılamadı"
  exit 1
}
trap 'fail "Beklenmeyen hata (backup.sh satır $LINENO)"' ERR

[ -n "$VOL" ] || fail "Veri birimi bulunamadı ($VOLUME)"
ts=$(date -u +%Y%m%d-%H%M%S)
out="$DEST/studio-$ts.tar.gz"
tmp="$out.part"
trap 'rm -f "$tmp" "$out.age" "$VOL/run/search.backup.db"' EXIT

# 1. Arşiv. Arama dizini çalışırken yazılabilir: düz kopya yerine SQLite'ın backup API'si.
snap=""
if [ -f "$VOL/search.db" ]; then
  if docker exec -u studio "$C" node -e '
    const s = require("node:sqlite")
    const db = new s.DatabaseSync(process.env.SEARCH_DB, { readOnly: true })
    s.backup(db, "/data/run/search.backup.db").then(() => db.close(), (e) => { console.error(e.message); process.exit(1) })
  '; then
    snap=yes
  else
    log "UYARI: search.db anlık kopyası alınamadı; düz kopya kullanılacak (arama dizini işlerden yeniden kurulabilir)."
  fi
fi

items=()
while IFS= read -r f; do
  case "$f" in
    guncelleme|run|home|yedek|backup-status.json|backup-status.json.tmp|lost+found) ;;
    search.db) [ -z "$snap" ] && items+=("./$f") ;;
    search.db-*) ;;
    *) items+=("./$f") ;;
  esac
done < <(ls -A "$VOL")
[ ${#items[@]} -gt 0 ] || fail "Yedeklenecek veri bulunamadı ($VOL)"
extra=()
[ -n "$snap" ] && extra=(--transform 's,^search\.backup\.db$,./search.db,' -C "$VOL/run" search.backup.db)

# events.jsonl yedek sırasında büyüyebilir: tar bunu 1 koduyla bildirir, bu kabul edilir.
set +e
tar -C "$VOL" --warning=no-file-changed -czf "$tmp" "${items[@]}" "${extra[@]}"
rc=$?
set -e
[ $rc -le 1 ] || fail "tar $rc koduyla bitti"
# `tar -t | grep -q` kullanma: grep erken kapanınca tar SIGPIPE alır, pipefail bunu "dosya yok" sayar.
tar -tzf "$tmp" ./auth.json >/dev/null 2>&1 || fail "Arşivde auth.json yok ya da arşiv okunamadı"
mv "$tmp" "$out"
(cd "$DEST" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
archive=$(basename "$out")
bytes=$(stat -c %s "$out")
entries=$(tar -tzf "$out" | wc -l)
log "Yedek: $out ($(du -h "$out" | cut -f1), $entries girdi)"

# 2. Tatbikat: alınan arşiv gerçekten geri yüklenebilir mi?
if drill_out=$("$STACK/restore.sh" "$out" 2>&1); then
  drill_ok=true
  drill_summary=$(grep -m1 '^İş:' <<<"$drill_out" || true)
  log "Tatbikat geçti: $drill_summary"
else
  drill_summary=$(tail -3 <<<"$drill_out" | tr '\n' ' ')
  fail "Tatbikat geçmedi: $drill_summary"
fi
LAST_OK=$(now)

# 3. Şifreli kopya: uygulamadan indirilebilen en yeni kopya ve (varsa) Drive.
enc_ok=""
if [ -n "$RECIPIENT" ] && age -r "$RECIPIENT" -o "$out.age" "$out"; then
  enc_ok=yes
  dl="$VOL/yedek"
  mkdir -p "$dl"
  name="$(basename "$out").age"
  cp "$out.age" "$dl/$name.tmp" && mv "$dl/$name.tmp" "$dl/$name"
  jq -n --arg name "$name" --arg createdAt "$(now)" --argjson bytes "$(stat -c %s "$dl/$name")" \
    --arg sha256 "$(sha256sum "$dl/$name" | cut -d' ' -f1)" '{name: $name, createdAt: $createdAt, bytes: $bytes, sha256: $sha256}' > "$dl/son.json.tmp"
  mv "$dl/son.json.tmp" "$dl/son.json"
  find "$dl" -maxdepth 1 -name 'studio-*.tar.gz.age' ! -name "$name" -delete
  chown -R "$APP_UID:$APP_UID" "$dl"; chmod 700 "$dl"; chmod 600 "$dl"/*
  log "İndirilebilir şifreli kopya: yedek/$name"
fi
remote_failed=""
if [ -n "$REMOTE" ]; then
  if [ -z "$RECIPIENT" ]; then
    remote_error="BACKUP_AGE_RECIPIENT yok; şifresiz yedek sunucu dışına gönderilmez"
  elif [ -z "$enc_ok" ]; then
    remote_error="Şifreleme başarısız"
  elif ! rclone copy --immutable "$out.age" "$REMOTE" 2>"$DEST/.rclone.err"; then
    remote_error="Yükleme başarısız: $(tail -1 "$DEST/.rclone.err")"
  else
    want=$(md5sum "$out.age" | cut -d' ' -f1)
    got=$(rclone md5sum "$REMOTE" --include "$(basename "$out.age")" 2>/dev/null | cut -d' ' -f1 || true)
    if [ "$want" = "$got" ]; then
      remote_ok=true
      REMOTE_LAST_OK=$(now)
      log "Uzak kopya doğrulandı: $REMOTE/$(basename "$out.age")"
    else
      remote_error="Drive'daki kopya doğrulanamadı (md5 tutmuyor ya da okunamadı)"
    fi
  fi
  rm -f "$out.age" "$DEST/.rclone.err"
  [ "$remote_ok" = true ] || { remote_failed=yes; log "HATA: $remote_error"; }
fi

# 4. Temizlik: yalnız başarılı yedekten sonra, en yeniler her zaman kalır.
ls -1t "$DEST"/studio-*.tar.gz | tail -n +8 | while read -r f; do
  if [ -n "$(find "$f" -mtime +"$KEEP" -print)" ]; then rm -f "$f" "$f.sha256"; fi
done
local_count=$(ls -1 "$DEST"/studio-*.tar.gz | wc -l)
if [ "$remote_ok" = true ]; then
  remote_count=$(rclone lsf "$REMOTE" --include 'studio-*.tar.gz.age' | wc -l)
  if [ "$remote_count" -gt 30 ]; then
    rclone delete "$REMOTE" --min-age "${REMOTE_KEEP}d" --include 'studio-*.tar.gz.age' || log "UYARI: Drive temizliği yapılamadı"
    remote_count=$(rclone lsf "$REMOTE" --include 'studio-*.tar.gz.age' | wc -l)
  fi
fi

# 5. Durum.
trap - ERR
if [ -n "$RECIPIENT" ] && [ -z "$enc_ok" ]; then
  write_status false "Şifreli kopya oluşturulamadı (age)"
  exit 1
fi
if [ -n "$remote_failed" ]; then
  write_status false "Drive kopyası alınamadı: $remote_error"
  exit 1
fi
write_status true ""
log "Tamam (yerelde $local_count, uzakta $remote_count yedek)"
