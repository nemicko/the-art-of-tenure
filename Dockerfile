# Game image. Follows the runtime contract in deploy/README.md:
# port 8080, /version.json, persistent data only under /data.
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
CMD ["node", "--experimental-sqlite", "--disable-warning=ExperimentalWarning", "server/index.js"]
