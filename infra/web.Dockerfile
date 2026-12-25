FROM node:22-bookworm-slim AS web
RUN apt-get update && apt-get install -y --no-install-recommends openssl tesseract-ocr ca-certificates && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /srv
# sqlite for one server, postgresql for several (scripts/install-cloud.sh --servers).
ARG DB_PROVIDER=sqlite
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
COPY scripts/lib.sh scripts/postgres-schema.sh scripts/
# The camera link program that owners download for the PC in their restaurant.
COPY services/vision/app services/vision/app
COPY services/vision/models services/vision/models
COPY services/vision/link services/vision/link
RUN if [ "$DB_PROVIDER" = postgresql ]; then bash scripts/postgres-schema.sh --client-only; else pnpm --filter web db:generate; fi && pnpm build && mkdir -p /data && chown -R node:node apps/web/.next /data
ENV NODE_ENV=production
WORKDIR /srv/apps/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Tables first (on Postgres a separate one-off container makes them), then the demo data if this is a demo, then the server itself, so it receives stop signals directly.
CMD ["sh", "-c", "case \"$DATABASE_URL\" in file:*) node_modules/.bin/prisma migrate deploy;; esac && { [ \"$DEMO_MODE\" != 1 ] || node_modules/.bin/tsx src/server/seed/cli.ts; } && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3000"]

# The front door. It keeps its own copy of the scripts and styles, already squeezed with Brotli at the highest setting, so a phone on 3G downloads less.
FROM web AS squeeze
USER root
RUN node -e "const fs=require('fs'),p=require('path'),z=require('zlib');const go=(d)=>{for(const f of fs.readdirSync(d,{withFileTypes:true})){const x=p.join(d,f.name);if(f.isDirectory())go(x);else if(/\.(js|css|svg|json)$/.test(x)){const b=fs.readFileSync(x);fs.writeFileSync(x+'.br',z.brotliCompressSync(b,{params:{[z.constants.BROTLI_PARAM_QUALITY]:11}}));fs.writeFileSync(x+'.gz',z.gzipSync(b,{level:9}))}}};go('.next/static')"
FROM caddy:2-alpine AS proxy
COPY infra/Caddyfile /etc/caddy/Caddyfile
COPY --from=squeeze /srv/apps/web/.next/static /srv/static/_next/static
