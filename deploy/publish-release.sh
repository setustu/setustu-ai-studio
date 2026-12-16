#!/bin/sh
# Kullanım: deploy/publish-release.sh root@sunucu [ssh seçenekleri...]
# apps/desktop/release içindeki paketleri güncelleme klasörüne yollar. Önce paketler, en son
# latest*.yml yollanır; böylece uygulamalar yarım yüklenmiş bir sürümü görmez.
set -eu
HOST="${1:?kullanım: deploy/publish-release.sh root@sunucu}"; shift
SSH="ssh $*"
REL="$(cd "$(dirname "$0")/../apps/desktop/release" && pwd)"
DEST=/opt/stacks/setustu-studio/guncelleme
cd "$REL"
ls latest.yml latest-mac.yml >/dev/null
rsync -av -e "$SSH" --include '*.exe' --include '*.dmg' --include '*.zip' --include '*.blockmap' --exclude '*' ./ "$HOST:$DEST/"
rsync -av -e "$SSH" latest.yml latest-mac.yml "$HOST:$DEST/"
$SSH "$HOST" "chmod -R a+rX $DEST"
echo "Yayımlandı. Uygulamalar en geç 4 saat içinde (ya da Ayarlar > Uygulama > Güncellemeleri denetle ile hemen) yeni sürümü alır."
