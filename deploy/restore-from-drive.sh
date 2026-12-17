#!/bin/bash
# Drive'daki şifreli yedeği tek komutla denetler ya da geri yükler. Mac'te çalışır: gizli anahtar
# buradadır ve sunucuya hiç gitmez. Şifre burada çözülür, açık arşiv sunucuya geçici olarak yollanır.
#
#   deploy/restore-from-drive.sh root@sunucu [ssh seçenekleri...]                 en yeni yedeği denetler
#   YEDEK=studio-20261217-034000 deploy/restore-from-drive.sh root@sunucu ...     belirli yedeği denetler
#   GERI_YUKLE=evet deploy/restore-from-drive.sh root@sunucu ...                  denetler ve geri yükler
#
# Anahtar: ~/.config/setustu-studio/yedek-age.key (STUDIO_BACKUP_KEY ile değiştirilebilir).
set -euo pipefail

HOST="${1:?kullanım: deploy/restore-from-drive.sh root@sunucu [ssh seçenekleri...]}"; shift
SSH=(ssh "$@" "$HOST")
KEY="${STUDIO_BACKUP_KEY:-$HOME/.config/setustu-studio/yedek-age.key}"
STACK=/opt/stacks/setustu-studio
log() { echo "$(date +%H:%M:%S) $*"; }

[ -f "$KEY" ] || { log "HATA: şifre anahtarı yok: $KEY (parola yöneticisindeki kopyayı buraya koyun)"; exit 1; }
command -v age >/dev/null || { log "HATA: age kurulu değil (brew install age)"; exit 1; }

REMOTE=$("${SSH[@]}" ". $STACK/backup.env && echo \"\$BACKUP_RCLONE_REMOTE\"")
[ -n "$REMOTE" ] || { log "HATA: sunucuda BACKUP_RCLONE_REMOTE tanımlı değil"; exit 1; }

if [ -n "${YEDEK:-}" ]; then
  name="${YEDEK%.tar.gz.age}.tar.gz.age"
else
  name=$("${SSH[@]}" "rclone lsf '$REMOTE' --include 'studio-*.tar.gz.age' | sort | tail -1")
fi
[ -n "$name" ] || { log "HATA: Drive'da yedek bulunamadı ($REMOTE)"; exit 1; }
log "Yedek: $REMOTE/$name"

work=$(mktemp -d)
remote_tmp=""
cleanup() { rm -rf "$work"; [ -n "$remote_tmp" ] && "${SSH[@]}" "rm -f '$remote_tmp' '$remote_tmp.sha256'" || true; }
trap cleanup EXIT

"${SSH[@]}" "rclone cat '$REMOTE/$name'" > "$work/y.age"
[ -s "$work/y.age" ] || { log "HATA: Drive'dan indirilemedi"; exit 1; }
plain="drive-${name%.age}"
age -d -i "$KEY" -o "$work/$plain" "$work/y.age" || { log "HATA: şifre çözülemedi (anahtar bu yedeğe ait değil mi?)"; exit 1; }
(cd "$work" && shasum -a 256 "$plain" > "$plain.sha256")
log "Şifre çözüldü ($(du -h "$work/$plain" | cut -f1))"

remote_tmp="/tmp/$plain"
scp -q "$@" "$work/$plain" "$work/$plain.sha256" "$HOST:/tmp/"

if [ "${GERI_YUKLE:-}" = evet ]; then
  "${SSH[@]}" "$STACK/restore.sh '$remote_tmp' --yes"
else
  # Sunucu betiğinin "Geri yüklemek için: …" önerisi iş bitince silinen geçici dosyayı gösterir; gizlenir.
  "${SSH[@]}" "$STACK/restore.sh '$remote_tmp'" | grep -v 'Geri yüklemek için: '
  log "Geri yüklemek için aynı komutu GERI_YUKLE=evet ile çalıştırın."
fi
