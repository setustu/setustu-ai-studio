#!/bin/zsh
# Gateway'in Claude oturumu: ana Claude Code profilinden ayrı ~/.setustu-claude dizininde açılır.
set -eu
umask 077
for name in ${(k)parameters}; do
  if [[ "$name" == ANTHROPIC_* || "$name" == CLAUDE* ]]; then unset "$name"; fi
done
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
export CLAUDE_CONFIG_DIR="$HOME/.setustu-claude"
mkdir -p "$CLAUDE_CONFIG_DIR"
cd "$CLAUDE_CONFIG_DIR"
claude auth login
echo 'Giriş tamamlandı. Setüstü AI Studio > Ayarlar > Setüstü AI Gateway bölümüne dönüp bağlantıyı sına.'
