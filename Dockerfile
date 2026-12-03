# Game image. Follows the runtime contract in deploy/README.md:
# port 8080, /version.json, persistent data only under /data, health check.
# At runtime it writes only to /data and /tmp, so it also runs read-only.
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:24-alpine
ARG APP_VERSION=dev
ARG SOURCE_REVISION=unknown
LABEL org.opencontainers.image.title="The Art of Tenure" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${SOURCE_REVISION}"

ENV NODE_ENV=production \
    PORT=8080 \
    DB_PATH=/data/tenure.sqlite \
    TENURE_VERSION=${APP_VERSION}

WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY shared ./shared
COPY client ./client
COPY design/rooms ./design/rooms
RUN printf '{"version":"%s","revision":"%s"}\n' "$APP_VERSION" "$SOURCE_REVISION" > client/version.json \
 && mkdir -p /data && chown node:node /data

USER node
VOLUME /data
EXPOSE 8080
# Healthy when the server answers its API and serves the version it was started
# as (tenure.release ROLLBACK, gate container-health: healthy within 30 s).
# busybox wget is part of the alpine base, so no extra package is needed.
# /version.json is checked for the version because /api/health still reports
# the package.json version; see deploy/README.md.
HEALTHCHECK --interval=5s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- -T 2 "http://127.0.0.1:${PORT:-8080}/version.json" | grep -qF "\"version\":\"${TENURE_VERSION}\"" \
   && wget -qO- -T 2 "http://127.0.0.1:${PORT:-8080}/api/health" | grep -qF '"ok":true'
CMD ["node", "--experimental-sqlite", "--disable-warning=ExperimentalWarning", "server/index.js"]
