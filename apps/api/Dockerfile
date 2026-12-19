# API image. Build from the repository root:
#   docker build -f apps/api/Dockerfile -t ilm-api .
# The workspace must be visible because the API runs the bundled dist build and
# imports the built output of @ilm/shared.

# Uses Debian glibc (`node:20-slim`) rather than Alpine (musl) so native
# `onnxruntime-node` binaries required by `@xenova/transformers` load without
# crashing on musl (`Ort::Exception` / SIGABRT).
FROM node:20-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ---------------------------------------------------------------- dependencies
FROM base AS deps
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci

# --------------------------------------------------------------------- build
FROM deps AS builder
COPY packages/shared packages/shared
COPY apps/api apps/api
# Generates the Prisma client. @prisma/client's postinstall runs during `npm ci`
# above, but at that point only package.json files are present, so it finds no
# schema and skips generation — without this the image boots and then fails on
# its first query.
RUN npm run build:shared && npm run db:generate && npm run build -w @ilm/api

# ------------------------------------------------------------------ runtime
FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs --create-home ilm

COPY --from=builder --chown=ilm:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=ilm:nodejs /app/package.json ./package.json
COPY --from=builder --chown=ilm:nodejs /app/packages ./packages
COPY --from=builder --chown=ilm:nodejs /app/apps/api ./apps/api

# Writable so the search index can be cached between restarts.
#
# The Orama engine resolves its cache as `<cwd>/data/search-index`, and cwd is
# /app, so this is /app/data — not /app/apps/api/data. Without it the index
# builds in memory and then logs `EACCES: permission denied, mkdir '/app/data'`
# on every boot.
RUN mkdir -p /app/apps/api/data /app/data /app/data/models && chown -R ilm:nodejs /app/apps/api/data /app/data

USER ilm
EXPOSE 4000
ENV PORT=4000 HOST=0.0.0.0 LOCAL_MODEL_CACHE_DIR=/app/data/models

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s \
  CMD node -e "fetch('http://127.0.0.1:4000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/api/dist/index.js"]
