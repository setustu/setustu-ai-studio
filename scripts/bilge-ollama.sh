#!/usr/bin/env bash
# Bilge çeviri modelinin GGUF dosyasını Ollama'ya "bilge-translate" adıyla ekler.
# Kullanım: scripts/bilge-ollama.sh /yol/Orkhon-Bilge-gemma3-27b-translate-Q4_K_M.gguf
# Model, Ollama'nın model klasörüne (OLLAMA_MODELS) kopyalanır; GGUF dosyası yerinde kalır.
set -euo pipefail

gguf="${1:-}"
name="${BILGE_OLLAMA_NAME:-bilge-translate}"
if [[ -z "$gguf" || ! -f "$gguf" ]]; then
  echo "GGUF dosyası bulunamadı: ${gguf:-<verilmedi>}" >&2
  exit 1
fi
command -v ollama >/dev/null || { echo "ollama bulunamadı" >&2; exit 1; }

modelfile="$(mktemp -t bilge-modelfile)"
trap 'rm -f "$modelfile"' EXIT
# Model kartındaki ayarlar: açgözlü (temperature 0) çözüm, kısa segment.
# num_ctx 4096: 27B modelde büyük bağlam 24 GB belleği aşar.
cat > "$modelfile" <<EOF
FROM $gguf
SYSTEM You are a helpful assistant.
PARAMETER temperature 0
PARAMETER num_ctx 4096
PARAMETER num_predict 1024
EOF

ollama create "$name" -f "$modelfile"
ollama show "$name" --modelfile | sed -n '1,12p'
echo "Hazır: Gateway'de model kimliği ollama/$name:latest"
