FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV ORDER_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_order
RUN corepack pnpm --filter @jasakita/order-service db:generate
RUN corepack pnpm --filter @jasakita/order-service build
WORKDIR /repo/apps/services/order-service
EXPOSE 4104
CMD ["node", "dist/index.js"]
