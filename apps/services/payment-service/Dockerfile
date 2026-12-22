FROM node:20-alpine
RUN apk add --no-cache openssl
RUN corepack enable
WORKDIR /repo
COPY . .
RUN corepack pnpm install --frozen-lockfile
RUN corepack pnpm build:shared
ENV PAYMENT_DATABASE_URL=postgresql://build:build@localhost:5432/jasakita_payment
RUN corepack pnpm --filter @jasakita/payment-service db:generate
RUN corepack pnpm --filter @jasakita/payment-service build
WORKDIR /repo/apps/services/payment-service
EXPOSE 4105
CMD ["node", "dist/index.js"]
