# syntax=docker/dockerfile:1.29@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS builder

WORKDIR /usr/src/app

COPY package.json bun.lock bunfig.toml ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

# Vite imports the shared config. Server-only changes can reuse the Vue build.
COPY vite.config.ts ./
COPY src/config.js ./src/config.js
COPY src/vue ./src/vue

RUN bun run build

COPY src ./src
RUN rm -rf ./src/vue

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS production

RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates curl sqlite3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /usr/src/app

COPY package.json bun.lock bunfig.toml ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --production

# COPY --link requires numeric ownership. The Bun image uses 1000:1000 for bun.
COPY --from=builder --chown=1000:1000 /usr/src/app/src ./src
COPY --link --chown=1000:1000 public ./public
COPY --link --from=builder --chown=1000:1000 /usr/src/app/public ./public

USER 1000:1000

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=30s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:80/healthz || exit 1

ENV NODE_ENV=production
ENV APP_ENV=production

CMD ["sh", "-c", "bun run db:migrate:latest && exec bun src/server.js"]
