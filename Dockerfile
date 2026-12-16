# syntax=docker/dockerfile:1

# One image runs everything: the API, the live connection, and the built web
# app, which the API serves as static files.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable

# Prisma's migration engine needs OpenSSL. It's installed here, before the
# dependencies, so that Prisma downloads the engine built for this OpenSSL
# (3.0) while the image is built. Without it the build gets the OpenSSL 1.1
# engine, and the running container downloads the right one on every start.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# ---------------------------------------------------------------------------
# Build: install every dependency, compile the three packages, then copy the
# API out with only what it needs to run.
# ---------------------------------------------------------------------------
FROM base AS build
WORKDIR /repo

# Manifests first, so the install layer is reused until a dependency changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY e2e/package.json e2e/
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "!@chores/e2e"

COPY . .
RUN pnpm --filter @chores/shared build \
 && pnpm --filter @chores/api build \
 && pnpm --filter @chores/web build

# The API with production dependencies only, and no links back into the repo.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm --filter @chores/api deploy --prod --legacy /out/api \
 && rm -rf /out/api/src /out/api/test /out/api/dist \
 && cp -r apps/api/dist /out/api/dist \
 && cp -r apps/web/dist /out/web

# The migration engine at a fixed path (PRISMA_SCHEMA_ENGINE_BINARY below), so
# Prisma never looks for, or downloads, one of its own when the container starts.
# Taken from the full install: `pnpm deploy` above copies only the OpenSSL 1.1 one.
# The name differs by processor: debian-openssl on Intel and AMD, linux-arm64-openssl on ARM.
RUN engine=$(ls /repo/node_modules/.pnpm/@prisma+engines@*/node_modules/@prisma/engines/schema-engine-*openssl-3.0.x) \
 && cp "$engine" /out/schema-engine \
 && /out/schema-engine --version

# ---------------------------------------------------------------------------
# Run
# ---------------------------------------------------------------------------
FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV WEB_DIST_PATH=/app/web
ENV PRISMA_SCHEMA_ENGINE_BINARY=/app/schema-engine
# No usage reports from the Prisma CLI, and no cache folder for them.
ENV CHECKPOINT_DISABLE=1
WORKDIR /app/api

# Prisma's migration engine needs OpenSSL.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# The app's files belong to root and are only readable by the app, so it can't
# change its own code, and it runs as any user the host picks (USER below is the
# default; a host can give it a user of its own).
COPY --from=build /out/api /app/api
COPY --from=build /out/web /app/web
COPY --from=build /out/schema-engine /app/schema-engine
COPY docker/entrypoint.sh /app/entrypoint.sh

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/v1/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/app/entrypoint.sh"]
