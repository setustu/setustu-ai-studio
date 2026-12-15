#!/bin/zsh
# ChatGPT hesabıyla Codex girişi. Açık bir ChatGPT oturumu varsa yeniden giriş istenmez; başka oturum kapatılmaz.
set -eu
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin"
unset OPENAI_API_KEY CODEX_API_KEY
cd "$HOME"
if codex login status 2>&1 | grep -qi 'chatgpt'; then
  echo 'ChatGPT oturumu zaten açık.'
else
  codex login -c 'forced_login_method="chatgpt"'
fi
echo 'Setüstü AI Studio > Ayarlar > Setüstü AI Gateway bölümünde ChatGPT sekmesinden bağlantıyı sına.'
