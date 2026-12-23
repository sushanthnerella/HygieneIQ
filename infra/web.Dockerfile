FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl tesseract-ocr ca-certificates && rm -rf /var/lib/apt/lists/* && corepack enable
WORKDIR /srv
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY apps/web apps/web
RUN pnpm --filter web db:generate && pnpm build
ENV NODE_ENV=production
EXPOSE 3000
CMD ["sh", "-c", "pnpm db:migrate && if [ \"$DEMO_MODE\" = 1 ]; then pnpm db:seed; fi && pnpm start"]
