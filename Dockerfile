# Kartenkammer: App und Server in einem Container. Anleitung: docs/SERVER.md
# Fertig gebaut: ghcr.io/semock001/kartenkammer
FROM node:22-alpine

LABEL org.opencontainers.image.title="Kartenkammer" \
      org.opencontainers.image.description="Kartenspiele im Bücherregal: App und Spielserver in einem" \
      org.opencontainers.image.source="https://github.com/semock001/Kartenkammer" \
      org.opencontainers.image.licenses="AGPL-3.0-only"

ENV NODE_ENV=production \
    PORT=8787 \
    KK_DATA=/data

WORKDIR /srv/kartenkammer
RUN apk add --no-cache su-exec

# Erst die Abhängigkeiten: Diese Schicht bleibt erhalten, solange sich package-lock.json nicht ändert.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY . .
RUN mkdir -p /data && chown node:node /data

# start.sh gibt die Root-Rechte ab, bevor der Server beginnt. Schreiben darf er nur in /data.
VOLUME /data
EXPOSE 8787
STOPSIGNAL SIGTERM

HEALTHCHECK --interval=30s --timeout=4s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

ENTRYPOINT ["/srv/kartenkammer/server/start.sh"]
CMD ["node", "server/index.js"]
