# syntax=docker/dockerfile:1.29@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build

WORKDIR /app

COPY package.json bun.lock bunfig.toml ./
COPY patches ./patches
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile

COPY build.ts tsconfig.json ./
COPY tools ./tools
COPY public ./public
COPY src ./src
RUN bun run build

FROM debian:bookworm-slim@sha256:8fc23199a66929a35c183c2592c022cd5a99f07fd512fc0e1b9cee4b7329fe2c AS runtime

RUN apt-get update \
    && apt-get install --yes --no-install-recommends ca-certificates curl sqlite3 \
    && rm -rf /var/lib/apt/lists/*

# Deployments mount the database at src/db/sqlite in this directory.
WORKDIR /usr/src/app
RUN install --directory --owner=1000 --group=1000 src/db/sqlite

COPY --link --from=build /app/dist/calendar /usr/local/bin/calendar

ENV APP_ENV=production

USER 1000:1000

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=30s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:80/healthz || exit 1

CMD ["calendar"]
