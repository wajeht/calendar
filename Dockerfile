# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS builder

RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
# better-sqlite3 v13+ ships prebuilt binaries in the package, so no lifecycle
# scripts are needed. Keeping scripts off avoids requiring a Python/C++
# toolchain in the image just to run node-gyp.
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund --ignore-scripts

# Vite imports the shared config. Server-only changes can reuse the Vue build.
COPY vite.config.ts ./
COPY src/config.js ./src/config.js
COPY src/vue ./src/vue

RUN npm run build

COPY src ./src
RUN rm -rf ./src/vue

FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS production

RUN apk add --no-cache curl sqlite

WORKDIR /usr/src/app

COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund --ignore-scripts

# COPY --link requires numeric ownership. The Node image uses 1000:1000 for node.
COPY --from=builder --chown=1000:1000 /usr/src/app/src ./src
COPY --link --chown=1000:1000 public ./public
COPY --link --from=builder --chown=1000:1000 /usr/src/app/public ./public

USER node

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=30s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:80/healthz || exit 1

ENV NODE_ENV=production
ENV APP_ENV=production

CMD ["sh", "-c", "npm run db:migrate:latest && node --no-warnings --max-old-space-size=512 src/server.js"]
