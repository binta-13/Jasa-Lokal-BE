FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV SEARCH_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_search
RUN corepack pnpm --filter @jasakita/search-service db:generate
RUN corepack pnpm --filter @jasakita/search-service build
WORKDIR /repo/apps/services/search-service
EXPOSE 4106
CMD ["node", "dist/index.js"]
