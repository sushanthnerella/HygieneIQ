FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl tesseract-ocr ca-certificates && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /srv
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
RUN pnpm --filter web db:generate && pnpm build && mkdir -p /data && chown -R node:node apps/web/.next /data
ENV NODE_ENV=production
WORKDIR /srv/apps/web
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Tables first, then the demo data if this is a demo, then the server itself, so it receives stop signals directly.
CMD ["sh", "-c", "node_modules/.bin/prisma migrate deploy && { [ \"$DEMO_MODE\" != 1 ] || node_modules/.bin/tsx src/server/seed/cli.ts; } && exec node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3000"]
