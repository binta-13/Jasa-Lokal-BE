FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV PROVIDER_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_provider
RUN corepack pnpm --filter @jasakita/provider-service db:generate
RUN corepack pnpm --filter @jasakita/provider-service build
WORKDIR /repo/apps/services/provider-service
EXPOSE 4102
CMD ["node", "dist/index.js"]
