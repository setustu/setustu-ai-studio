#!/bin/bash
# Studio yedeğini denetler veya geri yükler. Sunucuda root olarak çalışır.
#
#   restore.sh <arşiv.tar.gz>          Tatbikat: canlı veriye dokunmaz. Arşivi geçici klasöre açar,
#                                      sağlama toplamını, JSON/JSONL dosyalarını ve search.db
#                                      bütünlüğünü ağsız, salt okunur bir konteynerde denetler.
#   restore.sh <arşiv.tar.gz> --yes    Gerçek geri yükleme: önce o anki verinin yedeğini alır,
#                                      konteyneri durdurur, yedeklenen kısımları arşivdekiyle
#                                      değiştirir (home/, guncelleme/, run/ olduğu gibi kalır),
#                                      konteyneri başlatıp sağlık denetimini bekler.
set -euo pipefail

ARCHIVE="${1:?kullanım: restore.sh <arşiv.tar.gz> [--yes]}"
MODE="${2:-check}"
STACK=/opt/stacks/setustu-studio
C=setustu-studio
VOLUME=setustu-studio_studio-data
IMAGE=setustu-studio:latest
log() { echo "$(date -u +%FT%TZ) $*"; }

[ -f "$ARCHIVE" ] || { log "HATA: arşiv yok: $ARCHIVE"; exit 1; }
if [ -f "$ARCHIVE.sha256" ]; then
  (cd "$(dirname "$ARCHIVE")" && sha256sum -c --quiet "$(basename "$ARCHIVE").sha256") || { log "HATA: sağlama toplamı tutmuyor"; exit 1; }
  log "Sağlama toplamı doğru."
else
  log "UYARI: .sha256 dosyası yok; bütünlük yalnız içerikten denetlenecek."
fi

work=$(mktemp -d /tmp/studio-restore-XXXXXX)
trap 'rm -rf "$work"' EXIT
tar -C "$work" -xzf "$ARCHIVE"
[ -f "$work/auth.json" ] || { log "HATA: arşivde auth.json yok"; exit 1; }

# Denetimi uygulamanın kendi imajındaki Node ile, ağsız ve salt okunur yap.
docker run --rm --network none --user 0 -v "$work:/r:ro" --entrypoint node "$IMAGE" -e '
  const fs = require("node:fs"), path = require("node:path")
  const bad = []
  const json = (f) => { try { JSON.parse(fs.readFileSync(f, "utf8")) } catch (e) { bad.push(`${f}: ${e.message}`) } }
  json("/r/auth.json")
  let lines = 0
  for (const f of fs.readdirSync("/r")) {
    const p = path.join("/r", f)
    if (f.endsWith(".json") && f !== "auth.json") json(p)
    if (f.endsWith(".jsonl")) for (const [i, line] of fs.readFileSync(p, "utf8").split("\n").entries()) {
      if (!line.trim()) continue
      try { JSON.parse(line); lines++ } catch { bad.push(`${p}:${i + 1}`) }
    }
  }
  let jobs = 0, events = 0
  if (fs.existsSync("/r/state")) for (const id of fs.readdirSync("/r/state")) {
    const d = path.join("/r/state", id)
    if (!fs.statSync(d).isDirectory()) continue
    jobs++
    for (const f of fs.readdirSync(d)) {
      const p = path.join(d, f)
      if (f.endsWith(".json")) json(p)
      if (f.endsWith(".jsonl")) for (const [i, line] of fs.readFileSync(p, "utf8").split("\n").entries()) {
        if (!line.trim()) continue
        try { JSON.parse(line); events++ } catch { bad.push(`${p}:${i + 1}`) }
      }
    }
  }
  let search = "yok"
  if (fs.existsSync("/r/search.db")) {
    const { DatabaseSync } = require("node:sqlite")
    const db = new DatabaseSync("/r/search.db", { readOnly: true })
    search = db.prepare("pragma integrity_check").get().integrity_check
    db.close()
    if (search !== "ok") bad.push("search.db: " + search)
  }
  const users = (JSON.parse(fs.readFileSync("/r/auth.json", "utf8")).users ?? []).length
  console.log(`İş: ${jobs}, olay: ${events}, kullanıcı kaydı: ${users}, search.db: ${search}`)
  if (bad.length) { console.error("Bozuk:\n" + bad.slice(0, 20).join("\n")); process.exit(1) }
'
log "Arşiv denetimi geçti."

[ "$MODE" = "--yes" ] || { log "Tatbikat bitti; canlı veriye dokunulmadı. Geri yüklemek için: $0 $ARCHIVE --yes"; exit 0; }

log "Geri yükleme öncesi o anki verinin yedeği alınıyor"
"$STACK/backup.sh"

VOL=$(docker volume inspect "$VOLUME" -f '{{.Mountpoint}}')
log "Konteyner durduruluyor"
(cd "$STACK" && docker compose stop studio)
# Arşivdeki her üst düzey girdi silinip yerine konur; arşivde olmayanlar (home/, guncelleme/, run/) kalır.
for f in $(ls -A "$work"); do rm -rf "${VOL:?}/$f"; done
rm -f "$VOL"/search.db-wal "$VOL"/search.db-shm
tar -C "$VOL" -xzf "$ARCHIVE"
log "Konteyner başlatılıyor"
(cd "$STACK" && docker compose start studio)
for i in $(seq 1 30); do
  s=$(docker inspect -f '{{.State.Health.Status}}' "$C" 2>/dev/null || echo yok)
  [ "$s" = healthy ] && { log "Geri yükleme tamam, sağlık denetimi geçti."; exit 0; }
  sleep 2
done
log "HATA: konteyner sağlıklı duruma gelmedi"; docker logs --tail 30 "$C"; exit 1
