# Web image. Build from the repository root:
#   docker build -f apps/web/Dockerfile -t ilm-web .

FROM node:20-alpine AS base
RUN apk add --no-cache libc6-compat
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
ARG NEXT_INTERNAL_API_URL=http://api:4000
ENV NEXT_INTERNAL_API_URL=$NEXT_INTERNAL_API_URL
# NEXT_PUBLIC_* values are inlined at build time. Passing them only at runtime
# leaves the contact and metadata URLs baked from the build environment.
ARG NEXT_PUBLIC_SITE_URL=
ENV NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_CONTACT_EMAIL=
ENV NEXT_PUBLIC_CONTACT_EMAIL=$NEXT_PUBLIC_CONTACT_EMAIL
# Optional donation link shown by the support page. HTTPS only.
ARG NEXT_PUBLIC_SUPPORT_URL=
ENV NEXT_PUBLIC_SUPPORT_URL=$NEXT_PUBLIC_SUPPORT_URL
# Donation rails: public links and receive addresses, inlined like the rest.
ARG NEXT_PUBLIC_DONATION_FIAT=
ENV NEXT_PUBLIC_DONATION_FIAT=$NEXT_PUBLIC_DONATION_FIAT
ARG NEXT_PUBLIC_DONATION_CRYPTO=
ENV NEXT_PUBLIC_DONATION_CRYPTO=$NEXT_PUBLIC_DONATION_CRYPTO
ARG NEXT_PUBLIC_X402_ENABLED=
ENV NEXT_PUBLIC_X402_ENABLED=$NEXT_PUBLIC_X402_ENABLED
# Tier checkout links. Each falls back to the donation link when unset, so a
# missing ARG here silently sells the wrong thing rather than failing the build.
ARG NEXT_PUBLIC_SCHOLAR_URL=
ENV NEXT_PUBLIC_SCHOLAR_URL=$NEXT_PUBLIC_SCHOLAR_URL
ARG NEXT_PUBLIC_API_TIER_URL=
ENV NEXT_PUBLIC_API_TIER_URL=$NEXT_PUBLIC_API_TIER_URL
ARG NEXT_PUBLIC_STUDY_PACK_URL=
ENV NEXT_PUBLIC_STUDY_PACK_URL=$NEXT_PUBLIC_STUDY_PACK_URL
ARG NEXT_PUBLIC_SCHOLAR_ANNUAL_URL=
ENV NEXT_PUBLIC_SCHOLAR_ANNUAL_URL=$NEXT_PUBLIC_SCHOLAR_ANNUAL_URL
ARG NEXT_PUBLIC_CLASS_PASS_URL=
ENV NEXT_PUBLIC_CLASS_PASS_URL=$NEXT_PUBLIC_CLASS_PASS_URL
# Marks a real deploy so next.config.js refuses to ship without its required env.
ARG ILM_DEPLOY=
ENV ILM_DEPLOY=$ILM_DEPLOY
# Optional Basic gate for a quick tunnel. Both values must be set to enable it.
ARG ILM_BASIC_USER=
ENV ILM_BASIC_USER=$ILM_BASIC_USER
ARG ILM_BASIC_PASS=
ENV ILM_BASIC_PASS=$ILM_BASIC_PASS
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN npm run build:shared && npm run build:web

# ------------------------------------------------------------------ runtime
FROM base AS runner
ENV NODE_ENV=production
WORKDIR /app

RUN addgroup --system --gid 1001 nodejs \
 && adduser --system --uid 1001 ilm

COPY --from=builder --chown=ilm:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=ilm:nodejs /app/package.json ./package.json
COPY --from=builder --chown=ilm:nodejs /app/packages ./packages
COPY --from=builder --chown=ilm:nodejs /app/apps/web ./apps/web

USER ilm
EXPOSE 3000
ENV PORT=3000 HOSTNAME=0.0.0.0

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:3000/').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["npm", "run", "start", "-w", "@ilm/web"]
