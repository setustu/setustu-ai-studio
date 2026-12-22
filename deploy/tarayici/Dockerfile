# Ajanın tarayıcısı (başsız Chromium). Yabancı sayfalar burada açılır: veri birimi ve sır yok, doğrudan internet yok
# (bkz. ../compose.yaml). Sürüm apps/server'daki playwright-core ile aynı olmalı; egress-proxy.test.ts denetler.
FROM node:24-bookworm-slim
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/tarayici NODE_ENV=production
WORKDIR /app
RUN npm install --no-audit --no-fund --ignore-scripts playwright-core@1.66.0 \
 && npx playwright-core install --with-deps --only-shell chromium \
 && npm cache clean --force && rm -rf /var/lib/apt/lists/* \
 && useradd --uid 20518 --no-create-home --shell /usr/sbin/nologin tarayici
COPY sunucu.mjs /app/sunucu.mjs
RUN chmod 0444 /app/sunucu.mjs
USER tarayici
CMD ["node", "/app/sunucu.mjs"]
