# Kartenkammer: App und Server in einem Container. Anleitung: docs/SERVER.md
FROM node:22-alpine

ENV NODE_ENV=production \
    PORT=8787 \
    KK_DATA=/data

WORKDIR /srv/kartenkammer

# Erst die Abhängigkeiten: Diese Schicht bleibt erhalten, solange sich package-lock.json nicht ändert.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY . .

# Der Server läuft ohne Root-Rechte und darf nur in /data schreiben.
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=4s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

CMD ["node", "server/index.js"]
