#!/bin/bash
# Studio verisinin yedeği. Sunucuda root olarak çalışır (cron: her gece 03:40).
#
# Yedeklenen: auth.json (kullanıcılar), state/ (iş kayıtları), jobs/ (iş dosyaları),
# memory.json, settings.json ve search.db (SQLite'ın kendi backup API'siyle tutarlı kopya).
# Yedeklenmeyen: guncelleme/ (masaüstü sürüm dosyaları, deploy'la yeniden gelir), run/ (geçici),
# home/ (Claude/ChatGPT oturumları: anahtar taşır, kaybında Ayarlar'dan yeniden bağlanır).
#
# Çıktı: $BACKUP_DIR/studio-<UTC zaman>.tar.gz (+ .sha256), yalnız root okuyabilir.
# $BACKUP_KEEP_DAYS günden eski yerel yedekler silinir.
#
# Sunucu dışına kopya (isteğe bağlı, /opt/stacks/setustu-studio/backup.env):
#   BACKUP_RCLONE_REMOTE   ör. "gdrive:setustu-studio-yedek"
#   BACKUP_AGE_RECIPIENT   age açık anahtarı (age1…). Uzak kopya YALNIZ şifreli gider;
#                          remote verilip anahtar verilmezse uzak kopya atlanır.
set -euo pipefail

STACK=/opt/stacks/setustu-studio
[ -f "$STACK/backup.env" ] && . "$STACK/backup.env"
C=setustu-studio
VOLUME=setustu-studio_studio-data
DEST="${BACKUP_DIR:-/opt/backups/setustu-studio}"
KEEP="${BACKUP_KEEP_DAYS:-14}"

log() { echo "$(date -u +%FT%TZ) $*"; }
umask 077
mkdir -p "$DEST"
chmod 700 "$DEST"

VOL=$(docker volume inspect "$VOLUME" -f '{{.Mountpoint}}')
ts=$(date -u +%Y%m%d-%H%M%S)
out="$DEST/studio-$ts.tar.gz"
tmp="$out.part"
trap 'rm -f "$tmp" "$VOL/run/search.backup.db"' EXIT

# Arama dizini çalışırken yazılabilir: düz kopya yerine SQLite'ın backup API'si.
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
for f in auth.json memory.json settings.json state jobs; do
  [ -e "$VOL/$f" ] && items+=("./$f")
done
[ -z "$snap" ] && [ -f "$VOL/search.db" ] && items+=("./search.db")
[ ${#items[@]} -gt 0 ] || { log "HATA: yedeklenecek veri bulunamadı ($VOL)"; exit 1; }

# events.jsonl yedek sırasında büyüyebilir: tar bunu 1 koduyla bildirir, bu kabul edilir.
extra=()
[ -n "$snap" ] && extra=(--transform 's,^search\.backup\.db$,./search.db,' -C "$VOL/run" search.backup.db)
set +e
tar -C "$VOL" --warning=no-file-changed -czf "$tmp" "${items[@]}" "${extra[@]}"
rc=$?
set -e
[ $rc -le 1 ] || { log "HATA: tar $rc koduyla bitti"; exit 1; }

# Arşiv okunabiliyor ve kullanıcı dosyası içinde mi?
tar -tzf "$tmp" | grep -qx './auth.json' || { log "HATA: arşivde auth.json yok"; exit 1; }
mv "$tmp" "$out"
(cd "$DEST" && sha256sum "$(basename "$out")" > "$(basename "$out").sha256")
log "Yedek: $out ($(du -h "$out" | cut -f1), $(tar -tzf "$out" | wc -l) girdi)"

if [ -n "${BACKUP_RCLONE_REMOTE:-}" ]; then
  if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
    age -r "$BACKUP_AGE_RECIPIENT" -o "$out.age" "$out"
    rclone copy --immutable "$out.age" "$BACKUP_RCLONE_REMOTE" && log "Uzak kopya: $BACKUP_RCLONE_REMOTE"
    rm -f "$out.age"
  else
    log "UYARI: BACKUP_AGE_RECIPIENT yok; şifresiz yedek sunucu dışına gönderilmez."
  fi
else
  log "Not: uzak hedef tanımlı değil; yedek yalnız bu sunucuda."
fi

find "$DEST" -maxdepth 1 -name 'studio-*.tar.gz*' -mtime +"$KEEP" -delete
