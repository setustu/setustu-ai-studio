#!/bin/sh
# Kullanım: deploy/deploy.sh root@sunucu [ssh seçenekleri...]
# Arayüzü ve sunucuyu paketler, /opt/stacks/setustu-studio/app klasörüne yollar, imajı sunucuda
# derleyip konteyneri yeniler. Veri (setustu-studio_studio-data biriminde) hiç ellenmez.
set -eu
HOST="${1:?kullanım: deploy/deploy.sh root@sunucu}"; shift
SSH="ssh $*"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STACK=/opt/stacks/setustu-studio

echo "1/4 Arayüz derleniyor (statik dışa aktarım)"
(cd "$ROOT/apps/web" && STUDIO_EXPORT=1 NEXT_PUBLIC_STUDIO_API= ./node_modules/.bin/next build >/dev/null)
echo "2/4 Sunucu paketi hazırlanıyor"
node "$ROOT/apps/desktop/scripts/bundle.mjs" >/dev/null
cp "$ROOT/deploy/Dockerfile" "$ROOT/deploy/entrypoint.sh" "$ROOT/apps/desktop/bundle/"

echo "3/4 Sunucuya yollanıyor: $HOST:$STACK"
$SSH "$HOST" "mkdir -p $STACK/app $STACK/guncelleme"
rsync -az --delete -e "$SSH" "$ROOT/apps/desktop/bundle/" "$HOST:$STACK/app/"
rsync -az --delete -e "$SSH" "$ROOT/deploy/kum/" "$HOST:$STACK/kum/"
rsync -az --delete -e "$SSH" "$ROOT/deploy/tarayici/" "$HOST:$STACK/tarayici/"
rsync -az -e "$SSH" "$ROOT/deploy/compose.yaml" "$HOST:$STACK/compose.yaml"
rsync -az -e "$SSH" "$ROOT/deploy/backup.sh" "$ROOT/deploy/restore.sh" "$HOST:$STACK/"
# Gecelik yedek zamanlayıcısı her deploy'da yeniden kurulur: elle silinse ya da sunucu yeniden
# kurulsa bile ilk deploy'la geri gelir (diğer cron satırlarına dokunulmaz).
$SSH "$HOST" "chmod 700 $STACK/backup.sh $STACK/restore.sh
(crontab -l 2>/dev/null | grep -v '# setustu-studio-backup'; echo '40 3 * * * $STACK/backup.sh >> /var/log/setustu-studio-backup.log 2>&1 # setustu-studio-backup') | crontab -"

echo "4/4 İmaj derleniyor ve konteyner yenileniyor"
$SSH "$HOST" "set -e; cd $STACK
docker compose build --pull -q
docker compose up -d
for i in \$(seq 1 30); do
  s=\$(docker inspect -f '{{.State.Health.Status}}' setustu-studio 2>/dev/null || echo yok)
  [ \"\$s\" = healthy ] && { echo 'Sağlık denetimi geçti.'; [ \"\$(docker exec setustu-studio node -e 'const s=require(\"net\").connect(\"/kum/kum.sock\",()=>s.end(JSON.stringify({ping:true})));s.on(\"data\",d=>console.log(JSON.parse(d).ok));s.on(\"error\",()=>console.log(false))' 2>/dev/null)\" = true ] && echo 'Betik kum havuzu hazır.' || echo 'UYARI: betik kum havuzu yanıt vermiyor'; docker exec setustu-studio node -e 'require(\"net\").connect(3000,\"setustu-tarayici\",()=>process.exit(0)).on(\"error\",()=>process.exit(1))' && echo 'Tarayıcı hazır.' || echo 'UYARI: tarayıcı yanıt vermiyor';  jq -r '\"Son yedek: \" + (.lastSuccess // \"yok\") + (if .ok then \"\" else \" · SORUN: \" + (.error // \"\") end)' \$(docker volume inspect setustu-studio_studio-data -f '{{.Mountpoint}}')/backup-status.json 2>/dev/null || echo 'UYARI: yedek durumu okunamadı'; exit 0; }
  sleep 2
done
echo 'Konteyner sağlıklı duruma gelmedi:'; docker logs --tail 30 setustu-studio; exit 1"
