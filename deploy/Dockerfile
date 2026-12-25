# Setüstü AI Studio: arayüz, API ve model geçidi tek konteynerde.
# Bağlam: deploy.sh'in hazırladığı klasör (bundle içeriği + bu dosya + entrypoint.sh).
FROM node:24-bookworm-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git curl tini poppler-utils imagemagick librsvg2-bin \
 && rm -rf /var/lib/apt/lists/*

# Gateway'in kullandığı CLI'lar. Oturumları /data/home altında kalıcıdır.
RUN npm install -g @anthropic-ai/claude-code @openai/codex && npm cache clean --force

RUN useradd --uid 10001 --home-dir /data/home --no-create-home --shell /bin/bash studio \
 && mkdir -p /data && chown studio:studio /data

COPY --chown=root:root . /app
# Kaynak makinedeki dosya izinleri ne olursa olsun uygulama dosyaları herkesçe okunabilir olsun.
RUN chmod -R a+rX,go-w /app && chmod 0755 /app/entrypoint.sh

ENV NODE_ENV=production \
    HOME=/data/home \
    TMPDIR=/data/run \
    HOST=0.0.0.0 \
    PORT=8787 \
    STATIC_DIR=/app/web \
    SKILLS_ROOT=/app/skills \
    UPDATES_DIR=/data/guncelleme \
    SETTINGS_FILE=/data/settings.json \
    AUTH_FILE=/data/auth.json \
    STATE_DIR=/data/state \
    JOBS_DIR=/data/jobs \
    MEMORY_FILE=/data/memory.json \
    SEARCH_DB=/data/search.db \
    PROJECTS_FILE=/data/projects.json \
    SCHEDULES_FILE=/data/schedules.json \
    NEWS_FILE=/data/news.json \
    BLOG_FILE=/data/blog.json \
    SOCIAL_FILE=/data/social.json \
    BILGE_FEEDBACK_FILE=/data/bilge-feedback.jsonl \
    BACKUP_STATUS_FILE=/data/backup-status.json \
    GATEWAY_URL=http://127.0.0.1:8317/v1

USER studio
WORKDIR /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "/app/entrypoint.sh"]
