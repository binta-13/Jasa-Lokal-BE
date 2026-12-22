FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV CATALOG_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_catalog
RUN corepack pnpm --filter @jasakita/catalog-service db:generate
RUN corepack pnpm --filter @jasakita/catalog-service build
WORKDIR /repo/apps/services/catalog-service
EXPOSE 4103
CMD ["node", "dist/index.js"]
